import { isJsonObject, JsonSchemaEvaluator } from './json-schema.evaluator';
import { escapeSegment, JV_ROOT_KEY, jsonEquals, parseCssColor, primitiveDisplay } from '../utils/json-viewer.utils';
import { JvSchemaIssue, JvSchemaRecord } from '../models/schema-evaluation.model';
import { JvSchemaControl, JvSchemaField, JvSchemaOption, JvSchemaTraits } from '../models/schema-field.model';
import { JvSchema, JvSchemaObject } from '../models/schema.model';

/** Niveles que se rellenan al crear un elemento nuevo: corta los esquemas que se contienen a sí mismos. */
const MAX_NEW_ITEM_DEPTH = 8;

/** Valor que se puede copiar sin compartirlo con el esquema. */
function cloneJson(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function toOption(value: unknown, title?: string): JvSchemaOption {
  const label = primitiveDisplay(value).display;
  return { value, label: title ? `${label} · ${title}` : label };
}

/** El dato que tienen los dos o, si solo lo tiene uno, el de ese. */
function combine<Value>(
  first: Value | null | undefined,
  second: Value | null | undefined,
  both: (first: Value, second: Value) => Value
): Value | undefined {
  return first == null ? second ?? undefined : second == null ? first : both(first, second);
}

/** Tipos comunes a dos listas; "integer" es también "number". */
function commonTypes(first: string[], second: string[]): string[] {
  const admits = (types: string[], type: string): boolean =>
    types.includes(type) || (type === 'integer' && types.includes('number'));
  return [...new Set([...first, ...second])].filter((type) => admits(first, type) && admits(second, type));
}

function emptyTraits(): JvSchemaTraits {
  return {
    options: null,
    types: null,
    isColor: false,
    readOnly: false,
    isIdentifier: false,
    minItems: 0,
    maxItems: Infinity,
    uniqueItems: false,
    prefixLength: 0,
  };
}

/** Lo que dicen dos esquemas que se aplican al mismo valor. */
function combineTraits(first: JvSchemaTraits, second: JvSchemaTraits): JvSchemaTraits {
  return {
    // Si los dos tienen lista, basta una: después se quitan los valores que no cumplen todos los esquemas
    options: first.options ?? second.options,
    types: combine(first.types, second.types, commonTypes) ?? null,
    isColor: first.isColor || second.isColor,
    readOnly: first.readOnly || second.readOnly,
    isIdentifier: first.isIdentifier || second.isIdentifier,
    minimum: combine(first.minimum, second.minimum, Math.max),
    maximum: combine(first.maximum, second.maximum, Math.min),
    multipleOf: first.multipleOf ?? second.multipleOf,
    minItems: Math.max(first.minItems, second.minItems),
    maxItems: Math.min(first.maxItems, second.maxItems),
    uniqueItems: first.uniqueItems || second.uniqueItems,
    prefixLength: Math.max(first.prefixLength, second.prefixLength),
  };
}

/** Reúne lo que dicen de un valor todas las palabras clave de su esquema, siguiendo `$ref`. */
export function schemaTraits(
  evaluator: JsonSchemaEvaluator,
  schema: JvSchema,
  visited: JvSchema[] = []
): JvSchemaTraits {
  let traits = emptyTraits();
  if (!isJsonObject(schema) || visited.includes(schema)) return traits;
  const path = [...visited, schema];

  const types = schema.type === undefined ? null : Array.isArray(schema.type) ? schema.type : [schema.type];
  traits = {
    ...traits,
    types,
    isColor: schema.format === 'color',
    readOnly: schema.readOnly === true,
    isIdentifier: schema['x-identifier'] === true,
    minimum: schema.minimum,
    maximum: schema.maximum,
    multipleOf: schema.multipleOf,
    minItems: schema.minItems ?? 0,
    maxItems: schema.maxItems ?? Infinity,
    uniqueItems: schema.uniqueItems === true,
    prefixLength: schema.prefixItems?.length ?? 0,
  };
  if (schema.const !== undefined) {
    traits.options = [toOption(schema.const, schema.title)];
  } else if (Array.isArray(schema.enum)) {
    traits.options = schema.enum.map((option) => toOption(option));
  }

  const referenced = evaluator.referenced(schema);
  const parts = [...(referenced === undefined ? [] : [referenced]), ...(schema.allOf ?? [])];
  for (const part of parts) traits = combineTraits(traits, schemaTraits(evaluator, part, path));

  for (const branches of [schema.anyOf, schema.oneOf]) {
    if (!branches?.length) continue;
    const branchTraits = branches.map((branch) => schemaTraits(evaluator, branch, path));
    const isClosedList = branchTraits.every((branch) => branch.options);
    const hasTypes = branchTraits.every((branch) => branch.types);
    traits = combineTraits(traits, {
      ...emptyTraits(),
      options: isClosedList ? branchTraits.flatMap((branch) => branch.options ?? []) : null,
      types: hasTypes ? [...new Set(branchTraits.flatMap((branch) => branch.types ?? []))] : null,
      isColor: branchTraits.some((branch) => branch.isColor),
      isIdentifier: branchTraits.some((branch) => branch.isIdentifier),
    });
  }

  // Un booleano (o null) también es una lista cerrada de valores
  if (!traits.options && traits.types?.length && traits.types.every((type) => type === 'boolean' || type === 'null')) {
    traits.options = traits.types.flatMap((type) => (type === 'null' ? [null] : [false, true])).map((option) => toOption(option));
  }
  return traits;
}

/** Avisos de los identificadores (`x-identifier`) que se repiten entre los elementos de un mismo array. */
export function identifierIssues(
  evaluator: JsonSchemaEvaluator,
  records: JvSchemaRecord[],
  valueAt: (pointer: string) => unknown
): JvSchemaIssue[] {
  const identifierBySchema = new Map<JvSchema, boolean>();
  const isIdentifier = (schema: JvSchema): boolean => {
    const known = identifierBySchema.get(schema) ?? schemaTraits(evaluator, schema).isIdentifier;
    identifierBySchema.set(schema, known);
    return known;
  };
  const identifierPointers = new Set(
    records.filter((record) => isIdentifier(record.schema)).map((record) => record.pointer)
  );

  // Se comparan los que están en el mismo sitio de cada elemento del array más cercano
  const pointersByIdentifier = new Map<string, string[]>();
  for (const pointer of identifierPointers) {
    const value = valueAt(pointer);
    const segments = pointer.split('/');
    let arrayLength = segments.length - 1;
    while (arrayLength > 0 && !Array.isArray(valueAt(segments.slice(0, arrayLength).join('/')))) arrayLength--;
    if (!arrayLength || value === null || value === undefined) continue;
    const place = [segments.slice(0, arrayLength), segments.slice(arrayLength + 1), value];
    const identifier = JSON.stringify(place);
    pointersByIdentifier.set(identifier, [...(pointersByIdentifier.get(identifier) ?? []), pointer]);
  }
  return [...pointersByIdentifier.values()]
    .filter((pointers) => pointers.length > 1)
    .flatMap((pointers) =>
      pointers.map((pointer): JvSchemaIssue => ({
        pointer,
        text: 'schemaIdentifier',
        params: { value: primitiveDisplay(valueAt(pointer)).display },
      }))
    );
}

/** Esquemas de los elementos de un array en una posición. */
function itemSchemas(evaluator: JsonSchemaEvaluator, schema: JvSchema, index: number, visited: JvSchema[] = []): JvSchema[] {
  if (!isJsonObject(schema) || visited.includes(schema)) return [];
  const path = [...visited, schema];
  const found: JvSchema[] = [];
  const ownSchema = schema.prefixItems?.[index] ?? schema.items;
  if (ownSchema !== undefined) found.push(ownSchema);
  const referenced = evaluator.referenced(schema);
  if (referenced !== undefined) found.push(...itemSchemas(evaluator, referenced, index, path));
  for (const part of schema.allOf ?? []) found.push(...itemSchemas(evaluator, part, index, path));
  for (const branches of [schema.anyOf, schema.oneOf]) {
    const branchSchemas = (branches ?? []).map((branch) => itemSchemas(evaluator, branch, index, path));
    found.push(...(branchSchemas.find((schemas) => schemas.length) ?? []));
  }
  return found;
}

/** Valores de una lista cerrada que cumplen todos los esquemas, sin repetir. */
function allowedOptions(
  evaluator: JsonSchemaEvaluator,
  options: JvSchemaOption[] | null,
  schemas: JvSchema[]
): JvSchemaOption[] | null {
  return (
    options?.filter(
      (option, index) =>
        options.findIndex((other) => jsonEquals(other.value, option.value)) === index &&
        !evaluator.issuesOf(schemas, option.value).length
    ) ?? null
  );
}

/** 0 o, si no cumple el esquema, el primero de sus límites que lo cumpla. */
function initialNumber(evaluator: JsonSchemaEvaluator, schema: JvSchemaObject, traits: JvSchemaTraits): number {
  const { exclusiveMinimum, exclusiveMaximum } = schema;
  const candidates = [
    traits.minimum,
    traits.maximum,
    traits.multipleOf,
    exclusiveMinimum === undefined ? undefined : exclusiveMinimum + 1,
    exclusiveMaximum === undefined ? undefined : exclusiveMaximum - 1,
  ];
  return [0, ...candidates].find((candidate) => candidate !== undefined && !evaluator.issuesOf([schema], candidate).length) ?? 0;
}

/** Valor inicial de un esquema: su `default`, su primer valor posible o uno vacío con lo obligatorio. */
function initialValue(evaluator: JsonSchemaEvaluator, schema: JvSchema, depth = 0): unknown {
  if (!isJsonObject(schema) || depth > MAX_NEW_ITEM_DEPTH) return null;
  if (schema.default !== undefined) return cloneJson(schema.default);
  const traits = schemaTraits(evaluator, schema);
  const [firstOption] = allowedOptions(evaluator, traits.options, [schema]) ?? [];
  if (firstOption) return cloneJson(firstOption.value);

  const referenced = evaluator.referenced(schema);
  const parts = [referenced, ...(schema.allOf ?? []), schema.anyOf?.[0], schema.oneOf?.[0]];
  const partValues = parts
    .filter((part): part is JvSchema => isJsonObject(part))
    .map((part) => initialValue(evaluator, part, depth + 1));

  const type = traits.types?.find((candidate) => candidate !== 'null') ?? (schema.properties ? 'object' : schema.items ? 'array' : null);
  const inherited = partValues.filter((value) => value !== null);
  if (type === 'object') {
    const created: Record<string, unknown> = Object.assign({}, ...inherited.filter(isJsonObject));
    for (const key of schema.required ?? []) {
      const propertySchema = schema.properties?.[key];
      if (propertySchema !== undefined || !(key in created)) {
        created[key] = initialValue(evaluator, propertySchema ?? true, depth + 1);
      }
    }
    return created;
  }
  if (inherited.length) return inherited[0];
  switch (type) {
    case 'array':
      return Array.from({ length: Math.min(traits.minItems, 100) }, (_item, index) =>
        initialValue(evaluator, { allOf: itemSchemas(evaluator, schema, index) }, depth + 1)
      );
    case 'string':
      return traits.isColor ? '#000000' : '';
    case 'number':
    case 'integer':
      return initialNumber(evaluator, schema, traits);
    default:
      return null;
  }
}

/** Elemento nuevo para el final de un array, o undefined si su esquema no admite más. */
export function newArrayItem(evaluator: JsonSchemaEvaluator, schemas: JvSchema[], items: unknown[]): unknown {
  const traits = schemaTraits(evaluator, { allOf: schemas });
  const candidates = schemas.flatMap((schema) => itemSchemas(evaluator, schema, items.length));
  if (!candidates.length || candidates.includes(false) || items.length >= traits.maxItems) return undefined;
  const itemSchema: JvSchema = candidates.length === 1 ? candidates[0] : { allOf: candidates };
  const item = initialValue(evaluator, itemSchema);
  if (!traits.uniqueItems || !items.some((existing) => jsonEquals(existing, item))) return item;
  // Sin repetidos: el primer valor de la lista que falte. Si no es una lista cerrada, se añade para cambiarlo
  const options = allowedOptions(evaluator, schemaTraits(evaluator, itemSchema).options, [itemSchema]);
  return options ? cloneJson(options.find((option) => !items.some((existing) => jsonEquals(existing, option.value)))?.value) : item;
}

/** Lo que dice el esquema de un valor; si no dice nada, el tipo que tiene ahora. */
function currentValueTraits(value: unknown, traits: JvSchemaTraits): JvSchemaTraits {
  const type = typeof value;
  if (traits.types || traits.options || traits.isColor || !['string', 'number', 'boolean'].includes(type)) return traits;
  return { ...traits, types: [type], options: type === 'boolean' ? [toOption(false), toOption(true)] : null };
}

/** Punteros de un valor y de todo lo que contiene. */
function allPointers(value: unknown, pointer: string): string[] {
  if (value === null || typeof value !== 'object') return [pointer];
  const children = Object.entries(value as Record<string, unknown>);
  return [pointer, ...children.flatMap(([key, child]) => allPointers(child, `${pointer}/${escapeSegment(key)}`))];
}

/** Control que corresponde a un valor, o null si no se puede cambiar desde su línea. */
function controlFor(value: unknown, traits: JvSchemaTraits, options: JvSchemaOption[]): JvSchemaControl | null {
  if (options.length) {
    const isCurrent = options.some((option) => jsonEquals(option.value, value));
    if (options.length === 1 && isCurrent) return null;
    const isBoolean = options.length === 2 && options.every((option) => typeof option.value === 'boolean');
    return isBoolean && isCurrent ? 'boolean' : 'select';
  }
  if (traits.isColor) return 'color';
  const types = traits.types?.filter((type) => type !== 'null') ?? [];
  if (types.length && types.every((type) => type === 'number' || type === 'integer')) return 'number';
  // Una casilla de texto quitaría los saltos de línea
  if (types.length === 1 && types[0] === 'string' && !/[\r\n]/.test(String(value))) return 'text';
  return null;
}

/**
 * Cómo se enseña y se cambia cada valor del JSON, por puntero. Con `includesAll`, también los valores de los
 * que el esquema no dice nada, para poder editarlos.
 */
export function buildSchemaFields(
  evaluator: JsonSchemaEvaluator,
  records: JvSchemaRecord[],
  valueAt: (pointer: string) => unknown,
  includesAll = false
): Map<string, JvSchemaField> {
  const schemasByPointer = new Map<string, JvSchema[]>();
  for (const { pointer, schema, fromBranch } of records) {
    // El `const` que distingue una rama no limita el valor: se puede pasar a otra rama
    if (fromBranch && schemaTraits(evaluator, schema).options?.length === 1) continue;
    schemasByPointer.set(pointer, [...(schemasByPointer.get(pointer) ?? []), schema]);
  }

  if (includesAll) {
    for (const pointer of allPointers(valueAt(JV_ROOT_KEY), JV_ROOT_KEY)) {
      if (!schemasByPointer.has(pointer)) schemasByPointer.set(pointer, []);
    }
  }

  const traitsByPointer = new Map<string, JvSchemaTraits>();
  schemasByPointer.forEach((schemas, pointer) => {
    traitsByPointer.set(pointer, schemaTraits(evaluator, { allOf: schemas }));
  });
  /** Si el esquema protege el valor o algo que lo contiene. */
  const isReadOnly = (pointer: string): boolean => {
    for (let current = pointer; current; current = current.slice(0, Math.max(0, current.lastIndexOf('/')))) {
      if (traitsByPointer.get(current)?.readOnly) return true;
    }
    return false;
  };

  const fields = new Map<string, JvSchemaField>();
  schemasByPointer.forEach((schemas, pointer) => {
    const value = valueAt(pointer);
    const schemaOnlyTraits = traitsByPointer.get(pointer)!;
    const traits = includesAll ? currentValueTraits(value, schemaOnlyTraits) : schemaOnlyTraits;
    const readOnly = isReadOnly(pointer);
    const isContainer = value !== null && typeof value === 'object';
    const options = isContainer ? [] : allowedOptions(evaluator, traits.options, schemas) ?? [];
    const control = isContainer || readOnly ? null : controlFor(value, traits, options);
    const color = traits.isColor && typeof value === 'string' ? parseCssColor(value) : null;
    const isInteger = traits.types?.includes('integer') && !traits.types.includes('number');
    const showsText = typeof value === (control === 'number' ? 'number' : 'string');
    fields.set(pointer, {
      control,
      options,
      selectedIndex: options.findIndex((option) => jsonEquals(option.value, value)),
      color: color && String(value),
      hexColor: color?.hex ?? '#000000',
      text: showsText ? String(value) : '',
      acceptsNull: !!traits.types?.includes('null'),
      minimum: traits.minimum ?? null,
      maximum: traits.maximum ?? null,
      step: traits.multipleOf ?? (isInteger ? 1 : 'any'),
      isIdentifier: traits.isIdentifier,
      schemas,
      canAddItem: Array.isArray(value) && !readOnly && newArrayItem(evaluator, schemas, value) !== undefined,
      canRemove: false,
    });
  });

  // Los elementos que se pueden quitar, según el esquema de su array
  traitsByPointer.forEach((traits, pointer) => {
    const items = valueAt(pointer);
    if (!Array.isArray(items) || items.length <= traits.minItems || isReadOnly(pointer)) return;
    // Los de `prefixItems` no: al quitar uno, los siguientes pasarían al sitio de otro
    for (let index = traits.prefixLength; index < items.length; index++) {
      const field = fields.get(`${pointer}/${index}`);
      if (field) field.canRemove = true;
    }
  });
  return fields;
}
