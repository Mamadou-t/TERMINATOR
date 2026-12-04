"""
Controle d'acces par projet.

Regle : un utilisateur ne voit et ne modifie que les projets dont il est
MEMBRE (apps.projets.MembreProjet). Les superutilisateurs voient tout.
Les dossiers parents d'un projet accessible restent visibles (lecture seule)
pour pouvoir naviguer dans l'arborescence.

Chaque ViewSet de ressource rattachee a un projet utilise ProjetScopedMixin
en declarant `projet_path` : le chemin ORM de la ressource vers son Projet
(ex: "activite__wbs__projet").
"""

from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from rest_framework.exceptions import PermissionDenied

ROLE_CHEF = "Chef de projet"


def ids_projets_membre(user):
    """Ids des projets dont l'utilisateur est membre."""
    from apps.projets.models import MembreProjet

    return set(MembreProjet.objects.filter(utilisateur=user).values_list("projet_id", flat=True))


def est_membre(user, projet):
    if user.is_superuser:
        return True
    from apps.projets.models import MembreProjet

    return MembreProjet.objects.filter(utilisateur=user, projet=projet).exists()


def est_chef(user, projet):
    if user.is_superuser:
        return True
    from apps.projets.models import MembreProjet

    return MembreProjet.objects.filter(utilisateur=user, projet=projet, role=ROLE_CHEF).exists()


def ids_projets_visibles(user):
    """Projets membres + leurs dossiers ancetres (navigation)."""
    from apps.projets.models import Projet

    membres = ids_projets_membre(user)
    parents = dict(Projet.objects.values_list("id", "projet_parent_id"))
    visibles = set(membres)
    for pid in membres:
        parent = parents.get(pid)
        while parent and parent not in visibles:
            visibles.add(parent)
            parent = parents.get(parent)
    return visibles


def _projets_depuis(obj, path):
    """
    Projet(s) rattache(s) a un objet en suivant `path` (liste, vide si non
    rattache). Gere les relations multiples (M2M, FK inverse) a tout niveau.
    NB : le nom de requete d'une FK inverse ("subir") differe de l'attribut
    d'instance ("subir_set").
    """
    segments = path.split("__")

    def parcourir(courant, i):
        if courant is None:
            return []
        if i == len(segments):
            return [courant]
        segment = segments[i]
        try:
            suivant = getattr(courant, segment)
        except ObjectDoesNotExist:  # OneToOne inverse pas encore pose
            return []
        except AttributeError:
            suivant = getattr(courant, f"{segment}_set", None)
            if suivant is None:
                return []
        if hasattr(suivant, "all") and callable(suivant.all):  # relation multiple
            resultat = []
            for element in suivant.all():
                resultat.extend(parcourir(element, i + 1))
            return resultat
        return parcourir(suivant, i + 1)

    return parcourir(obj, 0)


class ProjetScopedMixin:
    """Restreint un ViewSet aux ressources des projets dont l'utilisateur est membre."""

    projet_path = "projet"
    # Un dossier ne porte pas de donnees propres (seulement une synthese).
    interdit_sur_dossier = True

    def get_queryset(self):
        qs = super().get_queryset()
        # Ordre stable obligatoire pour la pagination (sinon lignes sautees/dupliquees
        # entre pages et UnorderedObjectListWarning dans la console).
        if not qs.ordered:
            qs = qs.order_by("pk")
        user = self.request.user
        if user.is_superuser:
            return qs
        return qs.filter(**{f"{self.projet_path}__in": ids_projets_membre(user)}).distinct()

    def _verifier_projet(self, obj):
        user = self.request.user
        for projet in _projets_depuis(obj, self.projet_path):
            if not est_membre(user, projet):
                raise PermissionDenied("Vous n'etes pas membre de ce projet.")
            if self.interdit_sur_dossier and getattr(projet, "est_dossier", False):
                raise PermissionDenied("Un dossier ne contient pas de donnees propres.")

    def perform_create(self, serializer):
        with transaction.atomic():
            self._verifier_projet(serializer.save())

    def perform_update(self, serializer):
        with transaction.atomic():
            self._verifier_projet(serializer.save())
