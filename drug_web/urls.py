from django.urls import path
from . import views
from .views import StudyCohort, Characteristics, EventRates, RiskEstimate

urlpatterns = [
    path("search/", views.search),
    path("api/get_title/", views.get_title, name="get_title"),
    path("codingtable/", views.get_coding_table, name="coding_table"),

    path('studycohort/', StudyCohort.as_view(), name='studycohort'),
    path("characteristics/", Characteristics.as_view(), name="characteristics"),
    path("eventrates/", EventRates.as_view(), name="eventrates"),
    path("riskestimate/", RiskEstimate.as_view(), name="riskestimate"),
]
 