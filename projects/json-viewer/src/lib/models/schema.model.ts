/** Esquema JSON Schema 2020-12: un objeto con palabras clave, o true (todo vale) o false (nada vale). */
export type JvSchema = boolean | JvSchemaObject;

/**
 * Palabras clave de JSON Schema 2020-12 que usa el visor. Los tipos son amplios para poder pasar un
 * fichero .json importado tal cual; las palabras que no se conocen se ignoran.
 */
export interface JvSchemaObject {
  $id?: string;
  $ref?: string;
  $anchor?: string;
  $dynamicRef?: string;
  $dynamicAnchor?: string;
  $defs?: Record<string, JvSchema>;
  /** Nombre de una opción, cuando acompaña a `const` dentro de `oneOf` o `anyOf`. */
  title?: string;
  /** Valor con el que se crea un elemento nuevo de un array. */
  default?: unknown;
  /** Si es true, el valor no se puede cambiar desde su línea (tampoco lo que contiene). */
  readOnly?: boolean;
  /**
   * Palabra clave del visor, que no es del estándar: el valor identifica al elemento de un array que lo contiene.
   * Avisa si se repite entre los elementos y no se puede cambiar en todos a la vez.
   */
  'x-identifier'?: boolean;
  /** Solo se usa `color`: el valor es un color CSS y se elige con un selector. */
  format?: string;
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  allOf?: JvSchema[];
  anyOf?: JvSchema[];
  oneOf?: JvSchema[];
  not?: JvSchema;
  if?: JvSchema;
  then?: JvSchema;
  else?: JvSchema;
  // ---- Números ----
  multipleOf?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  // ---- Textos ----
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  // ---- Arrays ----
  prefixItems?: JvSchema[];
  items?: JvSchema;
  contains?: JvSchema;
  minContains?: number;
  maxContains?: number;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  unevaluatedItems?: JvSchema;
  // ---- Objetos ----
  properties?: Record<string, JvSchema>;
  patternProperties?: Record<string, JvSchema>;
  additionalProperties?: JvSchema;
  propertyNames?: JvSchema;
  required?: string[];
  dependentRequired?: Record<string, string[]>;
  dependentSchemas?: Record<string, JvSchema>;
  minProperties?: number;
  maxProperties?: number;
  unevaluatedProperties?: JvSchema;
  [keyword: string]: unknown;
}
