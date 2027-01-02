import { JvSchemaEvaluation, JvSchemaIssue, JvSchemaRecord } from '../models/schema-evaluation.model';
import { JvSchema, JvSchemaObject } from '../models/schema.model';
import { escapeSegment, jsonEquals } from '../utils/json-viewer.utils';

/** Dirección de un esquema sin `$id`. */
const DEFAULT_BASE = 'https://json-viewer.invalid/schema';

/** Palabras clave cuyo valor es un esquema, una lista de esquemas o un objeto con esquemas. */
const SCHEMA_KEYWORDS = [
  'additionalProperties', 'contains', 'contentSchema', 'else', 'if', 'items', 'not', 'propertyNames', 'then',
  'unevaluatedItems', 'unevaluatedProperties',
];
const SCHEMA_LIST_KEYWORDS = ['allOf', 'anyOf', 'oneOf', 'prefixItems'];
const SCHEMA_MAP_KEYWORDS = ['$defs', 'definitions', 'dependentSchemas', 'patternProperties', 'properties'];

/** Peso de un error de tipo o de `const`: descarta una rama antes que los errores de su contenido. */
const WRONG_BRANCH_WEIGHT = 1000;

/** Si es un objeto JSON (ni null ni array). */
export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/** Tipo de un valor según JSON Schema; los números enteros son "integer". */
function jsonType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

/** Si el número es múltiplo, admitiendo el error de redondeo de los decimales (0.3 es múltiplo de 0.1). */
function isMultipleOf(value: number, divisor: number): boolean {
  const quotient = value / divisor;
  return Math.abs(quotient - Math.round(quotient)) <= Math.abs(quotient) * Number.EPSILON * 4;
}

/**
 * Comprueba valores con un esquema JSON Schema 2020-12 y dice qué esquema se aplica a cada valor.
 * No usa `eval` ni descarga nada: un `$ref` tiene que apuntar dentro del propio esquema. `format` no
 * se comprueba (en 2020-12 es solo informativo).
 */
export class JsonSchemaEvaluator {
  /** Dirección base de cada esquema, para resolver sus `$ref`. */
  private readonly baseBySchema = new WeakMap<object, string>();
  /** Esquemas con dirección propia (el principal y los que llevan `$id`). */
  private readonly resources = new Map<string, JvSchema>();
  /** Esquemas con `$anchor` o `$dynamicAnchor`, por "dirección#nombre". */
  private readonly anchors = new Map<string, JvSchema>();
  private readonly dynamicAnchors = new Map<string, JvSchema>();
  private readonly patterns = new Map<string, RegExp | null>();
  /** Punteros que se están comprobando con cada esquema: corta los `$ref` que se llaman a sí mismos. */
  private readonly active = new Map<object, Set<string>>();
  private readonly unresolvedRefs = new Set<string>();

  constructor(private readonly rootSchema: JvSchema) {
    this.resources.set(DEFAULT_BASE, rootSchema);
    this.indexSchema(rootSchema, DEFAULT_BASE);
  }

  /** Comprueba el JSON completo. */
  evaluateRoot(value: unknown): JvSchemaEvaluation {
    const evaluation = this.evaluate(this.rootSchema, value, '#', []);
    evaluation.records.unshift({ pointer: '#', schema: this.rootSchema, fromBranch: false });
    return evaluation;
  }

  /** Errores de un valor suelto con unos esquemas (los de su línea). */
  issuesOf(schemas: JvSchema[], value: unknown): JvSchemaIssue[] {
    return schemas.flatMap((schema) => this.evaluate(schema, value, '#', [DEFAULT_BASE]).issues);
  }

  /** Esquema al que apunta `$ref`, o undefined si no tiene o no se encuentra. */
  referenced(schema: JvSchemaObject): JvSchema | undefined {
    const reference = schema.$ref ?? schema.$dynamicRef;
    return typeof reference === 'string' ? this.resolve(schema, reference, DEFAULT_BASE) : undefined;
  }

  /** Apunta la dirección y las anclas de un esquema y de los que contiene. */
  private indexSchema(schema: unknown, parentBase: string): void {
    if (!isJsonObject(schema) || this.baseBySchema.has(schema)) return;
    let base = parentBase;
    if (typeof schema['$id'] === 'string') {
      base = this.absoluteUri(schema['$id'], parentBase)?.split('#')[0] ?? parentBase;
      this.resources.set(base, schema);
    }
    this.baseBySchema.set(schema, base);
    if (typeof schema['$anchor'] === 'string') this.anchors.set(`${base}#${schema['$anchor']}`, schema);
    if (typeof schema['$dynamicAnchor'] === 'string') {
      this.anchors.set(`${base}#${schema['$dynamicAnchor']}`, schema);
      this.dynamicAnchors.set(`${base}#${schema['$dynamicAnchor']}`, schema);
    }
    for (const keyword of SCHEMA_KEYWORDS) this.indexSchema(schema[keyword], base);
    for (const keyword of SCHEMA_LIST_KEYWORDS) {
      const schemas = schema[keyword];
      if (Array.isArray(schemas)) schemas.forEach((item) => this.indexSchema(item, base));
    }
    for (const keyword of SCHEMA_MAP_KEYWORDS) {
      const schemas = schema[keyword];
      if (isJsonObject(schemas)) Object.values(schemas).forEach((item) => this.indexSchema(item, base));
    }
  }

  private absoluteUri(reference: string, base: string): string | null {
    try {
      return new URL(reference, base).href;
    } catch {
      return null;
    }
  }

  /** Busca el destino de una referencia. Si no está en el esquema, avisa una vez en la consola. */
  private resolve(schema: object, reference: string, currentBase: string): JvSchema | undefined {
    const base = this.baseBySchema.get(schema) ?? currentBase;
    const target = this.findReference(reference, base);
    if (target === undefined && !this.unresolvedRefs.has(reference)) {
      this.unresolvedRefs.add(reference);
      console.warn(`[json-viewer] No se encuentra "${reference}" en el esquema: esa referencia no se comprueba.`);
    }
    return target;
  }

  private findReference(reference: string, base: string): JvSchema | undefined {
    const [documentUri, encodedFragment = ''] = (this.absoluteUri(reference, base) ?? '').split('#');
    const resource = this.resources.get(documentUri);
    let fragment: string;
    try {
      fragment = decodeURIComponent(encodedFragment);
    } catch {
      return undefined;
    }
    if (resource === undefined || !fragment) return resource;
    if (!fragment.startsWith('/')) return this.anchors.get(`${documentUri}#${fragment}`);

    // Puntero dentro del esquema: se baja paso a paso recordando la última dirección base
    let target: unknown = resource;
    let targetBase = documentUri;
    for (const segment of fragment.slice(1).split('/')) {
      const key = segment.replace(/~1/g, '/').replace(/~0/g, '~');
      if (target === null || typeof target !== 'object' || !hasOwn(target, key)) return undefined;
      target = (target as Record<string, unknown>)[key];
      if (isJsonObject(target)) targetBase = this.baseBySchema.get(target) ?? targetBase;
    }
    if (typeof target === 'boolean') return target;
    if (!isJsonObject(target)) return undefined;
    this.indexSchema(target, targetBase);
    return target;
  }

  /** Destino de `$dynamicRef`: el ancla dinámica más externa de los esquemas por los que se ha pasado. */
  private resolveDynamic(schema: object, reference: string, scope: string[]): JvSchema | undefined {
    const target = this.resolve(schema, reference, scope[scope.length - 1]);
    const name = reference.split('#')[1];
    if (!isJsonObject(target) || !name || target['$dynamicAnchor'] !== name) return target;
    const outermost = scope.find((base) => this.dynamicAnchors.has(`${base}#${name}`));
    return outermost === undefined ? target : this.dynamicAnchors.get(`${outermost}#${name}`);
  }

  private evaluate(schema: JvSchema, value: unknown, pointer: string, outerScope: string[]): JvSchemaEvaluation {
    const result: JvSchemaEvaluation = { issues: [], records: [], evaluatedKeys: new Set() };
    if (schema === false) this.addIssue(result, pointer, 'schemaFalse');
    if (!isJsonObject(schema)) return result;

    const activePointers = this.active.get(schema) ?? new Set<string>();
    // El mismo esquema con el mismo valor, dentro de sí mismo: no añade nada nuevo
    const activeKey = `${outerScope.join(' ')} ${pointer}`;
    if (activePointers.has(activeKey)) return result;
    activePointers.add(activeKey);
    this.active.set(schema, activePointers);

    const base = this.baseBySchema.get(schema);
    // Basta con la primera vez que se pasa por cada dirección: `$dynamicRef` busca la más externa
    const scope = base === undefined || outerScope.includes(base) ? outerScope : [...outerScope, base];
    this.checkValue(result, schema, value, pointer);
    this.checkCombinations(result, schema, value, pointer, scope);
    if (typeof value === 'number') this.checkNumber(result, schema, value, pointer);
    else if (typeof value === 'string') this.checkString(result, schema, value, pointer);
    else if (Array.isArray(value)) this.checkArray(result, schema, value, pointer, scope);
    else if (isJsonObject(value)) this.checkObject(result, schema, value, pointer, scope);

    activePointers.delete(activeKey);
    return result;
  }

  private addIssue(
    result: JvSchemaEvaluation,
    pointer: string,
    text: JvSchemaIssue['text'],
    params: JvSchemaIssue['params'] = {}
  ): void {
    result.issues.push({ pointer, text, params });
  }

  /** `type`, `enum` y `const`. */
  private checkValue(result: JvSchemaEvaluation, schema: JvSchemaObject, value: unknown, pointer: string): void {
    if (schema.type !== undefined) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      const valueType = jsonType(value);
      if (!types.includes(valueType) && !(valueType === 'integer' && types.includes('number'))) {
        this.addIssue(result, pointer, 'schemaType', { types: types.join(', ') });
      }
    }
    if (Array.isArray(schema.enum) && !schema.enum.some((option) => jsonEquals(option, value))) {
      const values = schema.enum.map((option) => JSON.stringify(option)).join(', ');
      this.addIssue(result, pointer, 'schemaEnum', { values });
    }
    if (hasOwn(schema, 'const') && !jsonEquals(schema.const, value)) {
      this.addIssue(result, pointer, 'schemaConst', { value: JSON.stringify(schema.const) });
    }
  }

  /** Palabras clave que aplican otros esquemas al mismo valor. */
  private checkCombinations(
    result: JvSchemaEvaluation,
    schema: JvSchemaObject,
    value: unknown,
    pointer: string,
    scope: string[]
  ): void {
    if (typeof schema.$ref === 'string') {
      const target = this.resolve(schema, schema.$ref, scope[scope.length - 1]);
      if (target !== undefined) this.merge(result, this.evaluate(target, value, pointer, scope));
    }
    if (typeof schema.$dynamicRef === 'string') {
      const target = this.resolveDynamic(schema, schema.$dynamicRef, scope);
      if (target !== undefined) this.merge(result, this.evaluate(target, value, pointer, scope));
    }
    for (const part of schema.allOf ?? []) this.merge(result, this.evaluate(part, value, pointer, scope));
    if (schema.anyOf) this.checkBranches(result, schema.anyOf, false, value, pointer, scope);
    if (schema.oneOf) this.checkBranches(result, schema.oneOf, true, value, pointer, scope);
    if (schema.not !== undefined && !this.evaluate(schema.not, value, pointer, scope).issues.length) {
      this.addIssue(result, pointer, 'schemaNot');
    }
    if (schema.if !== undefined) {
      const condition = this.evaluate(schema.if, value, pointer, scope);
      const matches = !condition.issues.length;
      // De la condición solo cuenta lo que ha comprobado: sus esquemas no limitan el valor
      if (matches) condition.evaluatedKeys.forEach((key) => result.evaluatedKeys.add(key));
      const consequence = matches ? schema.then : schema.else;
      if (consequence !== undefined) this.applyInPlace(result, consequence, value, pointer, scope);
    }
    if (schema.dependentSchemas && isJsonObject(value)) {
      for (const [key, dependent] of Object.entries(schema.dependentSchemas)) {
        if (hasOwn(value, key)) this.applyInPlace(result, dependent, value, pointer, scope);
      }
    }
  }

  /** `anyOf` y `oneOf`: se queda con las ramas que cumple el valor o, si no cumple ninguna, con la más cercana. */
  private checkBranches(
    result: JvSchemaEvaluation,
    branches: JvSchema[],
    onlyOne: boolean,
    value: unknown,
    pointer: string,
    scope: string[]
  ): void {
    const evaluations = branches.map((branch) => this.evaluate(branch, value, pointer, scope));
    const matching = evaluations.filter((evaluation) => !evaluation.issues.length);
    if (matching.length) {
      matching.forEach((evaluation) => this.merge(result, evaluation, true));
      if (onlyOne && matching.length > 1) this.addIssue(result, pointer, 'schemaOneOf');
    } else {
      const distances = evaluations.map((evaluation) => this.branchDistance(evaluation, pointer));
      const nearestDistance = Math.min(...distances);
      const nearest = evaluations[distances.indexOf(nearestDistance)];
      // Si está claro de qué rama se trata, se dan sus errores; si no, solo que no cumple ninguna
      if (nearest && (value !== null && typeof value === 'object') && nearestDistance < WRONG_BRANCH_WEIGHT) {
        this.merge(result, nearest, true);
      } else {
        this.addIssue(result, pointer, 'schemaAnyOf');
        if (nearest) this.merge(result, { ...nearest, issues: [] }, true);
      }
    }
    if (isJsonObject(value)) this.recordDiscriminators(result, branches, value, pointer);
  }

  /** Cuánto le falta a un valor para cumplir una rama. */
  private branchDistance(evaluation: JvSchemaEvaluation, pointer: string): number {
    return evaluation.issues.reduce((distance, issue) => {
      const isWrongBranch = issue.text === 'schemaConst' || (issue.text === 'schemaType' && issue.pointer === pointer);
      return distance + (isWrongBranch ? WRONG_BRANCH_WEIGHT : 1);
    }, 0);
  }

  /**
   * Propiedades que distinguen las ramas (cada una le pone un `const` distinto): se apuntan con los
   * valores de todas, para poder pasar de una rama a otra.
   */
  private recordDiscriminators(
    result: JvSchemaEvaluation,
    branches: JvSchema[],
    value: Record<string, unknown>,
    pointer: string
  ): void {
    const branchProperties = branches.map((branch) => this.propertiesOf(branch));
    for (const key of Object.keys(value)) {
      const schemas = branchProperties.map((properties) => (hasOwn(properties, key) ? properties[key] : undefined));
      if (schemas.every((schema): schema is JvSchemaObject => isJsonObject(schema) && hasOwn(schema, 'const'))) {
        result.records.push({
          pointer: `${pointer}/${escapeSegment(key)}`,
          schema: { anyOf: schemas },
          fromBranch: false,
        });
      }
    }
  }

  /** `properties` de un esquema, siguiendo su `$ref`. */
  private propertiesOf(schema: JvSchema): Record<string, JvSchema> {
    const visited = new Set<JvSchema>();
    let current: JvSchema | undefined = schema;
    while (isJsonObject(current) && !visited.has(current)) {
      visited.add(current);
      if (isJsonObject(current.properties)) return current.properties as Record<string, JvSchema>;
      current = this.referenced(current);
    }
    return {};
  }

  private checkNumber(result: JvSchemaEvaluation, schema: JvSchemaObject, value: number, pointer: string): void {
    const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf } = schema;
    if (minimum !== undefined && value < minimum) {
      this.addIssue(result, pointer, 'schemaMinimum', { limit: minimum });
    }
    if (maximum !== undefined && value > maximum) {
      this.addIssue(result, pointer, 'schemaMaximum', { limit: maximum });
    }
    if (exclusiveMinimum !== undefined && value <= exclusiveMinimum) {
      this.addIssue(result, pointer, 'schemaExclusiveMinimum', { limit: exclusiveMinimum });
    }
    if (exclusiveMaximum !== undefined && value >= exclusiveMaximum) {
      this.addIssue(result, pointer, 'schemaExclusiveMaximum', { limit: exclusiveMaximum });
    }
    if (multipleOf !== undefined && !isMultipleOf(value, multipleOf)) {
      this.addIssue(result, pointer, 'schemaMultipleOf', { limit: multipleOf });
    }
  }

  private checkString(result: JvSchemaEvaluation, schema: JvSchemaObject, value: string, pointer: string): void {
    // Se cuentan caracteres completos: un emoji es uno, no dos
    const { length } = Array.from(value);
    if (schema.minLength !== undefined && length < schema.minLength) {
      this.addIssue(result, pointer, 'schemaMinLength', { limit: schema.minLength });
    }
    if (schema.maxLength !== undefined && length > schema.maxLength) {
      this.addIssue(result, pointer, 'schemaMaxLength', { limit: schema.maxLength });
    }
    if (schema.pattern !== undefined && this.patternOf(schema.pattern)?.test(value) === false) {
      this.addIssue(result, pointer, 'schemaPattern', { pattern: schema.pattern });
    }
  }

  /** Expresión regular de un patrón, o null si no es válida. */
  private patternOf(pattern: string): RegExp | null {
    let expression = this.patterns.get(pattern);
    if (expression === undefined) {
      // Con "u" si se puede; sin ella se admiten escapes de más, como "\\-", que son habituales
      expression = this.compilePattern(pattern, 'u') ?? this.compilePattern(pattern, '');
      if (!expression) {
        console.warn(`[json-viewer] El patrón "${pattern}" del esquema no es válido: no se comprueba.`);
      }
      this.patterns.set(pattern, expression);
    }
    return expression;
  }

  private compilePattern(pattern: string, flags: string): RegExp | null {
    try {
      return new RegExp(pattern, flags);
    } catch {
      return null;
    }
  }

  private checkArray(
    result: JvSchemaEvaluation,
    schema: JvSchemaObject,
    items: unknown[],
    pointer: string,
    scope: string[]
  ): void {
    if (schema.minItems !== undefined && items.length < schema.minItems) {
      this.addIssue(result, pointer, 'schemaMinItems', { limit: schema.minItems });
    }
    if (schema.maxItems !== undefined && items.length > schema.maxItems) {
      this.addIssue(result, pointer, 'schemaMaxItems', { limit: schema.maxItems });
    }
    if (schema.uniqueItems) {
      const isRepeated = items.some((item, index) =>
        items.slice(0, index).some((previousItem) => jsonEquals(previousItem, item))
      );
      if (isRepeated) this.addIssue(result, pointer, 'schemaUniqueItems');
    }
    items.forEach((item, index) => {
      const itemSchema = schema.prefixItems?.[index] ?? schema.items;
      if (itemSchema !== undefined) this.applyToChild(result, itemSchema, item, pointer, index, scope);
    });
    if (schema.contains !== undefined) {
      let count = 0;
      for (const [index, item] of items.entries()) {
        if (this.evaluate(schema.contains, item, `${pointer}/${index}`, scope).issues.length) continue;
        count++;
        result.evaluatedKeys.add(String(index));
      }
      if (count < (schema.minContains ?? 1) || count > (schema.maxContains ?? Infinity)) {
        this.addIssue(result, pointer, 'schemaContains');
      }
    }
    if (schema.unevaluatedItems !== undefined) {
      for (const [index, item] of items.entries()) {
        if (result.evaluatedKeys.has(String(index))) continue;
        this.applyToChild(result, schema.unevaluatedItems, item, pointer, index, scope);
      }
    }
  }

  private checkObject(
    result: JvSchemaEvaluation,
    schema: JvSchemaObject,
    value: Record<string, unknown>,
    pointer: string,
    scope: string[]
  ): void {
    const keys = Object.keys(value);
    const required = new Set(schema.required ?? []);
    for (const [key, dependentKeys] of Object.entries(schema.dependentRequired ?? {})) {
      if (hasOwn(value, key)) dependentKeys.forEach((dependentKey) => required.add(dependentKey));
    }
    for (const key of required) {
      if (!hasOwn(value, key)) this.addIssue(result, pointer, 'schemaRequired', { key });
    }
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
      this.addIssue(result, pointer, 'schemaMinProperties', { limit: schema.minProperties });
    }
    if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) {
      this.addIssue(result, pointer, 'schemaMaxProperties', { limit: schema.maxProperties });
    }

    const { properties = {}, patternProperties = {}, additionalProperties, propertyNames } = schema;
    for (const key of keys) {
      const childSchemas = Object.entries(patternProperties)
        .filter(([pattern]) => this.patternOf(pattern)?.test(key))
        .map(([, childSchema]) => childSchema);
      if (hasOwn(properties, key)) childSchemas.unshift(properties[key]);
      if (!childSchemas.length && additionalProperties !== undefined) childSchemas.push(additionalProperties);
      for (const childSchema of childSchemas) {
        this.applyToChild(result, childSchema, value[key], pointer, key, scope);
      }
      if (propertyNames !== undefined && this.evaluate(propertyNames, key, pointer, scope).issues.length) {
        this.addIssue(result, `${pointer}/${escapeSegment(key)}`, 'schemaPropertyName', { key });
      }
    }
    if (schema.unevaluatedProperties !== undefined) {
      for (const key of keys) {
        if (result.evaluatedKeys.has(key)) continue;
        this.applyToChild(result, schema.unevaluatedProperties, value[key], pointer, key, scope);
      }
    }
  }

  /** Comprueba una propiedad o un elemento, y apunta el esquema que se le aplica. */
  private applyToChild(
    result: JvSchemaEvaluation,
    schema: JvSchema,
    child: unknown,
    parentPointer: string,
    key: string | number,
    scope: string[]
  ): void {
    const pointer = `${parentPointer}/${escapeSegment(key)}`;
    result.evaluatedKeys.add(String(key));
    if (schema === false && typeof key === 'string') {
      this.addIssue(result, pointer, 'schemaAdditional', { key });
      return;
    }
    result.records.push({ pointer, schema, fromBranch: false });
    const evaluation = this.evaluate(schema, child, pointer, scope);
    this.append(result.issues, evaluation.issues);
    this.append(result.records, evaluation.records);
  }

  /** Aplica al mismo valor un esquema que depende de él (`then`, `else`, `dependentSchemas`). */
  private applyInPlace(
    result: JvSchemaEvaluation,
    schema: JvSchema,
    value: unknown,
    pointer: string,
    scope: string[]
  ): void {
    result.records.push({ pointer, schema, fromBranch: false });
    this.merge(result, this.evaluate(schema, value, pointer, scope));
  }

  /** Suma a un resultado el de otro esquema aplicado al mismo valor. */
  private merge(result: JvSchemaEvaluation, addition: JvSchemaEvaluation, fromBranch = false): void {
    this.append(result.issues, addition.issues);
    const records: JvSchemaRecord[] = fromBranch
      ? addition.records.map((record) => ({ ...record, fromBranch }))
      : addition.records;
    this.append(result.records, records);
    addition.evaluatedKeys.forEach((key) => result.evaluatedKeys.add(key));
  }

  /** Añade elementos uno a uno: push(...lista) falla con listas muy largas. */
  private append<Item>(target: Item[], additions: Item[]): void {
    for (const addition of additions) target.push(addition);
  }
}
