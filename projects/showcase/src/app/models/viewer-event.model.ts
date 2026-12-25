/** Evento emitido por el visor, tal como se enseña en la lista. */
export interface ViewerEvent {
  /** Número de orden; el más reciente es el mayor. */
  id: number;
  /** Nombre del output: `keySelect`, `copied`… */
  output: string;
  /** Lo que ha emitido, como JSON. */
  payload: string;
}
