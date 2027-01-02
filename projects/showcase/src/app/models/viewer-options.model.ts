/** Opciones del visor que se pueden cambiar en la demostración. */
export interface ViewerOptions {
  searchable: boolean;
  /** Ir a una línea por su número ([lineNavigation]). */
  lineNavigation: boolean;
  showLineNumbers: boolean;
  copyable: boolean;
  editable: boolean;
  /** Botones de deshacer y rehacer ([undoable]). */
  undoable: boolean;
  /** Arrastrar propiedades dentro de su nivel ([reorderable]). */
  reorderable: boolean;
  /** Botones de ordenar alfabéticamente ([sortable]). */
  sortable: boolean;
  /** Pasa el esquema del tren: controles al editar y errores del esquema ([schema]). */
  schema: boolean;
  /** Marca los coches con más reservas que plazas ([errorPointers]). */
  errors: boolean;
  /** Señala el bloque que viene de otro fichero ([regions]). */
  regions: boolean;
  /** Añade un botón propio en el número de cada coche ([actions]). */
  actions: boolean;
  /** Colores oscuros, cambiados con las variables CSS del visor. */
  dark: boolean;
  lang: 'es' | 'en';
  /** Niveles abiertos al empezar. */
  defaultDepth: number;
  /** Niveles de la línea de expansión ([expansionLevels]). */
  expansionLevels: number;
}

/** Nombre de una opción de sí o no. */
export type ViewerToggle = Exclude<keyof ViewerOptions, 'lang' | 'defaultDepth' | 'expansionLevels'>;

/** Casilla de una opción de sí o no. */
export interface ViewerToggleField {
  name: ViewerToggle;
  label: string;
  /** Qué se puede probar al activarla. */
  hint: string;
}
