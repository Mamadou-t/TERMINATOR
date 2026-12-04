from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import Activite
from .serializers import ActiviteSerializer


class ActiviteViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = Activite.objects.all()
    serializer_class = ActiviteSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "wbs__projet"
    filterset_fields = {
        'wbs': ['exact'],
        'wbs__projet': ['exact'],
    }
