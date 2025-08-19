from django.urls import path
from . import views
from .views import StudyCohort, Characteristics

urlpatterns = [
    path("search/", views.search),
    path("api/get_title/", views.get_title, name="get_title"),
    path('studycohort/', StudyCohort.as_view(), name='studycohort'),
    path("characteristics/", Characteristics.as_view(), name="characteristics"),
]
 