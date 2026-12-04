from django.db import models

from apps.core.models import BaseModel


class Projet(BaseModel):
    """Entite PROJET du MLD Terminator (entite centrale)."""

    nom_projet = models.CharField(max_length=255)
    code_projet = models.CharField(max_length=50, unique=True)
    description_projet = models.TextField(blank=True)
    # Date metier du MLD (distincte de BaseModel.cree_le, qui est la date
    # technique d'enregistrement en base).
    date_creation = models.DateField()
    date_debut_prevue = models.DateField()
    date_fin_prevue = models.DateField()
    # TODO: valeurs exactes de l'enum a confirmer (brouillon, actif, cloture, ...)
    statut_projet = models.CharField(max_length=50)
    budget_total = models.DecimalField(max_digits=16, decimal_places=2)

    # Ordre manuel dans la fratrie (monter/descendre). Par defaut 0 ; le tri
    # secondaire (recence/creation) departage tant qu'aucun ordre n'est pose.
    ordre = models.IntegerField(default=0)

    # Taux (%) de la cascade de couts BTP (debourse sec -> cout de vente),
    # appliques au niveau projet.
    taux_frais = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    taux_majorations = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    taux_marge_aleas = models.DecimalField(max_digits=6, decimal_places=2, default=0)

    # Type choisi a la creation : un DOSSIER regroupe des sous-projets (ou
    # d'autres dossiers) et n'a pas de donnees propres, seulement une
    # synthese. Seul un dossier (ou un projet encore vide, converti alors en
    # dossier) peut recevoir des sous-projets.
    est_dossier = models.BooleanField(default=False)

    # Association recursive du MLD (id_projet_1) : hierarchie projet parent /
    # sous-projets (ex: lots dans un projet BTP global, cf. fichiers
    # "betalot 2"). A confirmer : cascade ou detachement (SET_NULL) souhaite
    # a la suppression du projet parent.
    projet_parent = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="sous_projets",
    )

    # Associations 1:1 du MLD : chaque projet a exactement une charte, un
    # perimetre, et une racine WBS (id_charte, id_perimetre, id_wbs_).
    charte = models.OneToOneField(
        "charte.Charte",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="projet",
    )
    perimetre = models.OneToOneField(
        "perimetre.Perimetre",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="projet",
    )
    wbs_racine = models.OneToOneField(
        "wbs.WBS",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="projet_racine",
    )

    # Association N:N du MLD, materialisee par la table IMPLIQUER (cf.
    # apps.parties_prenantes). Les approvisionnements d'un projet se
    # retrouvent transitivement via SUBIR -> ACTIVITES -> WBS -> PROJET
    # (cf. apps.approvisionnement.Subir), pas par un M2M direct ici.
    parties_prenantes = models.ManyToManyField(
        "parties_prenantes.PartiePrenante",
        through="parties_prenantes.Impliquer",
        related_name="projets",
        blank=True,
    )

    class Meta:
        verbose_name = "projet"
        verbose_name_plural = "projets"

    def __str__(self):
        return f"{self.code_projet} - {self.nom_projet}"

    def est_vide(self):
        """Aucune donnee saisie (WBS, livrables, parties prenantes, budget/calendrier)."""
        if self.wbs_elements.exists() or self.livrables.exists():
            return False
        if self.parties_prenantes.exists():
            return False
        if self.charte_id and (
            self.charte.lignes_budgetaires.exists() or self.charte.lignes_calendrier.exists()
        ):
            return False
        return True


class MembreProjet(BaseModel):
    """
    Membre du projet (#4) : compte UTILISATEUR ayant acces au projet.
    Distinct des PARTIES_PRENANTES (au sens PMBOK, pas forcement un compte).
    """

    projet = models.ForeignKey(
        "projets.Projet",
        on_delete=models.CASCADE,
        related_name="membres",
    )
    utilisateur = models.ForeignKey(
        "utilisateurs.Utilisateur",
        on_delete=models.CASCADE,
        related_name="projets_membres",
    )
    # Role informel (Chef de projet, Collaborateur, Lecteur...) ; enum a confirmer.
    role = models.CharField(max_length=50, blank=True, default="Collaborateur")

    class Meta:
        verbose_name = "membre du projet"
        verbose_name_plural = "membres du projet"
        ordering = ["cree_le"]
        constraints = [
            models.UniqueConstraint(
                fields=["projet", "utilisateur"], name="uniq_membre_projet_utilisateur"
            )
        ]

    def __str__(self):
        return f"{self.utilisateur_id} / {self.projet_id}"


class ConfigurationTableauBord(BaseModel):
    """
    Tableau de bord par phase (#5) : liste ordonnee des widgets affiches pour
    un projet et une phase PMBOK. Partagee entre les membres du projet.
    """

    projet = models.ForeignKey(
        "projets.Projet",
        on_delete=models.CASCADE,
        related_name="configurations_tdb",
    )
    # Slug de phase cote front : Demarrage, Planification, Execution,
    # Surveillance, Cloture.
    phase = models.CharField(max_length=30)
    # Liste ordonnee des cles de widgets (catalogue defini cote front).
    widgets = models.JSONField(default=list, blank=True)

    class Meta:
        verbose_name = "configuration du tableau de bord"
        verbose_name_plural = "configurations du tableau de bord"
        constraints = [
            models.UniqueConstraint(fields=["projet", "phase"], name="uniq_tdb_projet_phase")
        ]

    def __str__(self):
        return f"{self.projet_id} / {self.phase}"
