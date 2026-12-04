from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import Risque
from .serializers import RisqueSerializer


class RisqueViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = Risque.objects.all()
    serializer_class = RisqueSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "wbs__projet"
    filterset_fields = {
        'wbs': ['exact'],
        'wbs__projet': ['exact'],
    }
