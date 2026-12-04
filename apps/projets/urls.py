from rest_framework.routers import DefaultRouter

from .views import ConfigurationTableauBordViewSet, MembreProjetViewSet, ProjetViewSet

router = DefaultRouter()
# Les sous-ressources doivent etre enregistrees avant la route racine du projet.
router.register(r"membres", MembreProjetViewSet, basename="membres-projet")
router.register(r"tableaux-de-bord", ConfigurationTableauBordViewSet, basename="tableaux-de-bord")
router.register(r"", ProjetViewSet, basename="projets")

urlpatterns = router.urls
