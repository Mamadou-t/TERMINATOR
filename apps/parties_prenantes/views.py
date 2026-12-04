from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import Impliquer, Particier, PartiePrenante
from .serializers import ImpliquerSerializer, ParticierSerializer, PartiePrenanteSerializer


class PartiePrenanteViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = PartiePrenante.objects.all()
    serializer_class = PartiePrenanteSerializer
    permission_classes = [permissions.IsAuthenticated]
    # Rattachee aux projets via IMPLIQUER (creee juste avant le lien).
    projet_path = "projets"


class ImpliquerViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    """Gestion de l'association IMPLIQUER (PROJET <-> PARTIE_PRENANTE)."""

    queryset = Impliquer.objects.all()
    serializer_class = ImpliquerSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "projet"
    filterset_fields = ['projet', 'partie_prenante']


class ParticierViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    """Gestion de l'association PARTICIER (PARTIE_PRENANTE <-> ACTIVITES)."""

    queryset = Particier.objects.all()
    serializer_class = ParticierSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "activite__wbs__projet"
