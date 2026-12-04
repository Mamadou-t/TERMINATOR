from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import Approvisionnement, Subir
from .serializers import ApprovisionnementSerializer, SubirSerializer


class ApprovisionnementViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = Approvisionnement.objects.all()
    serializer_class = ApprovisionnementSerializer
    permission_classes = [permissions.IsAuthenticated]
    # Rattache au projet via SUBIR (cree juste apres l'approvisionnement).
    projet_path = "subir__activite__wbs__projet"


class SubirViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    """Gestion de l'association SUBIR (ACTIVITES <-> APPROVISIONNEMENT)."""

    queryset = Subir.objects.all()
    serializer_class = SubirSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "activite__wbs__projet"
    filterset_fields = {
        'activite': ['exact'],
        'approvisionnement': ['exact'],
        'activite__wbs__projet': ['exact'],
    }
