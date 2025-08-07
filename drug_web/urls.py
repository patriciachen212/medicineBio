from django.urls import path
from . import views

urlpatterns = [
    path("search/", views.search),
    # path("test/", views.test),
    path("api/get_title/", views.get_title, name="get_title"),
    path("api/get_flow_data/", views.get_flow_data, name="get_flow_data"),
    path("api/get_chart_data/", views.get_chart_data, name="get_chart_data"),
]
