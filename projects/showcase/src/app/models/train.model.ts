/** Coche del tren del ejemplo. */
export interface Coach {
  numero: number;
  tipo: string;
  plazas: number;
  reservas: number;
  wifi: boolean;
  [property: string]: unknown;
}
