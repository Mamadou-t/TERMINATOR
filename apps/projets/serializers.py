from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.utilisateurs.serializers import UtilisateurSerializer

from .models import ConfigurationTableauBord, MembreProjet, Projet

Utilisateur = get_user_model()


ROLES_MEMBRE = ("Chef de projet", "Collaborateur")


class ProjetSerializer(serializers.ModelSerializer):
    class Meta:
        model = Projet
        fields = "__all__"
        read_only_fields = ("id", "cree_le", "modifie_le")

    def validate(self, attrs):
        instance = self.instance
        parent = attrs.get("projet_parent", instance.projet_parent if instance else None)
        parent_change = parent is not None and (instance is None or parent.pk != instance.projet_parent_id)

        if parent_change:
            # Pas de cycle : le parent ne peut pas etre le projet lui-meme ni un descendant.
            if instance is not None:
                ancetre = parent
                while ancetre is not None:
                    if ancetre.pk == instance.pk:
                        raise serializers.ValidationError(
                            {"projet_parent": "Un projet ne peut pas etre range dans lui-meme ou un de ses sous-projets."}
                        )
                    ancetre = ancetre.projet_parent
            if not parent.est_dossier and not parent.est_vide():
                raise serializers.ValidationError(
                    {"projet_parent": "On ne peut ajouter un sous-projet qu'a un dossier ou a un projet encore vide."}
                )

        if instance is not None and "est_dossier" in attrs and attrs["est_dossier"] != instance.est_dossier:
            if attrs["est_dossier"] and not instance.est_vide():
                raise serializers.ValidationError(
                    {"est_dossier": "Seul un projet vide peut etre transforme en dossier."}
                )
            if not attrs["est_dossier"] and instance.sous_projets.exists():
                raise serializers.ValidationError(
                    {"est_dossier": "Ce dossier contient des sous-projets : il ne peut pas redevenir un projet."}
                )
        return attrs


class ConfigurationTableauBordSerializer(serializers.ModelSerializer):
    """Tableau de bord par phase (#5)."""

    class Meta:
        model = ConfigurationTableauBord
        fields = ("id", "projet", "phase", "widgets", "modifie_le")
        read_only_fields = ("id", "modifie_le")

    def validate_widgets(self, value):
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise serializers.ValidationError("widgets doit etre une liste de cles (chaines).")
        return value


class MembreProjetSerializer(serializers.ModelSerializer):
    """
    Membre du projet (#4). A la creation, on designe le compte par son email
    (le front ne connait pas les UUID des comptes) ; en lecture, on renvoie
    le profil de l'utilisateur, dont derniere_activite pour la presence.
    """

    email = serializers.EmailField(write_only=True, required=False)
    utilisateur_detail = UtilisateurSerializer(source="utilisateur", read_only=True)

    class Meta:
        model = MembreProjet
        fields = ("id", "projet", "utilisateur", "email", "utilisateur_detail", "role", "cree_le")
        read_only_fields = ("id", "utilisateur", "cree_le")

    def validate_role(self, value):
        if value not in ROLES_MEMBRE:
            raise serializers.ValidationError(f"Role invalide. Valeurs possibles : {', '.join(ROLES_MEMBRE)}.")
        return value

    def validate(self, attrs):
        email = attrs.pop("email", None)
        if self.instance is not None and "projet" in attrs and attrs["projet"] != self.instance.projet:
            raise serializers.ValidationError({"projet": "On ne peut pas deplacer un membre vers un autre projet."})
        if self.instance is None:
            if not email:
                raise serializers.ValidationError({"email": "L'email du compte a ajouter est requis."})
            try:
                attrs["utilisateur"] = Utilisateur.objects.get(email__iexact=email.strip())
            except Utilisateur.DoesNotExist:
                raise serializers.ValidationError(
                    {"email": "Aucun compte Terminator n'existe avec cet email. La personne doit d'abord s'inscrire."}
                )
            if MembreProjet.objects.filter(projet=attrs["projet"], utilisateur=attrs["utilisateur"]).exists():
                raise serializers.ValidationError({"email": "Cet utilisateur est deja membre du projet."})
        return attrs
