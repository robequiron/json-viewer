import { JvSortDirection } from '../models/property-move.model';
import { JV_TEXTS_ES, jvFormat } from '../i18n/json-viewer.i18n';
import { DuplicateKey, DuplicateKeyLevel, JvTextError, JvTextLevel, JvTextLocation } from '../models/json-check.model';
import { JvNode } from '../models/node.model';
import { JvHighlightSegment, JvTextPart } from '../models/search.model';
import { JvTexts } from '../models/texts.model';

/**
 * Utilidades del visor JSON: funciones puras (no dependen de Angular ni del
 * componente) que convierten un valor JSON en el árbol de bloques que pinta
 * JsonViewerComponent.
 */

/** Clave de la raíz. Las rutas siguen JSON Pointer: "#", "#/config", "#/config/columns/0". */
export const JV_ROOT_KEY = '#';

/** Escapa un segmento de ruta según JSON Pointer (RFC 6901): "~" → "~0", "/" → "~1". */
export function escapeSegment(segment: string | number): string {
  return String(segment).replace(/~/g, '~0').replace(/\//g, '~1');
}

/**
 * Texto a mostrar y clase de color para un valor simple.
 * Ej.: "hola" → { display: '"hola"', cssClass: 'jv__string' }
 */
export function primitiveDisplay(value: unknown): { display: string; cssClass: string } {
  if (value === null || value === undefined) return { display: 'null', cssClass: 'jv__null' };
  switch (typeof value) {
    case 'string':
      return { display: JSON.stringify(value), cssClass: 'jv__string' };
    case 'number':
      return { display: String(value), cssClass: 'jv__number' };
    case 'boolean':
      return { display: String(value), cssClass: 'jv__boolean' };
    default:
      return { display: JSON.stringify(value), cssClass: '' };
  }
}

/**
 * Construye el árbol del visor. `lines` es el contador de líneas compartido por
 * toda la construcción: cada nodo toma una línea al abrirse y, si tiene hijos,
 * otra al cerrarse, igual que en JSON.stringify(valor, null, 2).
 */
export function buildNode(
  value: unknown,
  pointer: string,
  name: string | null,
  index: number | null,
  depth: number,
  last: boolean,
  lines: { next: number }
): JvNode {
  const isArray = Array.isArray(value);
  const isObject = !isArray && value !== null && typeof value === 'object';
  const node: JvNode = {
    pointer,
    name,
    index,
    kind: isArray ? 'array' : isObject ? 'object' : 'primitive',
    depth,
    count: 0,
    display: '',
    cssClass: '',
    children: [],
    last,
    line: lines.next++,
    closeLine: 0
  };
  if (isArray) {
    const items = value as unknown[];
    node.count = items.length;
    node.children = items.map((item, i) =>
      buildNode(item, `${pointer}/${i}`, null, i, depth + 1, i === items.length - 1, lines)
    );
  } else if (isObject) {
    const entries = Object.entries(value as Record<string, unknown>);
    node.count = entries.length;
    node.children = entries.map(([key, item], i) =>
      buildNode(item, `${pointer}/${escapeSegment(key)}`, key, null, depth + 1, i === entries.length - 1, lines)
    );
  } else {
    Object.assign(node, primitiveDisplay(value));
  }
  // Los bloques con hijos ocupan una línea más para el cierre
  node.closeLine = node.kind !== 'primitive' && node.count > 0 ? lines.next++ : node.line;
  return node;
}

/**
 * Comprueba si un texto es JSON válido. Devuelve null si lo es o, si no,
 * un mensaje de una sola línea con la línea y la columna del error cuando
 * el navegador las da. Ej.: "JSON no válido (línea 4, columna 7): Unexpected token }"
 */
export function jsonSyntaxError(text: string, t: JvTexts = JV_TEXTS_ES): string | null {
  return jsonSyntaxIssue(text, t)?.message ?? null;
}

/** Como jsonSyntaxError, pero devuelve también la línea del error. */
export function jsonSyntaxIssue(text: string, texts: JvTexts = JV_TEXTS_ES): JvTextError | null {
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    // Los navegadores dan la ubicación de dos formas, "(line 2 column 10)" o "at position 11",
    // o no la dan (Chrome, en muchos errores): entonces se busca en el texto
    const lineCol = /line (\d+) column (\d+)/.exec(raw);
    const position = /position (\d+)/.exec(raw);
    let line: number | null = null;
    let column: number | null = null;
    if (lineCol) {
      line = Number(lineCol[1]);
      column = Number(lineCol[2]);
    } else {
      const offset = position ? Number(position[1]) : findSyntaxErrorOffset(text);
      if (offset !== null) {
        const before = text.slice(0, offset);
        line = before.split('\n').length;
        column = before.length - before.lastIndexOf('\n');
      }
    }
    const where = line !== null && column !== null ? jvFormat(texts.location, { line, column }) : '';
    // Mensaje limpio: sin la ubicación repetida y en una sola línea
    const message = raw
      .replace(/\s*in JSON at position \d+.*$/s, '')
      .replace(/\s*\(line \d+ column \d+\)/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const detail = message.length > 80 ? message.slice(0, 77) + '…' : message;
    return { message: jvFormat(texts.invalidJson, { location: where, detail }).replace(/\s+:/, ':'), line };
  }
}

/** Un elemento de JSON: texto (1), número, true, false o null (2) o signo (3). */
const JSON_STRICT_TOKEN =
  /("[^"\\\u0000-\u001f]*(?:\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})[^"\\\u0000-\u001f]*)*")|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)|([{}[\],:])/y;

/**
 * Posición del primer error de sintaxis de un texto JSON, o null si no hay ninguno. Si el texto
 * está sin terminar, es su final. Recorre los elementos comprobando que cada uno puede ir ahí.
 */
export function findSyntaxErrorOffset(text: string): number | null {
  /** Cierre que espera cada bloque abierto. */
  const closings: string[] = [];
  let expected: 'value' | 'firstItem' | 'firstKey' | 'key' | 'colon' | 'separator' = 'value';
  let offset = 0;
  while (true) {
    while (offset < text.length && ' \t\n\r'.includes(text[offset])) offset++;
    if (offset === text.length) return expected === 'separator' && !closings.length ? null : offset;

    JSON_STRICT_TOKEN.lastIndex = offset;
    const token = JSON_STRICT_TOKEN.exec(text);
    if (!token) return offset;
    const [content, stringToken, literalToken] = token;
    const closing = closings[closings.length - 1];
    const canClose = expected === 'separator' || expected === 'firstItem' || expected === 'firstKey';

    if (canClose && content === closing) {
      closings.pop();
      expected = 'separator';
    } else if (expected === 'separator') {
      if (content !== ',' || !closing) return offset;
      expected = closing === '}' ? 'key' : 'value';
    } else if (expected === 'colon') {
      if (content !== ':') return offset;
      expected = 'value';
    } else if (expected === 'key' || expected === 'firstKey') {
      if (!stringToken) return offset;
      expected = 'colon';
    } else if (content === '{') {
      closings.push('}');
      expected = 'firstKey';
    } else if (content === '[') {
      closings.push(']');
      expected = 'firstItem';
    } else if (stringToken || literalToken) {
      expected = 'separator';
    } else {
      return offset;
    }
    offset += content.length;
  }
}

/**
 * Busca claves repetidas en un mismo objeto. JSON.parse las acepta sin avisar
 * y se queda con la última, así que la primera se perdería sin que nadie lo note.
 * Recorre el texto carácter a carácter llevando, por cada objeto abierto,
 * el conjunto de claves que ya han aparecido. Supone que el texto es JSON válido.
 */
export function findDuplicateKeys(text: string): DuplicateKey[] {
  const stack: DuplicateKeyLevel[] = [];
  const found: DuplicateKey[] = [];
  let line = 1;
  let lineStart = 0;

  const currentPath = (): string =>
    stack
      .map(level => level.label)
      .filter(Boolean)
      .join('.')
      .replace(/\.\[\]/g, '[]');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') {
      line++;
      lineStart = i + 1;
    } else if (ch === '{' || ch === '[') {
      const parent = stack[stack.length - 1];
      const label = !parent ? '' : parent.isObject ? parent.lastKey : '[]';
      stack.push({ isObject: ch === '{', keys: new Set(), label, lastKey: '' });
    } else if (ch === '}' || ch === ']') {
      stack.pop();
    } else if (ch === '"') {
      // Lee la cadena completa respetando los escapes (\" no la cierra)
      const start = i;
      let value = '';
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === '\\') {
          value += text[i] + text[i + 1];
          i++;
        } else {
          value += text[i];
        }
      }
      // Es una clave si lo siguiente (sin espacios) son ":" y estamos en un objeto
      let next = i + 1;
      while (next < text.length && /\s/.test(text[next])) next++;
      const level = stack[stack.length - 1];
      if (text[next] === ':' && level?.isObject) {
        const key = JSON.parse(`"${value}"`) as string;
        if (level.keys.has(key)) {
          found.push({ key, path: currentPath(), line, column: start - lineStart + 1 });
        }
        level.keys.add(key);
        level.lastKey = key;
      }
    }
  }
  return found;
}

/** Mensaje para las claves repetidas, o null si no hay ninguna. */
export function duplicateKeysError(text: string, t: JvTexts = JV_TEXTS_ES): string | null {
  return duplicateKeysIssue(text, t)?.message ?? null;
}

/** Como duplicateKeysError, pero devuelve también la línea de la primera clave repetida. */
export function duplicateKeysIssue(text: string, t: JvTexts = JV_TEXTS_ES): JvTextError | null {
  const duplicates = findDuplicateKeys(text);
  // Sin claves repetidas no hay error
  if (!duplicates.length) return null;
  const [first] = duplicates;
  return {
    message: jvFormat(t.duplicateKey, {
      key: first.key,
      path: first.path ? jvFormat(t.inPath, { path: first.path }) : '',
      location: jvFormat(t.location, { line: first.line, column: first.column }),
      more: duplicates.length > 1 ? jvFormat(t.andMore, { count: duplicates.length - 1 }) : ''
    }),
    line: first.line
  };
}

/** Segmentos de un puntero "#/config/columns/0" → ["config", "columns", "0"]. */
export function pointerSegments(pointer: string): string[] {
  return pointer
    .slice(JV_ROOT_KEY.length)
    .split('/')
    // Lo que hay antes de la primera "/" no es un segmento; los demás vacíos son claves ""
    .filter((segment, position) => position > 0 || segment !== '')
    .map(segment => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/** Puntero del bloque que contiene a otro, o null si es la raíz. */
export function parentPointer(pointer: string): string | null {
  const end = pointer.lastIndexOf('/');
  return end < 0 ? null : pointer.slice(0, end);
}

/** Valor del JSON en un puntero ("#" es la raíz). */
export function valueAtPointer(value: unknown, pointer: string): unknown {
  let current = value;
  for (const segment of pointerSegments(pointer)) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/**
 * Ruta legible de un puntero, como se escribiría en JavaScript:
 * "#/config/columns/0/fhir-path" → config.columns[0]["fhir-path"]. La raíz es "$".
 */
export function readablePath(value: unknown, pointer: string): string {
  let out = '';
  let current = value;
  for (const segment of pointerSegments(pointer)) {
    if (Array.isArray(current)) {
      out += `[${segment}]`;
    } else if (/^[A-Za-z_$][\w$]*$/.test(segment)) {
      out += out ? `.${segment}` : segment;
    } else {
      out += `[${JSON.stringify(segment)}]`;
    }
    current = current && typeof current === 'object' ? (current as Record<string, unknown>)[segment] : undefined;
  }
  return out || '$';
}

/** Parte el texto en trozos que coinciden (sin distinguir mayúsculas) y que no. */
export function splitMatches(text: string, query: string): JvTextPart[] {
  const parts: JvTextPart[] = [];
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  let from = 0;
  for (let at = lower.indexOf(q); q && at >= 0; at = lower.indexOf(q, at + q.length)) {
    if (at > from) parts.push({ text: text.slice(from, at), match: false });
    parts.push({ text: text.slice(at, at + q.length), match: true });
    from = at + q.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false });
  return parts;
}

/** Partes del texto JSON y su clase de color: clave, texto, número, booleano, null o puntuación. */
const JSON_TOKEN = /("(?:\\.|[^"\\\n])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b|([{}[\],:])/g;

/**
 * Trozos coloreados de un texto JSON para pintarlos detrás del área de texto en modo edición,
 * con las coincidencias de la búsqueda marcadas. La coincidencia número `currentMatch`
 * (desde 0) va marcada como actual.
 * Funciona también con JSON a medio escribir: lo que no reconoce queda sin color.
 */
export function highlightJson(text: string, query: string, currentMatch: number): { segments: JvHighlightSegment[]; matchCount: number } {
  // Rangos de las coincidencias en el texto completo
  const ranges: [number, number][] = [];
  const needle = query.trim().toLowerCase();
  if (needle) {
    const haystack = text.toLowerCase();
    for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length)) {
      ranges.push([at, at + needle.length]);
    }
  }

  // Trozos del texto con su clase de color
  const pieces: { start: number; end: number; cssClass: string }[] = [];
  let position = 0;
  for (const token of text.matchAll(JSON_TOKEN)) {
    const start = token.index ?? 0;
    if (start > position) pieces.push({ start: position, end: start, cssClass: '' });
    if (token[1] !== undefined) {
      const stringEnd = start + token[1].length;
      pieces.push({ start, end: stringEnd, cssClass: token[2] !== undefined ? 'jv__key' : 'jv__string' });
      if (token[2] !== undefined) pieces.push({ start: stringEnd, end: start + token[0].length, cssClass: 'jv__punct' });
    } else {
      const cssClass = token[3] !== undefined ? 'jv__number' : token[4] !== undefined ? 'jv__boolean'
        : token[5] !== undefined ? 'jv__null' : 'jv__punct';
      pieces.push({ start, end: start + token[0].length, cssClass });
    }
    position = start + token[0].length;
  }
  if (position < text.length) pieces.push({ start: position, end: text.length, cssClass: '' });

  // Cada trozo, partido por los límites de las coincidencias
  const segments: JvHighlightSegment[] = [];
  let rangeIndex = 0;
  for (const piece of pieces) {
    let cursor = piece.start;
    while (cursor < piece.end) {
      while (rangeIndex < ranges.length && ranges[rangeIndex][1] <= cursor) rangeIndex++;
      const range = ranges[rangeIndex];
      let segmentEnd = piece.end;
      let isMatch = false;
      if (range && range[0] <= cursor) {
        isMatch = true;
        segmentEnd = Math.min(piece.end, range[1]);
      } else if (range && range[0] < piece.end) {
        segmentEnd = range[0];
      }
      segments.push({
        text: text.slice(cursor, segmentEnd),
        cssClass: piece.cssClass,
        match: isMatch,
        current: isMatch && rangeIndex === currentMatch,
      });
      cursor = segmentEnd;
    }
  }
  // Un salto final necesita un carácter detrás para ocupar su línea, igual que en el textarea
  segments.push({ text: '\n ', cssClass: '', match: false, current: false });
  return { segments, matchCount: ranges.length };
}

// ---- Cambios desde la línea y esquema ----

/** Si dos valores JSON son iguales, sin contar el orden de las propiedades. */
export function jsonEquals(first: unknown, second: unknown): boolean {
  if (first === second) return true;
  if (first === null || second === null || typeof first !== 'object' || typeof second !== 'object') return false;
  if (Array.isArray(first) !== Array.isArray(second)) return false;
  const firstObject = first as Record<string, unknown>;
  const secondObject = second as Record<string, unknown>;
  const keys = Object.keys(firstObject);
  return (
    keys.length === Object.keys(secondObject).length &&
    keys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(secondObject, key) && jsonEquals(firstObject[key], secondObject[key])
    )
  );
}

/** Si dos valores JSON son iguales también en el orden de las propiedades. */
export function jsonEqualsInOrder(first: unknown, second: unknown): boolean {
  return first === second || JSON.stringify(first) === JSON.stringify(second);
}

/**
 * Si es un número entero, como "0" o "12". JavaScript pone siempre esas claves las primeras de su objeto y de
 * menor a mayor, así que no se pueden cambiar de sitio.
 */
export function isIntegerKey(key: string): boolean {
  return /^(0|[1-9]\d*)$/.test(key) && Number(key) < 2 ** 32 - 1;
}

/** Copia de un objeto con una propiedad en otra posición (desde 0). */
export function moveProperty(object: Record<string, unknown>, key: string, position: number): Record<string, unknown> {
  const entries = Object.entries(object);
  const moved = entries.filter(([name]) => name === key);
  const others = entries.filter(([name]) => name !== key);
  return Object.fromEntries([...others.slice(0, position), ...moved, ...others.slice(position)]);
}

/** Copia de un objeto con sus propiedades por orden alfabético, sin distinguir mayúsculas ni acentos. */
export function sortProperties(object: Record<string, unknown>, direction: JvSortDirection): Record<string, unknown> {
  const sign = direction === 'asc' ? 1 : -1;
  const compare = ([first]: [string, unknown], [second]: [string, unknown]): number =>
    sign * first.localeCompare(second, undefined, { sensitivity: 'base', numeric: true });
  return Object.fromEntries(Object.entries(object).sort(compare));
}

/**
 * Copia del JSON con lo que hay en un puntero cambiado por `change`. Solo se copian los bloques del
 * camino; el JSON original no se modifica.
 */
export function changeAtPointer(value: unknown, pointer: string, change: (current: unknown) => unknown): unknown {
  const changeFrom = (current: unknown, segments: string[]): unknown => {
    if (!segments.length) return change(current);
    const [segment, ...rest] = segments;
    if (Array.isArray(current)) {
      return current.map((item, index) => (String(index) === segment ? changeFrom(item, rest) : item));
    }
    const container = current as Record<string, unknown>;
    return { ...container, [segment]: changeFrom(container[segment], rest) };
  };
  return changeFrom(value, pointerSegments(pointer));
}

/**
 * Rutas de las propiedades que tienen todos los objetos, con el mismo tipo de valor en todos (null vale con
 * cualquiera). De un objeto común, también las que tengan en común los suyos. Los arrays no cuentan.
 */
export function commonPropertyPaths(items: Record<string, unknown>[], parentPath = ''): string[] {
  const [firstItem] = items;
  const typeOf = (value: unknown): string => (Array.isArray(value) ? 'array' : typeof value);
  return Object.keys(firstItem ?? {}).flatMap((key) => {
    if (!items.every((item) => Object.prototype.hasOwnProperty.call(item, key))) return [];
    const values = items.map((item) => item[key]);
    const types = new Set(values.filter((value) => value !== null).map(typeOf));
    if (types.size > 1 || types.has('array')) return [];
    const path = `${parentPath}/${escapeSegment(key)}`;
    if (!types.has('object')) return [path];
    if (values.includes(null)) return [];
    return [path, ...commonPropertyPaths(values as Record<string, unknown>[], path)];
  });
}

/** Color CSS como #rrggbb y su opacidad en hexadecimal ("" si es opaco), o null si no es un color. */
export function parseCssColor(text: string): { hex: string; alpha: string } | null {
  if (!CSS.supports('color', text)) return null;
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return null;
  // El navegador devuelve cualquier color como "#rrggbb" o, si no es opaco, "rgba(r, g, b, a)"
  context.fillStyle = text;
  const normalized = String(context.fillStyle);
  if (/^#[0-9a-f]{6}$/.test(normalized)) return { hex: normalized, alpha: '' };
  const channels = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(normalized);
  if (!channels) return null;
  const toHex = (channel: number): string => Math.round(channel).toString(16).padStart(2, '0');
  const [red, green, blue, alpha] = channels.slice(1).map(Number);
  return { hex: `#${toHex(red)}${toHex(green)}${toHex(blue)}`, alpha: toHex(alpha * 255) };
}

/** Línea y columna en las que empieza cada valor de un texto JSON válido (cada propiedad, en su clave). */
export function pointerLocations(text: string): Map<string, JvTextLocation> {
  const locations = new Map<string, JvTextLocation>();
  const levels: JvTextLevel[] = [];
  let line = 1;
  let lineStart = 0;
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:\n]|[^\s{}[\],:"]+/g)) {
    const [content] = token;
    const offset = token.index ?? 0;
    const level = levels[levels.length - 1];
    if (content === '\n') {
      line++;
      lineStart = offset + 1;
    } else if (content === '}' || content === ']') {
      levels.pop();
    } else if (content === ',') {
      level.key = level.isObject ? null : Number(level.key) + 1;
    } else if (content !== ':') {
      const isKey = level?.isObject && level.key === null;
      if (isKey) level.key = JSON.parse(content) as string;
      const pointer = level ? `${level.pointer}/${escapeSegment(level.key ?? '')}` : JV_ROOT_KEY;
      if (!locations.has(pointer)) locations.set(pointer, { line, column: offset - lineStart + 1 });
      if (!isKey && (content === '{' || content === '[')) {
        levels.push({ pointer, isObject: content === '{', key: content === '{' ? null : 0 });
      }
    }
  }
  return locations;
}
