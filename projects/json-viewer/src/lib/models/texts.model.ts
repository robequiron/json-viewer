/** Texto con singular y plural: { "one": "1 elemento", "other": "{count} elementos" }. */
export interface JvPlural {
  one: string;
  other: string;
}

/**
 * Explicación de cada error del esquema ([schema]), con los huecos {types}, {values}, {value}, {key},
 * {limit} y {pattern}. Son opcionales: los que falten en una traducción propia salen en español.
 */
export interface JvSchemaErrorTexts {
  schemaFalse?: string;
  schemaType?: string;
  schemaEnum?: string;
  schemaConst?: string;
  schemaRequired?: string;
  schemaAdditional?: string;
  schemaPropertyName?: string;
  schemaMinimum?: string;
  schemaMaximum?: string;
  schemaExclusiveMinimum?: string;
  schemaExclusiveMaximum?: string;
  schemaMultipleOf?: string;
  schemaMinLength?: string;
  schemaMaxLength?: string;
  schemaPattern?: string;
  schemaMinItems?: string;
  schemaMaxItems?: string;
  schemaUniqueItems?: string;
  schemaIdentifier?: string;
  schemaContains?: string;
  schemaMinProperties?: string;
  schemaMaxProperties?: string;
  schemaNot?: string;
  schemaAnyOf?: string;
  schemaOneOf?: string;
}

/**
 * Textos del visor JSON. Es la forma de los ficheros i18n/<idioma>.json:
 * para traducir el visor basta con copiar es.json, traducir sus valores y
 * pasar el objeto con el input [texts] o el token JV_TEXTS.
 * Los huecos van entre llaves: {count}, {line}, {column}, {key}, {path}, {more},
 * {location}, {detail}.
 */
export interface JvTexts extends JvSchemaErrorTexts {
  /** Visor sin datos. */
  empty: string;
  /** Ayuda al pasar el ratón por una clave. */
  selectKey: string;
  /** Resumen de un bloque plegado. */
  items: JvPlural;
  properties: JvPlural;
  /** Botón de abrir un bloque. Opcional: si falta en una traducción propia, sale en español. */
  expand?: string;
  /** Botón de cerrar un bloque. Opcional: si falta en una traducción propia, sale en español. */
  collapse?: string;
  /** Nombre del control de niveles, para lectores de pantalla. Opcional, como los dos anteriores. */
  expandedLevels?: string;
  /** Último paso de ese control, que lo expande todo. En el círculo se ve su inicial: «T». */
  allLevels?: string;
  // ---- Modo edición ----
  /** Botones para elegir cómo se edita. Opcionales: si faltan en una traducción propia, salen en español. */
  editMode?: string;
  visualMode?: string;
  textMode?: string;
  /** Aviso con un array de objetos seleccionado: "Editas a la vez los {count} elementos de «{path}»". Opcional. */
  groupEditing?: string;
  /** Ayuda de las propiedades que entonces no se pueden cambiar. Opcional. */
  groupLocked?: string;
  /** Lo mismo, para un identificador (`x-identifier`). Opcional. */
  identifierLocked?: string;
  apply: string;
  cancel: string;
  valid: string;
  shortcuts: string;
  /** "(línea {line}, columna {column})" */
  location: string;
  /** "JSON no válido {location}: {detail}" */
  invalidJson: string;
  /** "Clave repetida «{key}»{path} {location}{more}" */
  duplicateKey: string;
  /** Se pone en {path} de duplicateKey: " en {path}". */
  inPath: string;
  /** Se pone en {more} de duplicateKey: " (y {count} más)". */
  andMore: string;
  // ---- Buscador ----
  /** Botón de buscar y texto gris del buscador. */
  search: string;
  /** Posición en los resultados: "{current} de {count}". */
  matchCount: string;
  noMatches: string;
  previous: string;
  next: string;
  // ---- Orden de las propiedades (opcionales: si faltan en una traducción propia, salen en español) ----
  /** Botones que ordenan un nivel; detrás se añade su ruta: "Ordenar de la A a la Z: config". */
  sortAscending?: string;
  sortDescending?: string;
  /** Asa para arrastrar una propiedad. */
  moveProperty?: string;
  // ---- Deshacer y rehacer (opcionales: si faltan en una traducción propia, salen en español) ----
  undo?: string;
  redo?: string;
  // ---- Ir a una línea (opcionales: si faltan en una traducción propia, salen en español) ----
  /** Botón que pide el número de línea. */
  goToLine?: string;
  /** Texto gris de la casilla: "Línea, del 1 al {count}". */
  lineRange?: string;
  /** Botón que va a la línea escrita. */
  go?: string;
  /** Botón que cierra el buscador o la casilla de la línea. */
  close?: string;
  // ---- Copiar ----
  copyValue: string;
  copyPath: string;
  /** Aviso breve tras copiar. */
  copied: string;
  // ---- Esquema (opcionales: si faltan en una traducción propia, salen en español) ----
  /** Ayuda de los controles que cambian un valor desde su línea. */
  chooseValue?: string;
  chooseColor?: string;
  /** Botones de añadir y quitar elementos de un array. */
  addItem?: string;
  removeItem?: string;
  /** "No cumple el esquema {location}: {detail}{more}" */
  invalidSchema?: string;
}
