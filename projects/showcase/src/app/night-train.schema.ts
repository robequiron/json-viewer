import { JvSchema } from '@robequiron/json-viewer';

/** Esquema JSON Schema 2020-12 del tren del ejemplo: decide cómo se edita cada valor. */
export const NIGHT_TRAIN_SCHEMA: JvSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['tren', 'salida', 'llegada', 'coches'],
  properties: {
    tren: { type: 'string', minLength: 1 },
    color: { type: 'string', format: 'color' },
    salida: { $ref: '#/$defs/parada' },
    llegada: { $ref: '#/$defs/parada' },
    circula: { type: 'boolean' },
    coches: { type: 'array', minItems: 1, items: { $ref: '#/$defs/coche' } },
    'avisos-al-viajero': {
      type: 'array',
      uniqueItems: true,
      items: { enum: ['Retraso', 'Obras en la vía', 'Sin cafetería'] },
    },
  },
  $defs: {
    parada: {
      type: 'object',
      required: ['estacion', 'hora'],
      properties: {
        estacion: { type: 'string', minLength: 1 },
        hora: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
        via: { type: ['integer', 'null'], minimum: 1, maximum: 20 },
      },
    },
    coche: {
      type: 'object',
      required: ['numero', 'tipo', 'plazas', 'reservas', 'wifi'],
      properties: {
        numero: { type: 'integer', minimum: 1, 'x-identifier': true },
        tipo: { enum: ['butacas', 'literas', 'restaurante'] },
        plazas: { type: 'integer', minimum: 0, maximum: 80 },
        reservas: { type: 'integer', minimum: 0 },
        wifi: { type: 'boolean' },
        menu: { type: 'array', items: { $ref: '#/$defs/plato' } },
      },
    },
    plato: {
      type: 'object',
      required: ['plato', 'precio', 'vegano'],
      properties: {
        plato: { type: 'string' },
        precio: { type: 'number', minimum: 0 },
        vegano: { type: 'boolean' },
      },
    },
  },
};
