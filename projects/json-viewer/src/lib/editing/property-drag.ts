import { JvDropTarget, JvPropertyDragStart } from '../models/property-move.model';

/** Lo que hay que mover el puntero para que sea un arrastre y no una pulsación, en píxeles. */
const DRAG_THRESHOLD = 4;
/** Distancia a un borde desde la que se desplaza el JSON, en píxeles. */
const SCROLL_MARGIN = 44;
const SCROLL_STEP = 8;

/**
 * Arrastre de una propiedad entre las de su mismo objeto, con ratón, dedo o lápiz. Empieza al crearlo y termina
 * al soltar, con Esc o con stop(). Solo dice dónde se ha soltado: el JSON lo cambia el visor.
 */
export class PropertyDrag {
  /** Puntero de la propiedad que se arrastra. */
  readonly pointer: string;
  /** Si ya se ha movido lo suficiente. */
  isActive = false;
  /** Dónde quedaría al soltarla, o null si se quedaría donde está. */
  target: JvDropTarget | null = null;
  /** Distancia del borde del bloque a sus claves, para pintar ahí la línea que marca el sitio. */
  readonly indent: number;

  private readonly handle: HTMLElement;
  private readonly block: HTMLElement;
  private readonly scroller: HTMLElement | null;
  private pointerY: number;
  private scrollFrame = 0;

  constructor(private readonly start: JvPropertyDragStart) {
    this.pointer = start.pointer;
    this.handle = start.event.currentTarget as HTMLElement;
    this.block = this.handle.closest<HTMLElement>('.jv__block')!;
    this.scroller = scrollParent(this.block);
    this.pointerY = start.event.clientY;
    const key = this.block.querySelector('.jv__key');
    this.indent = key ? key.getBoundingClientRect().left - this.block.getBoundingClientRect().left : 0;
    document.addEventListener('pointermove', this.onMove);
    document.addEventListener('pointerup', this.onRelease);
    document.addEventListener('pointercancel', this.stop);
    document.addEventListener('keydown', this.onKeydown, true);
  }

  /** Termina sin mover la propiedad. */
  readonly stop = (): void => {
    document.removeEventListener('pointermove', this.onMove);
    document.removeEventListener('pointerup', this.onRelease);
    document.removeEventListener('pointercancel', this.stop);
    document.removeEventListener('keydown', this.onKeydown, true);
    cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = 0;
    const wasActive = this.isActive;
    this.isActive = false;
    this.target = null;
    if (wasActive) this.start.onChange();
  };

  private readonly onMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.start.event.pointerId) return;
    this.pointerY = event.clientY;
    const { clientX, clientY } = this.start.event;
    if (!this.isActive && Math.hypot(event.clientX - clientX, event.clientY - clientY) < DRAG_THRESHOLD) return;
    this.isActive = true;
    this.updateTarget();
    if (!this.scrollFrame) this.scrollNearEdge();
  };

  private readonly onRelease = (event: PointerEvent): void => {
    if (event.pointerId !== this.start.event.pointerId) return;
    const { isActive, target } = this;
    this.stop();
    if (!isActive) return;
    // Soltar sobre la misma clave también es una pulsación, que no debe seleccionarla
    this.handle.addEventListener('click', ignoreClick, true);
    setTimeout(() => this.handle.removeEventListener('click', ignoreClick, true));
    if (target) this.start.onDrop(target.position);
  };

  /** Esc deja la propiedad donde estaba, sin cancelar además la edición. */
  private readonly onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !this.isActive) return;
    event.preventDefault();
    event.stopPropagation();
    this.stop();
  };

  private updateTarget(): void {
    const siblings = Array.from(this.block.parentElement?.children ?? []).filter((element) =>
      element.classList.contains('jv__block')
    ) as HTMLElement[];
    const currentPosition = siblings.indexOf(this.block);
    const siblingsAbove = siblings.filter((sibling) => {
      const { top, height } = sibling.getBoundingClientRect();
      return top + height / 2 < this.pointerY;
    }).length;
    // Hueco entre las propiedades, contando todavía la que se arrastra
    const gap = Math.max(siblingsAbove, this.start.firstPosition);
    const isSamePlace = gap === currentPosition || gap === currentPosition + 1;
    const neighbour = siblings[gap] ?? siblings[siblings.length - 1];
    const nextTarget: JvDropTarget | null =
      isSamePlace || !neighbour
        ? null
        : {
            pointer: neighbour.dataset['pointer'] ?? '',
            side: gap < siblings.length ? 'before' : 'after',
            position: gap > currentPosition ? gap - 1 : gap,
          };
    this.target = nextTarget;
    this.start.onChange();
  }

  /** Cerca de un borde, desplaza el JSON mientras el puntero siga ahí. */
  private readonly scrollNearEdge = (): void => {
    this.scrollFrame = 0;
    const scroller = this.scroller ?? document.scrollingElement;
    if (!this.isActive || !scroller) return;
    const bounds = this.scroller?.getBoundingClientRect();
    const top = Math.max(bounds?.top ?? 0, 0);
    const bottom = Math.min(bounds?.bottom ?? window.innerHeight, window.innerHeight);
    const step =
      this.pointerY < top + SCROLL_MARGIN ? -SCROLL_STEP : this.pointerY > bottom - SCROLL_MARGIN ? SCROLL_STEP : 0;
    const previousScroll = scroller.scrollTop;
    if (step) scroller.scrollTop += step;
    if (scroller.scrollTop === previousScroll) return;
    this.updateTarget();
    this.scrollFrame = requestAnimationFrame(this.scrollNearEdge);
  };
}

function ignoreClick(event: Event): void {
  event.preventDefault();
  event.stopPropagation();
}

/** Contenedor con desplazamiento vertical más cercano, o null si es la página. */
function scrollParent(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent && parent !== document.body) {
    const { overflowY } = getComputedStyle(parent);
    if (/auto|scroll/.test(overflowY) && parent.scrollHeight > parent.clientHeight) return parent;
    parent = parent.parentElement;
  }
  return null;
}
