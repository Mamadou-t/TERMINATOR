from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import WBS
from .serializers import WBSSerializer


class WBSViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = WBS.objects.all()
    serializer_class = WBSSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "projet"
    filterset_fields = ['projet', 'wbs_parent']
