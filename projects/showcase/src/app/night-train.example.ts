import { Coach } from './models/train.model';

/**
 * JSON del ejemplo: un tren nocturno. Tiene todos los tipos de valor, un coche con más reservas que
 * plazas (el 2) y un bloque que vendría de otro fichero (el coche restaurante).
 */
export const NIGHT_TRAIN = {
  tren: 'Nocturno 847',
  color: '#2f5fc4',
  salida: { estacion: 'Lisboa Oriente', hora: '21:34', via: 3 },
  llegada: { estacion: 'Madrid Chamartín', hora: '08:40', via: null },
  circula: true,
  coches: [
    { numero: 1, tipo: 'butacas', plazas: 64, reservas: 51, wifi: true },
    { numero: 2, tipo: 'literas', plazas: 40, reservas: 43, wifi: false },
    {
      numero: 3,
      tipo: 'restaurante',
      plazas: 28,
      reservas: 12,
      wifi: true,
      menu: [
        { plato: 'Caldo verde', precio: 6.5, vegano: false },
        { plato: 'Arroz de setas', precio: 11, vegano: true },
      ],
    },
  ],
  'avisos-al-viajero': [],
};

/** Coches de un tren. El JSON se puede editar, así que puede no tener la forma esperada. */
function coachesOf(train: unknown): Partial<Coach>[] {
  const coaches = (train as { coches?: unknown } | null | undefined)?.coches;
  return Array.isArray(coaches) ? coaches.map((coach) => (coach ?? {}) as Partial<Coach>) : [];
}

/** Punteros de las reservas que superan las plazas de su coche. */
export function overbookedPointers(train: unknown): Set<string> {
  const pointers = new Set<string>();
  coachesOf(train).forEach((coach, index) => {
    if (Number(coach.reservas) > Number(coach.plazas)) pointers.add(`#/coches/${index}/reservas`);
  });
  return pointers;
}

/** Puntero del coche restaurante, o null si no hay. */
export function restaurantPointer(train: unknown): string | null {
  const index = coachesOf(train).findIndex((coach) => coach.tipo === 'restaurante');
  return index < 0 ? null : `#/coches/${index}`;
}
