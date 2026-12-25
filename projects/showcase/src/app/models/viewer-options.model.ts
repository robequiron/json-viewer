/** Opciones del visor que se pueden cambiar en la demostración. */
export interface ViewerOptions {
  searchable: boolean;
  /** Ir a una línea por su número ([lineNavigation]). */
  lineNavigation: boolean;
  showLineNumbers: boolean;
  copyable: boolean;
  editable: boolean;
  /** Pasa el esquema del tren: controles en cada línea y errores del esquema ([schema]). */
  schema: boolean;
  /** Marca los coches con más reservas que plazas ([errorPointers]). */
  errors: boolean;
  /** Señala el bloque que viene de otro fichero ([regions]). */
  regions: boolean;
  /** Añade el botón de cambiar true/false ([actions]). */
  actions: boolean;
  /** Colores oscuros, cambiados con las variables CSS del visor. */
  dark: boolean;
  lang: 'es' | 'en';
  /** Niveles abiertos al empezar. */
  defaultDepth: number;
}

/** Nombre de una opción de sí o no. */
export type ViewerToggle = Exclude<keyof ViewerOptions, 'lang' | 'defaultDepth'>;

/** Casilla de una opción de sí o no. */
export interface ViewerToggleField {
  name: ViewerToggle;
  label: string;
  /** Qué se puede probar al activarla. */
  hint: string;
}
