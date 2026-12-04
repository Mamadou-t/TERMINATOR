"""
Reprise des donnees existantes lors de l'introduction des dossiers et du
controle d'acces par membre :

1. Les projets qui ont deja des sous-projets deviennent des dossiers.
2. Les projets sans aucun membre (crees avant cette fonctionnalite) sont
   rattaches aux superutilisateurs en tant que chefs de projet ; a defaut de
   superutilisateur, a tous les comptes actifs. Sans cela, ils deviendraient
   invisibles pour tout le monde.
"""

from django.db import migrations


def reprendre_existant(apps, schema_editor):
    Projet = apps.get_model("projets", "Projet")
    MembreProjet = apps.get_model("projets", "MembreProjet")
    Utilisateur = apps.get_model("utilisateurs", "Utilisateur")

    Projet.objects.filter(sous_projets__isnull=False).update(est_dossier=True)

    responsables = list(Utilisateur.objects.filter(is_superuser=True, is_active=True))
    if not responsables:
        responsables = list(Utilisateur.objects.filter(is_active=True))
    if not responsables:
        return

    for projet in Projet.objects.filter(membres__isnull=True):
        for utilisateur in responsables:
            MembreProjet.objects.get_or_create(
                projet=projet, utilisateur=utilisateur, defaults={"role": "Chef de projet"}
            )


class Migration(migrations.Migration):

    dependencies = [
        ("projets", "0007_projet_est_dossier"),
        ("utilisateurs", "0002_utilisateur_derniere_activite"),
    ]

    operations = [
        migrations.RunPython(reprendre_existant, migrations.RunPython.noop),
    ]
