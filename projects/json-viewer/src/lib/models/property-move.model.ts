/** Orden alfabético de las propiedades: de la A a la Z o de la Z a la A. */
export type JvSortDirection = 'asc' | 'desc';

/** Sitio en el que quedaría la propiedad que se arrastra: junto a otra de su mismo nivel. */
export interface JvDropTarget {
  /** Puntero de la otra propiedad. */
  pointer: string;
  side: 'before' | 'after';
  /** Posición que tendría en su objeto, desde 0. */
  position: number;
}

/** Datos con los que empieza un arrastre. */
export interface JvPropertyDragStart {
  /** Pulsación del ratón o del dedo. */
  event: PointerEvent;
  /** Puntero de la propiedad. */
  pointer: string;
  /** Primera posición en la que se puede soltar. */
  firstPosition: number;
  /** Ha cambiado lo que hay que pintar. */
  onChange: () => void;
  /** Se ha soltado en otra posición. */
  onDrop: (position: number) => void;
}
