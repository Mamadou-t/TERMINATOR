from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import Ressource
from .serializers import RessourceSerializer


class RessourceViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = Ressource.objects.all()
    serializer_class = RessourceSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "activite__wbs__projet"
    filterset_fields = {
        'activite': ['exact'],
        'activite__wbs__projet': ['exact'],
    }
