from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import Perimetre
from .serializers import PerimetreSerializer


class PerimetreViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = Perimetre.objects.all()
    serializer_class = PerimetreSerializer
    permission_classes = [permissions.IsAuthenticated]
    # Lien inverse du OneToOne Projet.perimetre (pose juste apres la creation).
    projet_path = "projet"
