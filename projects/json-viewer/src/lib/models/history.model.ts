/** Cambio ya emitido con `valueEdit`, a la espera de que la aplicación lo devuelva en `[value]`. */
export interface JvEmittedChange {
  /** De dónde viene: de aplicar una edición, de deshacer o de rehacer. */
  action: "apply" | "undo" | "redo";
  /** JSON emitido. */
  value: unknown;
}
