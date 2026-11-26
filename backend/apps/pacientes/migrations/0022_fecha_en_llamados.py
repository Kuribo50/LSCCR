from django.db import migrations, models
from django.db.models import F


def rellenar_fecha_en_llamados(apps, schema_editor):
    """Pacientes que ya estaban en la cola: usa su último cambio de estado, o su creación."""
    Paciente = apps.get_model("pacientes", "Paciente")
    en_cola = Paciente.objects.filter(
        kine_asignado__isnull=False, estado__in=["PENDIENTE", "RESCATE"]
    )
    en_cola.filter(fecha_cambio_estado__isnull=False).update(fecha_en_llamados=F("fecha_cambio_estado"))
    en_cola.filter(fecha_en_llamados__isnull=True).update(fecha_en_llamados=F("creado_en"))


class Migration(migrations.Migration):

    dependencies = [
        ("pacientes", "0021_catalogo_diagnosticos"),
    ]

    operations = [
        migrations.AddField(
            model_name="paciente",
            name="fecha_en_llamados",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(rellenar_fecha_en_llamados, migrations.RunPython.noop),
    ]
