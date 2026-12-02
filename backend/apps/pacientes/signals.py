from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver
from django.utils import timezone

from .categorias import sincronizar_categorias
from .models import MovimientoPaciente, Paciente, ProblemaPaciente


@receiver(pre_save, sender=Paciente)
def paciente_pre_save(sender, instance: Paciente, **kwargs):
    if not instance.pk:
        instance._estado_anterior = None
        instance._diagnostico_anterior = None
        instance._categoria_anterior = None
        return
    try:
        previo = Paciente.objects.only("estado", "diagnostico", "categoria").get(pk=instance.pk)
        instance._estado_anterior = previo.estado
        instance._diagnostico_anterior = previo.diagnostico
        instance._categoria_anterior = previo.categoria
    except Paciente.DoesNotExist:
        instance._estado_anterior = None
        instance._diagnostico_anterior = None
        instance._categoria_anterior = None


@receiver(post_save, sender=Paciente)
def paciente_post_save(sender, instance: Paciente, created: bool, **kwargs):
    # Las categorías se sincronizan al crear al paciente o al cambiar su diagnóstico o su categoría principal.
    # (El `bulk_create` del importador y los comandos con `update()` no pasan por aquí.)
    if not kwargs.get("raw") and (
        created
        or getattr(instance, "_diagnostico_anterior", None) != instance.diagnostico
        or getattr(instance, "_categoria_anterior", None) != instance.categoria
    ):
        sincronizar_categorias(instance)

    estado_anterior = getattr(instance, "_estado_anterior", None)
    if created or estado_anterior == instance.estado:
        return

    Paciente.objects.filter(pk=instance.pk).update(fecha_cambio_estado=timezone.now())
    MovimientoPaciente.objects.create(
        paciente=instance,
        usuario=getattr(instance, "_movimiento_usuario", None),
        estado_anterior=estado_anterior,
        estado_nuevo=instance.estado,
        notas=getattr(instance, "_movimiento_notas", ""),
    )


@receiver(post_save, sender=ProblemaPaciente)
def problema_post_save(sender, instance: ProblemaPaciente, **kwargs):
    """Un problema abierto suma su categoría al paciente; confirmarlo, descartarlo o cerrarlo la ajusta."""
    if not kwargs.get("raw"):
        sincronizar_categorias(instance.paciente)


@receiver(post_delete, sender=ProblemaPaciente)
def problema_post_delete(sender, instance: ProblemaPaciente, origin=None, **kwargs):
    # Un borrado en cascada iniciado en el paciente no sincroniza: el paciente se está borrando.
    if isinstance(origin, Paciente) or getattr(origin, "model", None) is Paciente:
        return
    paciente = Paciente.objects.filter(pk=instance.paciente_id).first()
    if paciente is not None:
        sincronizar_categorias(paciente)
