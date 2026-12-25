/** Error de un texto JSON: el mensaje ya traducido y la línea (si se conoce). */
export interface JvTextError {
  message: string;
  line: number | null;
}

/** Clave repetida dentro de un mismo objeto del texto JSON. */
export interface DuplicateKey {
  key: string;
  /** Ruta del objeto que la contiene, p. ej. "config.columns[].columnField[]" ("" en la raíz). */
  path: string;
  line: number;
  column: number;
}

/** Nivel abierto (objeto o array) mientras findDuplicateKeys recorre el texto. */
export interface DuplicateKeyLevel {
  isObject: boolean;
  keys: Set<string>;
  /** Nombre con el que se entra a este nivel desde el padre ("columns", "[]"…). */
  label: string;
  /** Última clave leída en este objeto: da nombre al siguiente nivel. */
  lastKey: string;
}

/** Posición en un texto; las dos empiezan en 1. */
export interface JvTextLocation {
  line: number;
  column: number;
}

/** Bloque abierto mientras pointerLocations recorre el texto. */
export interface JvTextLevel {
  pointer: string;
  isObject: boolean;
  /** Clave o índice actual; null si en el objeto falta por leer la clave. */
  key: string | number | null;
}
