import { JsonSchemaEvaluator } from './json-schema.evaluator';
import { buildSchemaFields, identifierIssues, newArrayItem } from './json-schema.fields';
import { changeAtPointer, jsonEquals, parseCssColor, pointerLocations, valueAtPointer } from '../utils/json-viewer.utils';
import { JvSchemaField } from '../models/schema-field.model';
import { JvSchema } from '../models/schema.model';

describe('json-schema', () => {
  /** Errores como "puntero texto". */
  function issues(schema: JvSchema, value: unknown): string[] {
    return new JsonSchemaEvaluator(schema).evaluateRoot(value).issues.map((issue) => `${issue.pointer} ${issue.text}`);
  }

  function fields(schema: JvSchema, value: unknown): Map<string, JvSchemaField> {
    const evaluator = new JsonSchemaEvaluator(schema);
    return buildSchemaFields(evaluator, evaluator.evaluateRoot(value).records, (pointer) => valueAtPointer(value, pointer));
  }

  function newItem(schema: JvSchema, items: unknown[] = []): unknown {
    return newArrayItem(new JsonSchemaEvaluator(schema), [schema], items);
  }

  describe('identificadores', () => {
    const coach: JvSchema = { properties: { id: { $ref: '#/$defs/id' } } };
    const schema: JvSchema = {
      $defs: { id: { type: 'integer', 'x-identifier': true }, coach },
      properties: { id: { $ref: '#/$defs/id' }, trains: { items: { properties: { coaches: { items: { $ref: '#/$defs/coach' } } } } } },
    };

    function repeated(value: unknown): string[] {
      const evaluator = new JsonSchemaEvaluator(schema);
      const { records } = evaluator.evaluateRoot(value);
      return identifierIssues(evaluator, records, (pointer) => valueAtPointer(value, pointer)).map((issue) => issue.pointer);
    }

    it('avisa de los que se repiten en el mismo array, no en otros', () => {
      const trains = [{ coaches: [{ id: 1 }, { id: 2 }, { id: 1 }] }, { coaches: [{ id: 2 }, { id: null }, { id: null }, {}] }];
      expect(repeated({ id: 1, trains })).toEqual(['#/trains/0/coaches/0/id', '#/trains/0/coaches/2/id']);
    });

    it('distingue 1 de "1"', () => {
      expect(repeated({ trains: [{ coaches: [{ id: 1 }, { id: '1' }] }] })).toEqual([]);
    });
  });

  describe('comprobación', () => {
    it('da el puntero de cada error', () => {
      const schema: JvSchema = {
        required: ['name'],
        properties: { list: { items: { type: 'integer' } }, 'a/b': { maxLength: 1 } },
        additionalProperties: false,
      };
      expect(issues(schema, { list: [1, 1.5], 'a/b': 'xx', other: 1 })).toEqual([
        '# schemaRequired',
        '#/list/1 schemaType',
        '#/a~1b schemaMaxLength',
        '#/other schemaAdditional',
      ]);
    });

    it('admite decimales en multipleOf y cuenta un emoji como un carácter', () => {
      expect(issues({ multipleOf: 0.1 }, 0.3)).toEqual([]);
      expect(issues({ multipleOf: 0.1 }, 0.35)).toEqual(['# schemaMultipleOf']);
      expect(issues({ maxLength: 1 }, '🚂')).toEqual([]);
    });

    it('resuelve $ref por puntero, ancla e $id, también si se llaman a sí mismos', () => {
      const tree: JvSchema = {
        $id: 'https://example.com/tree',
        properties: { children: { items: { $ref: '#' } }, size: { $ref: '#size' }, kind: { $ref: 'kind' } },
        $defs: { size: { $anchor: 'size', type: 'number' }, kind: { $id: 'kind', enum: ['leaf'] } },
      };
      expect(issues(tree, { children: [{ size: 'x', children: [{ kind: 'root' }] }] })).toEqual([
        '#/children/0/size schemaType',
        '#/children/0/children/0/kind schemaEnum',
      ]);
      expect(issues({ $ref: '#' }, 1)).toEqual([]);
    });

    it('avisa una vez de un $ref que no está en el esquema', () => {
      const warning = spyOn(console, 'warn');
      expect(issues({ items: { $ref: 'https://example.com/other' } }, [1, 2])).toEqual([]);
      expect(warning).toHaveBeenCalledTimes(1);
    });

    it('unevaluatedProperties cuenta lo comprobado en allOf e if', () => {
      const schema: JvSchema = {
        allOf: [{ properties: { a: true } }],
        if: { properties: { b: { const: 1 } }, required: ['b'] },
        unevaluatedProperties: false,
      };
      expect(issues(schema, { a: 1, b: 1 })).toEqual([]);
      expect(issues(schema, { a: 1, b: 2 })).toEqual(['#/b schemaAdditional']);
    });

    it('en un oneOf da los errores de la rama que corresponde', () => {
      const schema: JvSchema = {
        oneOf: [
          { properties: { kind: { const: 'text' }, size: { type: 'string' } } },
          { properties: { kind: { const: 'box' }, size: { type: 'number' } } },
        ],
      };
      expect(issues(schema, { kind: 'box', size: 'x' })).toEqual(['#/size schemaType']);
      expect(issues(schema, { kind: 'other', size: 1 })).toEqual(['# schemaAnyOf']);
    });
  });

  describe('controles', () => {
    it('elige el control por el esquema', () => {
      const schema: JvSchema = {
        properties: {
          list: { $ref: '#/$defs/list' },
          flag: { type: ['boolean', 'null'] },
          number: { type: ['integer', 'null'], minimum: 1, multipleOf: 2 },
          fixed: { const: 1 },
          mixed: { type: ['string', 'number'] },
          lines: { type: 'string' },
          free: {},
        },
        $defs: { list: { type: 'string', enum: ['a', 'b', 3] } },
      };
      const result = fields(schema, { list: 'a', flag: null, number: null, fixed: 1, mixed: 1, lines: 'a\nb', free: 1 });
      const controls = ['list', 'flag', 'number', 'fixed', 'mixed', 'lines', 'free'].map((key) => result.get(`#/${key}`)?.control);
      expect(controls).toEqual(['select', 'select', 'number', null, null, null, null]);
      // El 3 no es un texto: el esquema no lo admite aunque esté en la lista
      expect(result.get('#/list')?.options.map((option) => option.value)).toEqual(['a', 'b']);
      expect(result.get('#/number')).toEqual(jasmine.objectContaining({ minimum: 1, step: 2 }));
    });

    it('readOnly quita los controles de lo que contiene', () => {
      const result = fields(
        { properties: { list: { readOnly: true, items: { type: 'string' } } } },
        { list: ['a'] }
      );
      expect(result.get('#/list')?.canAddItem).toBeFalse();
      expect(result.get('#/list/0')).toEqual(jasmine.objectContaining({ control: null, canRemove: false }));
    });

    it('permite pasar de una rama de oneOf a otra', () => {
      const schema: JvSchema = {
        oneOf: [
          { properties: { kind: { const: 'text' }, size: { enum: [1, 2] } } },
          { properties: { kind: { const: 'box' }, size: { enum: [3, 4] } } },
        ],
      };
      const result = fields(schema, { kind: 'box', size: 3 });
      expect(result.get('#/kind')?.options.map((option) => option.value)).toEqual(['text', 'box']);
      expect(result.get('#/size')?.options.map((option) => option.value)).toEqual([3, 4]);
    });

    it('no quita los elementos con esquema propio por su posición', () => {
      const result = fields({ prefixItems: [{ type: 'string' }], items: { type: 'number' } }, ['a', 1]);
      expect([0, 1].map((index) => result.get(`#/${index}`)?.canRemove)).toEqual([false, true]);
    });
  });

  describe('elementos nuevos', () => {
    it('usa default, el primer valor posible o lo obligatorio', () => {
      expect(newItem({ items: { default: 7 } })).toBe(7);
      expect(newItem({ items: { enum: ['x', 'y'] } })).toBe('x');
      expect(newItem({ items: { type: 'boolean' } })).toBeFalse();
      expect(newItem({ items: { type: 'number', exclusiveMaximum: 0 } })).toBe(-1);
      expect(
        newItem({
          items: {
            type: 'object',
            required: ['name', 'color', 'sizes'],
            properties: {
              name: { type: 'string' },
              color: { type: 'string', format: 'color' },
              sizes: { type: 'array', minItems: 2, items: { type: 'integer', minimum: 5 } },
              optional: { type: 'string' },
            },
          },
        })
      ).toEqual({ name: '', color: '#000000', sizes: [5, 5] });
    });

    it('sin repetidos, añade el valor que falta', () => {
      const schema: JvSchema = { uniqueItems: true, items: { enum: ['x', 'y'] } };
      expect(newItem(schema, ['x'])).toBe('y');
      expect(newItem(schema, ['x', 'y'])).toBeUndefined();
    });

    it('no añade si el esquema no dice cómo son o no caben más', () => {
      expect(newItem({ type: 'array' })).toBeUndefined();
      expect(newItem({ prefixItems: [{ type: 'string' }], items: false }, ['a'])).toBeUndefined();
      expect(newItem({ items: { type: 'string' }, maxItems: 1 }, ['a'])).toBeUndefined();
    });

    it('termina con un esquema que se contiene a sí mismo', () => {
      const schema: JvSchema = { items: { $ref: '#/$defs/node' }, $defs: { node: { type: 'object', required: ['next'], properties: { next: { $ref: '#/$defs/node' } } } } };
      expect(newItem(schema)).toEqual(jasmine.objectContaining({ next: jasmine.anything() }));
    });
  });

  describe('utilidades', () => {
    it('jsonEquals no cuenta el orden de las propiedades', () => {
      expect(jsonEquals({ a: 1, b: [1] }, { b: [1], a: 1 })).toBeTrue();
      expect(jsonEquals([], {})).toBeFalse();
      expect(jsonEquals({ a: undefined }, { b: undefined })).toBeFalse();
    });

    it('changeAtPointer copia solo el camino', () => {
      const original = { 'a/b': [{ value: 1 }, { value: 2 }], other: {} };
      const changed = changeAtPointer(original, '#/a~1b/1/value', () => 3) as typeof original;
      expect(changed).toEqual({ 'a/b': [{ value: 1 }, { value: 3 }], other: {} });
      expect(changed.other).toBe(original.other);
      expect(original['a/b'][1].value).toBe(2);
      expect(changeAtPointer(1, '#', () => 2)).toBe(2);
    });

    it('parseCssColor entiende los colores CSS', () => {
      expect(parseCssColor('#abc')).toEqual({ hex: '#aabbcc', alpha: '' });
      expect(parseCssColor('red')).toEqual({ hex: '#ff0000', alpha: '' });
      expect(parseCssColor('rgba(0, 0, 255, 0.5)')).toEqual({ hex: '#0000ff', alpha: '80' });
      expect(parseCssColor('azul')).toBeNull();
    });

    it('pointerLocations da la línea y la columna de cada valor', () => {
      const text = '{\n  "a:{": [1, {"b": "x,y"}],\n  "c": {}\n}';
      expect(Object.fromEntries(pointerLocations(text))).toEqual({
        '#': { line: 1, column: 1 },
        '#/a:{': { line: 2, column: 3 },
        '#/a:{/0': { line: 2, column: 11 },
        '#/a:{/1': { line: 2, column: 14 },
        '#/a:{/1/b': { line: 2, column: 15 },
        '#/c': { line: 3, column: 3 },
      });
    });
  });
});
