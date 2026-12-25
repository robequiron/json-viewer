import { Component, ViewChild } from '@angular/core';
import { JsonViewerComponent, JvLineAction, JvLineActionEvent, JvRegion, valueAtPointer } from '@robequiron/json-viewer';
import { ViewerEvent } from './models/viewer-event.model';
import { ViewerOptions, ViewerToggle, ViewerToggleField } from './models/viewer-options.model';
import { NIGHT_TRAIN, overbookedPointers, restaurantPointer } from './night-train.example';
import { NIGHT_TRAIN_SCHEMA } from './night-train.schema';
import { templateCode } from './template-code';

/** Eventos que se conservan en la lista. */
const MAX_EVENTS = 5;

const NO_ERRORS = new Set<string>();

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss'],
})
export class AppComponent {
  @ViewChild('viewer', { static: true }) viewer!: JsonViewerComponent;

  readonly installCommand = 'npm install @robequiron/json-viewer';
  readonly toggles: ViewerToggleField[] = [
    { name: 'searchable', label: 'Buscador', hint: 'Con la lupa: prueba con «wifi» y pulsa Enter.' },
    { name: 'lineNavigation', label: 'Ir a línea', hint: 'Pulsa en el JSON y después Ctrl/⌘ + G.' },
    { name: 'copyable', label: 'Copiar', hint: 'Pasa el ratón por una línea.' },
    { name: 'editable', label: 'Edición', hint: 'Activa el botón «Editar JSON».' },
    { name: 'schema', label: 'Esquema', hint: 'Con la edición, cambia cada valor desde su línea.' },
    { name: 'errors', label: 'Errores', hint: 'El coche 2 tiene más reservas que plazas.' },
    { name: 'regions', label: 'Tramos', hint: 'El coche restaurante viene de otro fichero.' },
    { name: 'actions', label: 'Acciones propias', hint: 'Cambia el wifi de un coche desde su línea.' },
    { name: 'showLineNumbers', label: 'Números de línea', hint: 'También al editar.' },
    { name: 'dark', label: 'Colores oscuros', hint: 'Con las variables CSS del visor.' },
  ];
  readonly depths = [0, 1, 2, 3, 4];
  readonly wifiActions: JvLineAction[] = [
    { name: 'toggleBoolean', text: 'Cambiar', title: 'Cambiar entre true y false', keys: ['wifi'] },
  ];
  readonly trainSchema = NIGHT_TRAIN_SCHEMA;
  readonly noActions: JvLineAction[] = [];

  options: ViewerOptions = {
    searchable: true,
    lineNavigation: true,
    showLineNumbers: true,
    copyable: true,
    editable: true,
    schema: true,
    errors: true,
    regions: true,
    actions: true,
    dark: false,
    lang: 'es',
    defaultDepth: 3,
  };
  /** JSON que enseña el visor. */
  train: unknown = NIGHT_TRAIN;
  selectedKey: string | null = null;
  errorPointers = NO_ERRORS;
  regions: JvRegion[] = [];
  /** Plantilla que corresponde a las opciones elegidas. */
  code = '';
  /** Últimos eventos del visor, del más reciente al más antiguo. */
  events: ViewerEvent[] = [];

  private lastEventId = 0;

  constructor() {
    this.refresh();
  }

  setToggle(name: ViewerToggle, active: boolean): void {
    this.options = { ...this.options, [name]: active };
    if (name === 'editable' && !active && this.viewer.editing) this.viewer.cancelEdit();
    this.refresh();
  }

  setLang(lang: string): void {
    this.options = { ...this.options, lang: lang === 'en' ? 'en' : 'es' };
    this.refresh();
  }

  setDepth(depth: string): void {
    this.options = { ...this.options, defaultDepth: Number(depth) };
    this.refresh();
  }

  onKeySelect(pointer: string): void {
    this.selectedKey = pointer;
    this.log('keySelect', pointer);
  }

  /** Guarda el JSON editado: los errores y los tramos se calculan de nuevo. */
  onValueEdit(train: unknown): void {
    this.log('valueEdit', train);
    this.setTrain(train);
  }

  /** Cambia el true/false de la línea en una copia del JSON. */
  onLineAction(event: JvLineActionEvent): void {
    this.log('lineAction', { action: event.action.name, path: event.path, value: event.value });
    if (event.key === null || typeof event.value !== 'boolean') return;
    const train = structuredClone(this.train);
    const parentPointer = event.pointer.slice(0, event.pointer.lastIndexOf('/'));
    const parent = valueAtPointer(train, parentPointer) as Record<string, unknown>;
    parent[event.key] = !event.value;
    this.setTrain(train);
  }

  /** Vuelve al JSON del principio. */
  restore(): void {
    if (this.viewer.editing) this.viewer.cancelEdit();
    this.selectedKey = null;
    this.setTrain(NIGHT_TRAIN);
  }

  log(output: string, payload: unknown): void {
    const event: ViewerEvent = { id: ++this.lastEventId, output, payload: JSON.stringify(payload) };
    this.events = [event, ...this.events].slice(0, MAX_EVENTS);
  }

  trackEvent(_index: number, event: ViewerEvent): number {
    return event.id;
  }

  private setTrain(train: unknown): void {
    this.train = train;
    this.refresh();
  }

  /** Recalcula lo que depende del JSON y de las opciones. */
  private refresh(): void {
    const pointer = restaurantPointer(this.train);
    this.errorPointers = this.options.errors ? overbookedPointers(this.train) : NO_ERRORS;
    this.regions =
      this.options.regions && pointer
        ? [{ pointer, label: 'restaurante.json', title: 'Este bloque viene de restaurante.json' }]
        : [];
    this.code = templateCode(this.options);
  }
}
