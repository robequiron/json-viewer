import { JvSchema } from './schema.model';
import { JvSchemaErrorTexts } from './texts.model';

/** Un valor del JSON que no cumple el esquema. */
export interface JvSchemaIssue {
  /** Puntero del valor: "#/config/columns/0". */
  pointer: string;
  /** Texto de JvTexts que explica el error. */
  text: keyof JvSchemaErrorTexts;
  /** Datos para los huecos del texto. */
  params: Record<string, string | number>;
}

/** Esquema que se aplica a un valor del JSON. */
export interface JvSchemaRecord {
  pointer: string;
  schema: JvSchema;
  /** Viene de la rama de un `anyOf` u `oneOf` que se ha elegido por el valor actual. */
  fromBranch: boolean;
}

/** Resultado de comprobar un valor con un esquema. */
export interface JvSchemaEvaluation {
  issues: JvSchemaIssue[];
  /** Esquemas que se aplican a lo que contiene el valor. */
  records: JvSchemaRecord[];
  /** Propiedades e índices ya comprobados, para `unevaluatedProperties` y `unevaluatedItems`. */
  evaluatedKeys: Set<string>;
}
