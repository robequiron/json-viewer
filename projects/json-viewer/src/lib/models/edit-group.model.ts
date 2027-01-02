/** Array de objetos seleccionado en la edición visual: sus elementos se editan a la vez. */
export interface JvEditGroup {
  /** Puntero del array. */
  pointer: string;
  /** Número de elementos. */
  count: number;
  /** Rutas, desde cada elemento, de las propiedades que tienen todos: "/numero", "/direccion/calle". */
  commonPaths: Set<string>;
}
