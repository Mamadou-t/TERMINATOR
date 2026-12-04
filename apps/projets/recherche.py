"""
Recherche globale (palette de l'en-tete).

Portees :
- "projet"  : le projet courant ;
- "dossier" : le dossier le plus proche (le projet lui-meme s'il est un
              dossier) et tous ses descendants dont l'utilisateur est membre ;
- "tout"    : tous les projets de l'utilisateur.

Chaque resultat indique ou l'ouvrir cote front (phase / domaine / processus).
Les droits d'acces sont ceux de apps.core.acces : on ne cherche que dans les
projets dont l'utilisateur est membre (dossiers visibles en navigation).
"""

from django.db.models import Q

from apps.activites.models import Activite
from apps.approvisionnement.models import Approvisionnement
from apps.core.acces import ids_projets_membre, ids_projets_visibles
from apps.couts.models import Cout
from apps.livrables.models import Livrable
from apps.parties_prenantes.models import PartiePrenante
from apps.ressources.models import Ressource
from apps.risques.models import Risque
from apps.wbs.models import WBS

from .models import Projet

LIMITE_PAR_TYPE = 8
PORTEES = ("projet", "dossier", "tout")


def _q(champs, terme):
    q = Q()
    for champ in champs:
        q |= Q(**{f"{champ}__icontains": terme})
    return q


def _descendants(racine_id, parents):
    """Ids des descendants (racine incluse) a partir d'un dict id -> parent."""
    enfants = {}
    for pid, parent in parents.items():
        enfants.setdefault(parent, []).append(pid)
    resultat, pile = set(), [racine_id]
    while pile:
        courant = pile.pop()
        if courant in resultat:
            continue
        resultat.add(courant)
        pile.extend(enfants.get(courant, []))
    return resultat


def projets_de_la_portee(user, projet, portee):
    """(ids des projets ou chercher des donnees, ids des projets/dossiers a lister par nom)."""
    if user.is_superuser:
        membres = set(Projet.objects.values_list("id", flat=True))
        visibles = membres
    else:
        membres = ids_projets_membre(user)
        visibles = ids_projets_visibles(user)

    if portee == "tout" or projet is None:
        return membres, visibles

    if portee == "projet":
        return membres & {projet.id}, set()

    # Dossier le plus proche (le projet lui-meme s'il en est un).
    parents = dict(Projet.objects.values_list("id", "projet_parent_id"))
    dossier = projet
    while dossier is not None and not dossier.est_dossier:
        dossier = dossier.projet_parent
    if dossier is None:  # projet hors dossier : la portee se reduit au projet
        return membres & {projet.id}, set()
    perimetre = _descendants(dossier.id, parents)
    return membres & perimetre, visibles & perimetre


def rechercher(user, terme, projet=None, portee="projet"):
    ids_donnees, ids_noms = projets_de_la_portee(user, projet, portee)
    noms_projets = dict(Projet.objects.filter(id__in=ids_donnees | ids_noms).values_list("id", "nom_projet"))
    resultats = []

    def ajouter(type_, obj_id, titre, sous_titre, projet_id, phase=None, domaine=None, processus=None):
        resultats.append({
            "type": type_,
            "id": str(obj_id),
            "titre": titre,
            "sous_titre": sous_titre or "",
            "projet_id": str(projet_id),
            "projet_nom": noms_projets.get(projet_id, ""),
            "phase": phase,
            "domaine": domaine,
            "processus": processus,
        })

    # Projets et dossiers (par nom / code)
    for p in Projet.objects.filter(Q(id__in=ids_noms) | Q(id__in=ids_donnees)).filter(
        _q(["nom_projet", "code_projet", "description_projet"], terme)
    ).order_by("nom_projet")[:LIMITE_PAR_TYPE]:
        ajouter("dossier" if p.est_dossier else "projet", p.id, p.nom_projet, p.code_projet, p.id)

    for w in WBS.objects.filter(projet_id__in=ids_donnees).filter(
        _q(["code_wbs", "nom_travail", "description_travail"], terme)
    ).order_by("code_wbs")[:LIMITE_PAR_TYPE]:
        ajouter("wbs", w.id, w.nom_travail, f"Lot {w.code_wbs}", w.projet_id,
                "Planification", "echeancier", "Définir les WBS")

    for a in Activite.objects.filter(wbs__projet_id__in=ids_donnees).filter(
        _q(["code_activite", "nom_activite", "description_activite"], terme)
    ).select_related("wbs").order_by("code_activite")[:LIMITE_PAR_TYPE]:
        ajouter("activite", a.id, a.nom_activite, f"{a.code_activite} · {a.statut_activite}", a.wbs.projet_id,
                "Planification", "echeancier", "Définir les activités")

    for l in Livrable.objects.filter(projet_id__in=ids_donnees).filter(
        _q(["nom_livrable", "description_livrable", "type_livrable"], terme)
    ).order_by("nom_livrable")[:LIMITE_PAR_TYPE]:
        ajouter("livrable", l.id, l.nom_livrable, l.statut_livrable, l.projet_id, "Demarrage", "integration")

    for r in Risque.objects.filter(wbs__projet_id__in=ids_donnees).filter(
        _q(["description_risque", "description_mitigation", "responsable_mitigation", "categorie_risque"], terme)
    ).select_related("wbs")[:LIMITE_PAR_TYPE]:
        ajouter("risque", r.id, r.description_risque[:120], f"{r.categorie_risque} · {r.statut_risque}", r.wbs.projet_id,
                "Planification", "risques")

    vus = set()
    for pp in PartiePrenante.objects.filter(projets__id__in=ids_donnees).filter(
        _q(["nom_entite", "role", "attentes", "exigences"], terme)
    ).prefetch_related("projets").distinct()[:LIMITE_PAR_TYPE]:
        for proj in pp.projets.all():
            if proj.id in ids_donnees and (pp.id, proj.id) not in vus:
                vus.add((pp.id, proj.id))
                ajouter("partie_prenante", pp.id, pp.nom_entite, pp.role, proj.id, "Demarrage", "parties-prenantes")

    for c in Cout.objects.filter(activite__wbs__projet_id__in=ids_donnees).filter(
        _q(["poste_budgetaire", "type_cout"], terme)
    ).select_related("activite__wbs")[:LIMITE_PAR_TYPE]:
        ajouter("cout", c.id, c.poste_budgetaire, f"{c.montant_estime} {c.devise}", c.activite.wbs.projet_id,
                "Planification", "cout")

    for res in Ressource.objects.filter(activite__wbs__projet_id__in=ids_donnees).filter(
        _q(["nom_ressource", "role", "type_ressource"], terme)
    ).select_related("activite__wbs")[:LIMITE_PAR_TYPE]:
        ajouter("ressource", res.id, res.nom_ressource, res.type_ressource, res.activite.wbs.projet_id,
                "Planification", "ressources")

    vus = set()
    for ap in Approvisionnement.objects.filter(subir__activite__wbs__projet_id__in=ids_donnees).filter(
        _q(["type_materiel", "fournisseur"], terme)
    ).prefetch_related("subir_set__activite__wbs").distinct()[:LIMITE_PAR_TYPE]:
        for s in ap.subir_set.all():
            pid = s.activite.wbs.projet_id
            if pid in ids_donnees and (ap.id, pid) not in vus:
                vus.add((ap.id, pid))
                ajouter("approvisionnement", ap.id, ap.type_materiel, ap.fournisseur, pid,
                        "Planification", "approvisionnements")

    return resultats
