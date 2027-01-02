import { JV_TEXTS_EN } from '../i18n/json-viewer.i18n';
import {
  buildNode,
  duplicateKeysError,
  escapeSegment,
  findDuplicateKeys,
  findSyntaxErrorOffset,
  highlightJson,
  JV_ROOT_KEY,
  jsonSyntaxError,
  jsonSyntaxIssue,
  pointerSegments,
  primitiveDisplay,
  readablePath,
  splitMatches,
  valueAtPointer,
} from './json-viewer.utils';
import { JvNode } from '../models/node.model';

/** Árbol completo de un valor, como lo construye el componente. */
function buildTree(value: unknown): JvNode {
  return buildNode(value, JV_ROOT_KEY, null, null, 0, true, { next: 1 });
}

describe('json-viewer.utils', () => {
  describe('primitiveDisplay', () => {
    it('da el texto y la clase de color de cada tipo', () => {
      expect(primitiveDisplay('di "hola"')).toEqual({ display: '"di \\"hola\\""', cssClass: 'jv__string' });
      expect(primitiveDisplay(1.5)).toEqual({ display: '1.5', cssClass: 'jv__number' });
      expect(primitiveDisplay(false)).toEqual({ display: 'false', cssClass: 'jv__boolean' });
      expect(primitiveDisplay(null)).toEqual({ display: 'null', cssClass: 'jv__null' });
    });
  });

  describe('buildNode', () => {
    it('numera las líneas igual que JSON.stringify', () => {
      const value = { name: 'x', list: [1, { deep: true }], emptyObject: {}, emptyList: [], end: null };
      const formattedLines = JSON.stringify(value, null, 2).split('\n');
      const root = buildTree(value);

      expect(root.line).toBe(1);
      expect(root.closeLine).toBe(formattedLines.length);
      for (const child of root.children) {
        expect(formattedLines[child.line - 1]).toContain(`"${child.name}"`);
      }
      const list = root.children[1];
      expect(formattedLines[list.closeLine - 1].trim()).toBe('],');
      expect(root.children[2].closeLine).toBe(root.children[2].line);
    });

    it('rellena punteros, tipos, profundidad, índices y último hijo', () => {
      const root = buildTree({ 'a/b~c': [10, 20] });
      const list = root.children[0];

      expect(root.pointer).toBe('#');
      expect(list.pointer).toBe('#/a~1b~0c');
      expect(list.kind).toBe('array');
      expect(list.count).toBe(2);
      expect(list.children.map((child) => child.pointer)).toEqual(['#/a~1b~0c/0', '#/a~1b~0c/1']);
      expect(list.children.map((child) => child.index)).toEqual([0, 1]);
      expect(list.children.map((child) => child.last)).toEqual([false, true]);
      expect(list.children[0].depth).toBe(2);
    });
  });

  describe('punteros', () => {
    it('escapa y recupera los segmentos', () => {
      expect(escapeSegment('a/b~c')).toBe('a~1b~0c');
      expect(pointerSegments('#')).toEqual([]);
      expect(pointerSegments('#/a~1b~0c/0')).toEqual(['a/b~c', '0']);
      expect(pointerSegments('#/~01')).toEqual(['~1']);
    });

    it('conserva las claves vacías', () => {
      expect(pointerSegments('#/')).toEqual(['']);
      expect(pointerSegments('#/config//name')).toEqual(['config', '', 'name']);
    });

    it('valueAtPointer encuentra el valor', () => {
      const value = { config: { columns: [{ 'fhir-path': 'x' }] } };
      expect(valueAtPointer(value, '#')).toBe(value);
      expect(valueAtPointer(value, '#/config/columns/0/fhir-path')).toBe('x');
      expect(valueAtPointer(value, '#/config/missing/0')).toBeUndefined();
    });

    it('valueAtPointer encuentra el valor de una clave vacía', () => {
      expect(valueAtPointer({ '': 'vacía' }, '#/')).toBe('vacía');
      expect(valueAtPointer({ config: { '': { name: 1 } } }, '#/config//name')).toBe(1);
    });

    it('readablePath escribe la ruta como en JavaScript', () => {
      const value = { config: { columns: [{ 'fhir-path': 'x', name: 'y' }] }, '': 1 };
      expect(readablePath(value, '#')).toBe('$');
      expect(readablePath(value, '#/config/columns/0/name')).toBe('config.columns[0].name');
      expect(readablePath(value, '#/config/columns/0/fhir-path')).toBe('config.columns[0]["fhir-path"]');
      expect(readablePath(value, '#/')).toBe('[""]');
    });

    it('cada puntero del árbol lleva a su propio valor', () => {
      const value = { '': { '': [1] }, 'a/b': { '~': null }, list: [[], {}] };
      const visit = (node: JvNode): void => {
        const found = valueAtPointer(value, node.pointer);
        if (node.kind === 'primitive') expect(primitiveDisplay(found).display).toBe(node.display);
        else expect(Object.keys(found as object).length).toBe(node.count);
        node.children.forEach(visit);
      };
      visit(buildTree(value));
    });
  });

  describe('jsonSyntaxIssue', () => {
    it('no da error con un JSON válido', () => {
      expect(jsonSyntaxIssue('{"a": [1, null]}')).toBeNull();
      expect(jsonSyntaxError('"texto"')).toBeNull();
    });

    it('da la línea de una coma que sobra', () => {
      const issue = jsonSyntaxIssue('{\n  "a": 1,\n}');
      expect(issue?.line).toBe(3);
      expect(issue?.message).toContain('JSON no válido (línea 3, columna 1)');
    });

    it('da la línea de un valor que falta', () => {
      expect(jsonSyntaxIssue('{\n  "a": 1,\n  "b": }')?.line).toBe(3);
    });

    it('da la línea de una palabra desconocida en un texto largo', () => {
      const text = `{\n  "relleno": "${'x'.repeat(200)}",\n  "b": hola,\n  "c": "${'x'.repeat(200)}"\n}`;
      expect(jsonSyntaxIssue(text)?.line).toBe(3);
    });

    it('da la última línea si el texto está sin terminar', () => {
      expect(jsonSyntaxIssue('{\n  "a": 1')?.line).toBe(2);
      expect(jsonSyntaxIssue('{\n  "a": [1,\n')?.line).toBe(3);
    });

    it('usa el idioma indicado', () => {
      expect(jsonSyntaxError('{\n]', JV_TEXTS_EN)).toContain('(line 2, column 1)');
    });
  });

  describe('findSyntaxErrorOffset', () => {
    it('no encuentra error en un JSON válido', () => {
      const validTexts = [
        '0', ' "a" ', '[]', '{}', '[[],{}]', '-0.5E+3', '{"a":{"b":[1,"\\u00e1\\n",null,true]},"":false}\n',
      ];
      for (const text of validTexts) {
        expect(() => JSON.parse(text)).not.toThrow();
        expect(findSyntaxErrorOffset(text)).withContext(text).toBeNull();
      }
    });

    it('da la posición del primer error', () => {
      const offsetByText: Record<string, number> = {
        '': 0, '{': 1, '[1,]': 3, '{"a":1,}': 7, '{"a" 1}': 5, '{a:1}': 1, '[1 2]': 3, '[1}': 2, '01': 1,
        '{"a":}': 5, '[,1]': 1, '1,': 1, '["a\nb"]': 1, '["\\x"]': 1, '["a': 1, "['a']": 1, '[1]]': 3, '[tru]': 1,
      };
      for (const [text, offset] of Object.entries(offsetByText)) {
        expect(() => JSON.parse(text)).toThrow();
        expect(findSyntaxErrorOffset(text)).withContext(text).toBe(offset);
      }
    });

    it('coincide con JSON.parse al cortar o alterar un JSON en cualquier punto', () => {
      const text = JSON.stringify({ list: [1, -2.5, 'a"b', null], '': { ok: true } }, null, 1);
      const isValid = (candidate: string): boolean => {
        try {
          JSON.parse(candidate);
          return true;
        } catch {
          return false;
        }
      };
      for (let position = 0; position <= text.length; position++) {
        for (const inserted of ['', ',', '}', ']', '"', ':', '0', 'x', '\\']) {
          const candidates = [text.slice(0, position) + inserted, text.slice(0, position) + inserted + text.slice(position)];
          for (const candidate of candidates) {
            const found = findSyntaxErrorOffset(candidate) === null;
            if (found !== isValid(candidate)) fail(`No coincide: ${candidate}`);
          }
        }
      }
      expect(findSyntaxErrorOffset(text)).toBeNull();
    });
  });

  describe('findDuplicateKeys', () => {
    it('encuentra la clave repetida con su ruta, línea y columna', () => {
      const text = '{\n  "config": {\n    "columns": [\n      { "name": 1, "name": 2 }\n    ]\n  }\n}';
      expect(findDuplicateKeys(text)).toEqual([{ key: 'name', path: 'config.columns[]', line: 4, column: 20 }]);
    });

    it('no confunde claves de objetos distintos ni valores iguales a una clave', () => {
      expect(findDuplicateKeys('[{"a": "a"}, {"a": {"a": ["a", "a"]}}]')).toEqual([]);
    });

    it('reconoce la misma clave escrita con escapes', () => {
      expect(findDuplicateKeys('{"a": 1, "\\u0061": 2}').length).toBe(1);
      expect(findDuplicateKeys('{"x\\"y": 1, "x\\"y": 2}')[0].key).toBe('x"y');
    });

    it('explica la primera e indica cuántas más hay', () => {
      expect(duplicateKeysError('{"a": 1}')).toBeNull();
      expect(duplicateKeysError('{"a": 1, "a": 2, "a": 3}')).toBe(
        'Clave repetida «a» (línea 1, columna 10) (y 1 más)'
      );
    });
  });

  describe('búsqueda y color', () => {
    it('splitMatches separa las coincidencias sin distinguir mayúsculas', () => {
      expect(splitMatches('Nombre y nombre', 'NOMBRE')).toEqual([
        { text: 'Nombre', match: true },
        { text: ' y ', match: false },
        { text: 'nombre', match: true },
      ]);
      expect(splitMatches('abc', 'z')).toEqual([{ text: 'abc', match: false }]);
    });

    it('highlightJson no pierde ni cambia texto', () => {
      const text = '{\n  "a": [1, true, null, "x\\"y"],\n  "roto": \n';
      const { segments } = highlightJson(text, 'r', 0);
      expect(segments.map((segment) => segment.text).join('')).toBe(text + '\n ');
    });

    it('highlightJson da color a cada parte', () => {
      const { segments } = highlightJson('{"a": "b", "c": -1.5e3, "d": true, "e": null}', '', -1);
      const classOf = (text: string): string | undefined => segments.find((segment) => segment.text === text)?.cssClass;
      expect(classOf('"a"')).toBe('jv__key');
      expect(classOf('"b"')).toBe('jv__string');
      expect(classOf('-1.5e3')).toBe('jv__number');
      expect(classOf('true')).toBe('jv__boolean');
      expect(classOf('null')).toBe('jv__null');
    });

    it('highlightJson cuenta las coincidencias y marca la actual, aunque cruce varios trozos', () => {
      const { segments, matchCount } = highlightJson('{"a": 1, "b": 1}', '": 1', 1);
      expect(matchCount).toBe(2);
      expect(segments.filter((segment) => segment.current).map((segment) => segment.text).join('')).toBe('": 1');
    });
  });
});
