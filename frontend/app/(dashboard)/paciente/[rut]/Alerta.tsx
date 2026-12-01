import { FiAlertTriangle } from 'react-icons/fi'

/** Triángulo amarillo para un dato con problema (falta, no cuadra). El motivo va en el tooltip y para lectores de pantalla. */
export default function Alerta({ motivo, size = 14 }: { motivo: string; size?: number }) {
  return (
    <span title={motivo} className="inline-flex shrink-0 text-amber-500">
      <FiAlertTriangle size={size} aria-hidden="true" />
      <span className="sr-only">{motivo}</span>
    </span>
  )
}
