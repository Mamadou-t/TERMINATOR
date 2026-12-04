import uuid

from django.db import transaction
from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.core.acces import (
    ROLE_CHEF,
    ProjetScopedMixin,
    est_chef,
    est_membre,
    ids_projets_membre,
    ids_projets_visibles,
)

from .models import ConfigurationTableauBord, MembreProjet, Projet
from .recherche import PORTEES, rechercher
from .serializers import ConfigurationTableauBordSerializer, MembreProjetSerializer, ProjetSerializer

from apps.perimetre.models import Perimetre
from apps.charte.models import (
    Charte,
    LigneBudgetairePrevisionnelle,
    LigneCalendrierPrevisionnel,
)
from apps.wbs.models import WBS
from apps.wbs.serializers import WBSSerializer
from apps.activites.models import Activite
from apps.activites.serializers import ActiviteSerializer
from apps.couts.models import Cout
from apps.ressources.models import Ressource
from apps.risques.models import Risque
from apps.livrables.models import Livrable
from apps.parties_prenantes.models import PartiePrenante, Impliquer, Particier
from apps.approvisionnement.models import Approvisionnement, Subir


def _clone(obj, **overrides):
    """Duplique une instance BaseModel en une nouvelle ligne (nouvel UUID)."""
    obj.pk = None
    obj.id = uuid.uuid4()
    obj._state.adding = True
    for champ, valeur in overrides.items():
        setattr(obj, champ, valeur)
    obj.save()
    return obj


def _code_projet_unique(base: str) -> str:
    """Genere un code_projet unique (contrainte d'unicite) a partir d'un code."""
    racine = (base or "PROJ")[:40]
    candidat = f"{racine}-COPIE"
    i = 1
    while Projet.objects.filter(code_projet=candidat).exists():
        i += 1
        candidat = f"{racine}-COPIE{i}"
    return candidat[:50]


def _cle_tri(obj, code):
    """Tri d'une fratrie : ordre manuel, puis code naturel (2 avant 10), puis creation."""
    parts = []
    for p in (code or "").split("."):
        parts.append((0, int(p), "") if p.isdigit() else (1, 0, p))
    return (obj.ordre or 0, parts, obj.cree_le)


@transaction.atomic
def renumeroter_projet(projet: Projet):
    """
    Recalcule les codes WBS et activites d'un projet d'apres leur position :
    lots racines 1, 2, 3... ; sous-lots 1.1, 1.2... ; activites d'un lot
    <code lot>.1, .2... ; sous-activites <code activite>.1, .2...
    Les liens de sequencement reposent sur les identifiants : ils ne sont pas
    affectes. Renvoie (wbs, activites) a jour.
    """
    wbs = list(WBS.objects.filter(projet=projet))
    activites = list(Activite.objects.filter(wbs__projet=projet))

    wbs_enfants = {}
    for w in wbs:
        wbs_enfants.setdefault(w.wbs_parent_id, []).append(w)
    act_enfants = {}
    act_racines = {}
    for a in activites:
        if a.activite_parent_id:
            act_enfants.setdefault(a.activite_parent_id, []).append(a)
        else:
            act_racines.setdefault(a.wbs_id, []).append(a)

    wbs_modifies, act_modifies = [], []

    def numeroter_activites(liste, prefixe):
        for i, a in enumerate(sorted(liste, key=lambda x: _cle_tri(x, x.code_activite)), start=1):
            code = f"{prefixe}.{i}"
            if a.code_activite != code:
                a.code_activite = code
                act_modifies.append(a)
            numeroter_activites(act_enfants.get(a.id, []), code)

    def numeroter_wbs(parent_id, prefixe, niveau):
        for i, w in enumerate(sorted(wbs_enfants.get(parent_id, []), key=lambda x: _cle_tri(x, x.code_wbs)), start=1):
            code = f"{prefixe}.{i}" if prefixe else str(i)
            if w.code_wbs != code or w.niveau_hierarchie != niveau:
                w.code_wbs = code
                w.niveau_hierarchie = niveau
                wbs_modifies.append(w)
            numeroter_activites(act_racines.get(w.id, []), code)
            numeroter_wbs(w.id, code, niveau + 1)

    numeroter_wbs(None, "", 0)
    if wbs_modifies:
        WBS.objects.bulk_update(wbs_modifies, ["code_wbs", "niveau_hierarchie"])
    if act_modifies:
        Activite.objects.bulk_update(act_modifies, ["code_activite"])
    return wbs, activites


@transaction.atomic
def dupliquer_projet(src: Projet) -> Projet:
    """
    Duplique un projet et TOUTES ses donnees liees (perimetre, charte + lignes,
    WBS, activites, couts, ressources, risques, livrables, parties prenantes et
    approvisionnements), en remappant les cles etrangeres et la matrice RACI.
    """
    # On fige les ids d'origine avant toute mutation.
    src_id = src.id
    src_charte_id = src.charte_id
    src_perimetre_id = src.perimetre_id
    src_wbs_racine_id = src.wbs_racine_id
    src_parent_id = src.projet_parent_id

    # --- Perimetre (1:1) ---
    new_perimetre = None
    if src_perimetre_id:
        new_perimetre = _clone(Perimetre.objects.get(pk=src_perimetre_id))

    # --- Charte (1:1) + lignes budgetaires (hierarchie) + calendrier ---
    new_charte = None
    if src_charte_id:
        new_charte = _clone(Charte.objects.get(pk=src_charte_id))
        lb_map = {}
        for lb in list(LigneBudgetairePrevisionnelle.objects.filter(charte_id=src_charte_id)):
            old_id, parent_old = lb.id, lb.tache_parent_id
            _clone(lb, charte=new_charte, tache_parent=None)
            lb_map[old_id] = (lb, parent_old)
        for old_id, (new_lb, parent_old) in lb_map.items():
            if parent_old and parent_old in lb_map:
                new_lb.tache_parent = lb_map[parent_old][0]
                new_lb.save(update_fields=["tache_parent"])
        for lc in list(LigneCalendrierPrevisionnel.objects.filter(charte_id=src_charte_id)):
            _clone(lc, charte=new_charte)

    # --- Projet (nouveau code, meme parent que l'original) ---
    new_projet = _clone(
        Projet.objects.get(pk=src_id),
        code_projet=_code_projet_unique(src.code_projet),
        nom_projet=f"{src.nom_projet} (copie)",
        charte=new_charte,
        perimetre=new_perimetre,
        wbs_racine=None,
        projet_parent_id=src_parent_id,
    )

    # --- WBS (projet FK + wbs_parent self) ---
    wbs_map = {}
    for w in list(WBS.objects.filter(projet_id=src_id)):
        old_id, parent_old = w.id, w.wbs_parent_id
        _clone(w, projet=new_projet, wbs_parent=None)
        wbs_map[old_id] = (w, parent_old)
    for old_id, (new_w, parent_old) in wbs_map.items():
        if parent_old and parent_old in wbs_map:
            new_w.wbs_parent = wbs_map[parent_old][0]
            new_w.save(update_fields=["wbs_parent"])
    if src_wbs_racine_id and src_wbs_racine_id in wbs_map:
        new_projet.wbs_racine = wbs_map[src_wbs_racine_id][0]
        new_projet.save(update_fields=["wbs_racine"])

    # --- Activites (wbs FK + activite_parent self) ---
    act_map = {}
    for a in list(Activite.objects.filter(wbs__projet_id=src_id)):
        old_id, parent_old, wbs_old = a.id, a.activite_parent_id, a.wbs_id
        _clone(a, wbs=wbs_map[wbs_old][0], activite_parent=None)
        act_map[old_id] = (a, parent_old)
    for old_id, (new_a, parent_old) in act_map.items():
        if parent_old and parent_old in act_map:
            new_a.activite_parent = act_map[parent_old][0]
            new_a.save(update_fields=["activite_parent"])

    # --- Couts / Ressources (activite FK) ---
    for c in list(Cout.objects.filter(activite__wbs__projet_id=src_id)):
        if c.activite_id in act_map:
            _clone(c, activite=act_map[c.activite_id][0])
    for r in list(Ressource.objects.filter(activite__wbs__projet_id=src_id)):
        if r.activite_id in act_map:
            _clone(r, activite=act_map[r.activite_id][0])

    # --- Risques (wbs FK) ---
    for rq in list(Risque.objects.filter(wbs__projet_id=src_id)):
        if rq.wbs_id in wbs_map:
            _clone(rq, wbs=wbs_map[rq.wbs_id][0])

    # --- Livrables (projet FK) : on garde la correspondance pour la RACI ---
    liv_map = {}
    for lv in list(Livrable.objects.filter(projet_id=src_id)):
        old_id = lv.id
        _clone(lv, projet=new_projet)
        liv_map[str(old_id)] = str(lv.id)

    # --- Approvisionnements + Subir (via activites) ---
    appro_map = {}
    for s in list(Subir.objects.filter(activite__wbs__projet_id=src_id)):
        if s.activite_id not in act_map:
            continue
        if s.approvisionnement_id not in appro_map:
            appro = Approvisionnement.objects.get(pk=s.approvisionnement_id)
            appro_map[s.approvisionnement_id] = _clone(appro)
        Subir.objects.create(
            activite=act_map[s.activite_id][0],
            approvisionnement=appro_map[s.approvisionnement_id],
        )

    # --- Parties prenantes (Impliquer) + Particier + RACI ---
    pp_map = {}
    for imp in list(Impliquer.objects.filter(projet_id=src_id)):
        if imp.partie_prenante_id not in pp_map:
            pp = PartiePrenante.objects.get(pk=imp.partie_prenante_id)
            raci = pp.raci if isinstance(pp.raci, dict) else {}
            new_raci = {liv_map[k]: v for k, v in raci.items() if k in liv_map}
            pp_map[imp.partie_prenante_id] = _clone(pp, raci=new_raci)
        Impliquer.objects.create(projet=new_projet, partie_prenante=pp_map[imp.partie_prenante_id])
    # Particier (partie prenante <-> activite), pour les parties prenantes clonees.
    for part in list(Particier.objects.filter(partie_prenante_id__in=list(pp_map.keys()))):
        if part.activite_id in act_map:
            Particier.objects.create(
                partie_prenante=pp_map[part.partie_prenante_id],
                activite=act_map[part.activite_id][0],
            )

    return new_projet


class ProjetViewSet(viewsets.ModelViewSet):
    """
    Projets visibles : ceux dont on est membre + leurs dossiers ancetres
    (navigation, en lecture seule). Modifier exige d'etre membre ; supprimer
    exige d'etre chef de projet.
    """

    serializer_class = ProjetSerializer
    permission_classes = [permissions.IsAuthenticated]
    filterset_fields = ["projet_parent"]

    def get_queryset(self):
        # Tri stable pour une pagination deterministe (l'affichage arborescent
        # est re-trie cote client selon l'ordre manuel et le niveau).
        qs = Projet.objects.all().order_by("ordre", "-cree_le")
        user = self.request.user
        if user.is_superuser:
            return qs
        return qs.filter(id__in=ids_projets_visibles(user))

    def _exiger_membre(self, projet):
        if not est_membre(self.request.user, projet):
            raise PermissionDenied("Vous n'etes pas membre de ce projet : il est en lecture seule pour vous.")

    @action(detail=False, methods=["get"])
    def recherche(self, request):
        """GET /projets/recherche/?q=...&projet=<id>&portee=projet|dossier|tout"""
        terme = (request.query_params.get("q") or "").strip()
        if len(terme) < 2:
            return Response({"resultats": []})
        portee = request.query_params.get("portee") or "projet"
        if portee not in PORTEES:
            raise ValidationError({"portee": f"Valeurs possibles : {', '.join(PORTEES)}."})
        projet = None
        projet_id = request.query_params.get("projet")
        if projet_id:
            try:
                uuid.UUID(str(projet_id))
            except ValueError:
                raise ValidationError({"projet": "Identifiant invalide."})
            # get_queryset applique deja les droits (projets visibles seulement).
            projet = self.get_queryset().filter(id=projet_id).first()
            if projet is None:
                raise PermissionDenied("Projet inaccessible.")
        return Response({"resultats": rechercher(request.user, terme[:100], projet, portee)})

    @staticmethod
    def _convertir_parent_en_dossier(parent):
        # Option retenue : ajouter un sous-projet a un projet vide en fait un dossier.
        if parent is not None and not parent.est_dossier:
            parent.est_dossier = True
            parent.save(update_fields=["est_dossier"])

    def perform_create(self, serializer):
        parent = serializer.validated_data.get("projet_parent")
        if parent is not None:
            self._exiger_membre(parent)
        with transaction.atomic():
            projet = serializer.save()
            self._convertir_parent_en_dossier(parent)
            # #4 : le createur devient automatiquement chef de projet.
            MembreProjet.objects.get_or_create(
                projet=projet, utilisateur=self.request.user, defaults={"role": ROLE_CHEF}
            )

    def perform_update(self, serializer):
        instance = serializer.instance
        self._exiger_membre(instance)
        parent = serializer.validated_data.get("projet_parent", instance.projet_parent)
        parent_change = parent is not None and parent.pk != instance.projet_parent_id
        if parent_change:
            self._exiger_membre(parent)
        with transaction.atomic():
            serializer.save()
            if parent_change:
                self._convertir_parent_en_dossier(parent)

    def perform_destroy(self, instance):
        if not est_chef(self.request.user, instance):
            raise PermissionDenied("Seul un chef de projet peut supprimer ce projet.")
        instance.delete()

    @action(detail=True, methods=["post"])
    def renumeroter(self, request, pk=None):
        """Recalcule les codes WBS/activites selon leur position. Renvoie les listes a jour."""
        projet = self.get_object()
        self._exiger_membre(projet)
        wbs, activites = renumeroter_projet(projet)
        return Response({
            "wbs": WBSSerializer(wbs, many=True).data,
            "activites": ActiviteSerializer(activites, many=True).data,
        })

    @action(detail=True, methods=["post"])
    def dupliquer(self, request, pk=None):
        """Duplique le projet et toutes ses donnees. Renvoie le nouveau projet."""
        source = self.get_object()
        self._exiger_membre(source)
        if source.est_dossier:
            raise ValidationError({"detail": "Un dossier ne peut pas etre duplique."})
        nouveau = dupliquer_projet(source)
        MembreProjet.objects.get_or_create(
            projet=nouveau, utilisateur=request.user, defaults={"role": ROLE_CHEF}
        )
        return Response(ProjetSerializer(nouveau).data, status=status.HTTP_201_CREATED)


class ConfigurationTableauBordViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    """Tableau de bord par phase (#5) : widgets affiches par projet et phase."""

    queryset = ConfigurationTableauBord.objects.all()
    serializer_class = ConfigurationTableauBordSerializer
    permission_classes = [permissions.IsAuthenticated]
    filterset_fields = ["projet", "phase"]
    projet_path = "projet"
    interdit_sur_dossier = False


class MembreProjetViewSet(viewsets.ModelViewSet):
    """
    Membres du projet (#4). On voit les membres des projets dont on est
    membre ; seul un chef de projet ajoute, retire ou change un role. Un
    membre peut quitter le projet lui-meme. Un projet garde toujours au moins
    un chef de projet.
    """

    queryset = MembreProjet.objects.select_related("utilisateur").all()
    serializer_class = MembreProjetSerializer
    permission_classes = [permissions.IsAuthenticated]
    filterset_fields = ["projet"]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        if user.is_superuser:
            return qs
        return qs.filter(projet_id__in=ids_projets_membre(user))

    @staticmethod
    def _dernier_chef(membre):
        return (
            membre.role == ROLE_CHEF
            and not MembreProjet.objects.filter(projet=membre.projet, role=ROLE_CHEF).exclude(pk=membre.pk).exists()
        )

    def perform_create(self, serializer):
        if not est_chef(self.request.user, serializer.validated_data["projet"]):
            raise PermissionDenied("Seul un chef de projet peut ajouter des membres.")
        serializer.save()

    def perform_update(self, serializer):
        membre = serializer.instance
        if not est_chef(self.request.user, membre.projet):
            raise PermissionDenied("Seul un chef de projet peut modifier les roles.")
        nouveau_role = serializer.validated_data.get("role", membre.role)
        if nouveau_role != ROLE_CHEF and self._dernier_chef(membre):
            raise ValidationError({"role": "Le projet doit garder au moins un chef de projet."})
        serializer.save()

    def perform_destroy(self, instance):
        user = self.request.user
        if instance.utilisateur_id != user.pk and not est_chef(user, instance.projet):
            raise PermissionDenied("Seul un chef de projet peut retirer un membre.")
        if self._dernier_chef(instance):
            raise ValidationError({"detail": "Le projet doit garder au moins un chef de projet."})
        instance.delete()
