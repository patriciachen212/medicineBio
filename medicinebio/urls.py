from django.contrib import admin
from django.urls import path, include

urlpatterns = [
    path("admin/", admin.site.urls),
    path("drugbio/drug_web/", include("drug_web.urls")), 
]