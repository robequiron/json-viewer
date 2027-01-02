/** Tramo de un texto: desde `start` (incluido) hasta `end` (sin incluir). */
export interface JvTextRange {
  start: number;
  end: number;
}

/** Objeto o array del texto en edición que ocupa más de una línea: lo que hay entre sus llaves o corchetes. */
export interface JvDraftBlock extends JvTextRange {
  /** Bloques que lo contienen (0 = la raíz). */
  depth: number;
}

/** Cambio en un texto: lo que había en `start` y lo que lo sustituye. */
export interface JvTextChange {
  start: number;
  removed: string;
  inserted: string;
}

/** Cambio que se puede deshacer. */
export interface JvDraftEdit extends JvTextChange {
  /** Selección que había antes del cambio, para recuperarla al deshacerlo. */
  selectionBefore: JvTextRange;
}

/** Línea que se ve en el modo edición. */
export interface JvDraftLine {
  /** Número de línea en el texto completo. */
  line: number;
  /** Bloque que se puede contraer o expandir desde esta línea, o null. */
  block: JvTextRange | null;
  /** Si ese bloque está contraído. */
  isFolded: boolean;
}
