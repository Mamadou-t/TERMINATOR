from rest_framework import viewsets, permissions

from apps.core.acces import ProjetScopedMixin

from .models import Charte, LigneBudgetairePrevisionnelle, LigneCalendrierPrevisionnel
from .serializers import (
    CharteSerializer,
    LigneBudgetairePrevisionnelleSerializer,
    LigneCalendrierPrevisionnelSerializer,
)


class CharteViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = Charte.objects.all()
    serializer_class = CharteSerializer
    permission_classes = [permissions.IsAuthenticated]
    # Lien inverse du OneToOne Projet.charte (pose juste apres la creation).
    projet_path = "projet"


class LigneBudgetairePrevisionnelleViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = LigneBudgetairePrevisionnelle.objects.all()
    serializer_class = LigneBudgetairePrevisionnelleSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "charte__projet"
    filterset_fields = ["charte"]


class LigneCalendrierPrevisionnelViewSet(ProjetScopedMixin, viewsets.ModelViewSet):
    queryset = LigneCalendrierPrevisionnel.objects.all()
    serializer_class = LigneCalendrierPrevisionnelSerializer
    permission_classes = [permissions.IsAuthenticated]
    projet_path = "charte__projet"
    filterset_fields = ["charte"]
