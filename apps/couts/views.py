from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import Cout
from .serializers import CoutSerializer


class CoutViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = Cout.objects.all()
    serializer_class = CoutSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "activite__wbs__projet"
    filterset_fields = {
        'activite': ['exact'],
        'activite__wbs__projet': ['exact'],
    }
