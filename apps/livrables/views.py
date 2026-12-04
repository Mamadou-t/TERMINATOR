from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import Livrable
from .serializers import LivrableSerializer


class LivrableViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = Livrable.objects.all()
    serializer_class = LivrableSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "projet"
    filterset_fields = ['projet']
