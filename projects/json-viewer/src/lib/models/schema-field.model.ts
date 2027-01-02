import { JvSchema } from './schema.model';

/** Control con el que se cambia un valor desde su línea. */
export type JvSchemaControl = 'select' | 'boolean' | 'color' | 'number' | 'text';

/** Uno de los valores que admite una propiedad. */
export interface JvSchemaOption {
  value: unknown;
  /** Valor escrito como JSON y, si el esquema le pone nombre, el nombre detrás. */
  label: string;
}

/** Lo que dice el esquema de un valor, reunido de todas sus palabras clave. */
export interface JvSchemaTraits {
  /** Valores posibles, o null si no es una lista cerrada. */
  options: JvSchemaOption[] | null;
  /** Tipos posibles, o null si no se indican. */
  types: string[] | null;
  isColor: boolean;
  readOnly: boolean;
  /** Identifica a su elemento (`x-identifier`). */
  isIdentifier: boolean;
  minimum?: number;
  maximum?: number;
  multipleOf?: number;
  minItems: number;
  maxItems: number;
  uniqueItems: boolean;
  /** Elementos con esquema propio al principio del array (`prefixItems`). */
  prefixLength: number;
}

/** Cómo se enseña y se cambia un valor según el esquema. */
export interface JvSchemaField {
  /** Control para cambiarlo, o null si no se cambia desde su línea. */
  control: JvSchemaControl | null;
  /** Valores que se pueden elegir (con el control `select`). */
  options: JvSchemaOption[];
  /** Posición del valor actual en `options`, o -1 si no está. */
  selectedIndex: number;
  /** Color CSS del valor, para la muestra; null si no es un color. */
  color: string | null;
  /** El mismo color como #rrggbb, para el selector. */
  hexColor: string;
  /** Valor actual, sin comillas, para los controles `number` y `text`. */
  text: string;
  /** Si admite null: con el control `number`, al dejarlo vacío. */
  acceptsNull: boolean;
  /** Límites del control `number`; null si no hay. */
  minimum: number | null;
  maximum: number | null;
  step: number | 'any';
  /** Si identifica al elemento de un array (`x-identifier`): no se cambia en todos a la vez. */
  isIdentifier: boolean;
  /** Esquemas que tiene que cumplir el valor nuevo. */
  schemas: JvSchema[];
  /** Array al que se le puede añadir un elemento. */
  canAddItem: boolean;
  /** Elemento que se puede quitar de su array. */
  canRemove: boolean;
}
