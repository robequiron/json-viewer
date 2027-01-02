import {
  AfterViewChecked,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Inject,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
} from "@angular/core";
import { JV_I18N, JV_TEXTS, JV_TEXTS_ES, jvFormat, jvPlural } from "../../i18n/json-viewer.i18n";
import { JvCopyEvent } from "../../models/copy.model";
import { JvDraftLine, JvTextRange } from "../../models/draft.model";
import { JvEditGroup } from "../../models/edit-group.model";
import { JvEditMode } from "../../models/edit-mode.model";
import { JvLineAction, JvLineActionEvent } from "../../models/line-action.model";
import { JvEmittedChange } from "../../models/history.model";
import { JvDropTarget, JvSortDirection } from "../../models/property-move.model";
import { JvRegion } from "../../models/region.model";
import { JvTextError } from "../../models/json-check.model";
import { JvNode } from "../../models/node.model";
import { JvHighlightSegment, JvMatch } from "../../models/search.model";
import { JvSchemaIssue } from "../../models/schema-evaluation.model";
import { JvSchemaField } from "../../models/schema-field.model";
import { JvSchema } from "../../models/schema.model";
import { JvTexts } from "../../models/texts.model";
import { JvTool } from "../../models/tool.model";
import { JsonDraft, textChange } from "../../editing/json-draft";
import { JsonHistory } from "../../editing/json-history";
import { PropertyDrag } from "../../editing/property-drag";
import { isJsonObject, JsonSchemaEvaluator } from "../../schema/json-schema.evaluator";
import { buildSchemaFields, identifierIssues, newArrayItem } from "../../schema/json-schema.fields";
import {
  buildNode,
  changeAtPointer,
  commonPropertyPaths,
  duplicateKeysIssue,
  escapeSegment,
  JV_ROOT_KEY,
  highlightJson,
  isIntegerKey,
  jsonEquals,
  jsonEqualsInOrder,
  jsonSyntaxIssue,
  moveProperty,
  parentPointer,
  parseCssColor,
  pointerLocations,
  readablePath,
  sortProperties,
  splitMatches,
  valueAtPointer,
} from "../../utils/json-viewer.utils";

/** Máximo de acciones propias por línea; las demás se ignoran con un aviso en la consola. */
export const JV_MAX_LINE_ACTIONS = 4;

@Component({
  selector: "jv-json-viewer",
  templateUrl: "./json-viewer.component.html",
  styleUrls: ["./json-viewer.component.scss"],
})
export class JsonViewerComponent implements OnChanges, AfterViewChecked, OnDestroy {
  @Input() value: unknown;
  /** Clave del nodo seleccionado en el árbol: se despliega su camino y se resalta. */
  @Input() selectedKey: string | null = null;
  /**
   * Esquema JSON Schema 2020-12 del JSON. Marca los valores que no lo cumplen y, en la edición visual, decide
   * el control de cada valor.
   */
  @Input() schema?: JvSchema | null;
  /** Punteros (formato "#/...") con errores de validación. */
  @Input() errorPointers: Set<string> = new Set();
  /** Niveles desplegados por defecto (0 = solo la raíz). */
  @Input() defaultDepth = 2;
  /**
   * Niveles de la línea de expansión, arriba a la izquierda: en 0 se contrae todo, cada paso abre un nivel más
   * y, tras el último, «T» lo expande todo. Con 0 niveles no se muestra.
   */
  @Input() expansionLevels = 5;
  /** Muestra los números de línea a la izquierda. */
  @Input() showLineNumbers = true;
  /**
   * Idioma de los textos: "es" (por defecto) o "en". Sin él se usan los del token
   * JV_TEXTS, que la aplicación puede cambiar para todos los visores.
   */
  @Input() lang?: string;
  /**
   * Traducciones propias: un objeto con la forma de i18n/es.json (completo, p. ej. un
   * ru.json cargado por la aplicación) o solo algunos textos: [texts]="{ apply: 'Guardar' }".
   */
  @Input() texts?: Partial<JvTexts>;
  /** Texto cuando no hay datos (por defecto, el del idioma). */
  @Input() emptyText?: string;
  /** Texto de ayuda al pasar el ratón por una clave (por defecto, el del idioma). */
  @Input() keyTitle?: string;
  /** Permite buscar en el JSON, con el botón de arriba a la derecha. */
  @Input() searchable = true;
  /** Permite ir a una línea por su número: Ctrl/⌘ + G con el foco en el visor, o el botón de arriba a la derecha. */
  @Input() lineNavigation = true;
  /** Muestra en cada línea, al pasar el ratón, los botones de copiar (los dos a la vez). */
  @Input() copyable = true;
  /** Botón "Copiar valor" (solo si copyable está activo). */
  @Input() copyValue = true;
  /** Botón "Copiar ruta" (solo si copyable está activo). */
  @Input() copyPath = true;
  /**
   * Acciones propias en cada línea, al pasar el ratón, después de los botones de copiar.
   * Como máximo JV_MAX_LINE_ACTIONS (4); al pulsar una se emite `lineAction`.
   */
  @Input() actions: JvLineAction[] = [];
  /**
   * Tramos que se señalan con fondo gris y una etiqueta en su primera línea (p. ej. lo que viene de otro
   * fichero). Al pulsar la etiqueta se emite `regionSelect`. Se pueden anidar: el fondo se oscurece.
   */
  @Input() regions: JvRegion[] = [];
  // ---- Edición (opcional) ----
  /** Permite pasar a modo edición con edit(). Fuera de él, el visor es siempre de solo lectura. */
  @Input() editable = false;
  /** Muestra arriba a la derecha, si es `editable`, los botones de deshacer y rehacer, y activa sus atajos. */
  @Input() undoable = true;
  /** Permite, en la edición visual, arrastrar una propiedad a otra posición de su mismo objeto. */
  @Input() reorderable = true;
  /** Muestra, en la edición visual, los botones que ordenan alfabéticamente las propiedades de un objeto. */
  @Input() sortable = true;
  /** Cómo se empieza a editar: "visual" (un control en cada valor) o "text". Después se cambia con sus botones. */
  @Input() editMode: JvEditMode = "visual";
  /** Texto del botón Aplicar (por defecto, el del idioma). */
  @Input() applyText?: string;
  /** Texto del botón Cancelar (por defecto, el del idioma). */
  @Input() cancelText?: string;

  /**
   * JSON editado y válido, al pulsar Aplicar, y el que había antes, al deshacer o rehacer en modo lectura.
   * Quien lo use decide qué hacer con él.
   */
  @Output() readonly valueEdit = new EventEmitter<unknown>();
  /** Se emite al entrar (true) o salir (false) del modo edición. */
  @Output() readonly editingChange = new EventEmitter<boolean>();
  /** Al pulsar una clave del JSON, se pide seleccionar ese nodo. */
  @Output() readonly keySelect = new EventEmitter<string>();
  /** Tras copiar un valor o una ruta al portapapeles. */
  @Output() readonly copied = new EventEmitter<JvCopyEvent>();
  /** Al pulsar una acción propia de [actions], con la acción, la ruta, la clave y el valor del nodo. */
  @Output() readonly lineAction = new EventEmitter<JvLineActionEvent>();
  /** Se ha pulsado la etiqueta de un tramo de [regions]. */
  @Output() readonly regionSelect = new EventEmitter<JvRegion>();

  /** Textos en uso: los del idioma, con los cambios de [texts] encima. */
  t: JvTexts;
  /** Árbol de bloques que se pinta. */
  root: JvNode | null = null;
  /** Si está en modo edición. */
  editing = false;
  /** Cómo se está editando. */
  currentEditMode: JvEditMode = "visual";
  /** Texto buscado. */
  query = "";
  /** Nodos que coinciden, en el orden del JSON. */
  matches: JvMatch[] = [];
  /** Posición del resultado actual en `matches` (-1 si no hay). */
  current = -1;
  /** Nodo y tipo recién copiados, para el aviso "Copiado". */
  copiedKey: string | null = null;
  /** [actions] recortadas al máximo permitido. */
  limitedActions: JvLineAction[] = [];
  /** [regions] por puntero, para buscarlos al pintar cada línea. */
  regionByPointer = new Map<string, JvRegion>();
  /** Trozos coloreados del texto en edición, pintados detrás del área de texto. */
  draftSegments: JvHighlightSegment[] = [];
  /** Coincidencias de la búsqueda en el texto en edición. */
  editMatchCount = 0;
  /** Herramienta abierta en la barra de arriba; null si se ven sus botones. */
  openTool: JvTool | null = null;
  /** Línea a la que se ha ido, para resaltarla, o null. */
  targetLine: number | null = null;

  /** Lo escrito en la línea de un valor que no cumple el esquema: el mensaje, por puntero. */
  readonly fieldErrors = new Map<string, string>();

  /** Bloques que el usuario ha abierto o cerrado a mano. */
  private readonly overrides = new Map<string, boolean>();
  /** Coincidencias de la búsqueda por puntero. */
  private readonly matchByPointer = new Map<string, JvMatch>();
  /** Bloques que se abren para enseñar los resultados (sin tocar lo que plegó el usuario). */
  private readonly revealed = new Set<string>();
  /** Niveles abiertos elegidos con la línea de expansión; null si son los de [defaultDepth]. */
  private openDepth: number | null = null;
  /** Bloque seleccionado en la edición visual: el de [selectedKey] o el de la última clave pulsada. */
  private editedKey: string | null = null;
  /** Elementos que se editan a la vez, si `editedKey` es un array de objetos. */
  private editGroup: JvEditGroup | null = null;
  /** JSON que se está editando, hasta que se aplica. */
  private editedValue: unknown;
  /** Cambios de la edición visual sin aplicar. Los de la edición de texto los lleva `draftText`. */
  private readonly editHistory = new JsonHistory();
  /** Cambios aplicados que la aplicación ha aceptado. */
  private readonly appliedHistory = new JsonHistory();
  /** Último cambio emitido que la aplicación aún no ha devuelto en [value]; null si no hay ninguno. */
  private emittedChange: JvEmittedChange | null = null;
  /** Propiedad que se está arrastrando, o null. */
  private drag: PropertyDrag | null = null;
  /** Propiedad movida con el teclado, para devolverle el foco tras pintar. */
  private movedPointer: string | null = null;
  /** Comprueba el JSON con [schema]; null si no hay esquema. */
  private schemaEvaluator: JsonSchemaEvaluator | null = null;
  /** Lo que dice el esquema de cada valor, por puntero. */
  private schemaFields = new Map<string, JvSchemaField>();
  /** Errores del esquema en el JSON mostrado. */
  private schemaIssues: JvSchemaIssue[] = [];
  /** Los mismos errores ya traducidos, por puntero. */
  private schemaErrors = new Map<string, string>();
  /** Lo que no cumple el esquema en el texto en edición, o null. Solo avisa: se puede aplicar igual. */
  private draftSchemaIssue: JvTextError | null = null;
  /** Error del texto (sintaxis o clave repetida), o null si es válido. */
  private draftIssue: JvTextError | null = null;
  /** Trozos coloreados del texto en edición completo, también lo contraído. */
  private fullSegments: JvHighlightSegment[] = [];
  /** Texto en edición, con sus bloques contraídos y su historial de deshacer. */
  private draftText = new JsonDraft();
  /** Selección del área de texto antes del cambio que se está haciendo. */
  private selectionBeforeInput: JvTextRange | null = null;
  /** Hay que desplazarse a la línea del cursor del texto en edición tras pintar. */
  private scrollToCaret = false;
  /** Hay que desplazarse al bloque seleccionado tras pintar. */
  private scrollPending = false;
  /** Puntero del resultado de búsqueda al que desplazarse tras pintar. */
  private scrollTo: string | null = null;
  /** Hay que desplazarse a la coincidencia actual del texto en edición tras pintar. */
  private scrollToEditMatch = false;
  /** Hay que desplazarse a `targetLine` tras pintar. */
  private scrollToTargetLine = false;
  private copiedTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly host: ElementRef<HTMLElement>,
    @Inject(JV_TEXTS) private readonly defaultTexts: JvTexts,
    private readonly changeDetector: ChangeDetectorRef,
  ) {
    this.t = { ...JV_TEXTS_ES, ...defaultTexts };
  }

  /** Texto completo que se está editando, también con lo contraído. */
  get draft(): string {
    return this.draftText.text;
  }

  /** Texto del área: el que se está editando, con «…» en lugar de lo contraído. */
  get visibleDraft(): string {
    return this.draftText.visibleText;
  }

  /** Líneas que se ven del texto en edición. */
  get draftLines(): JvDraftLine[] {
    return this.draftText.lines;
  }

  /** Si se está editando con un control en cada valor. */
  get isVisualEditing(): boolean {
    return this.editing && this.currentEditMode === "visual";
  }

  /** Si se está editando el JSON como texto. */
  get isTextEditing(): boolean {
    return this.editing && this.currentEditMode === "text";
  }

  /** JSON que se ve: el de la aplicación o, al editar, el que tiene los cambios sin aplicar. */
  get shownValue(): unknown {
    return this.editing ? this.editedValue : this.value;
  }

  /** Mensaje de lo que impide aplicar la edición (error del texto o valor mal escrito), o null. */
  get draftError(): string | null {
    if (this.isVisualEditing) return [...this.fieldErrors.values()][0] ?? null;
    return this.draftIssue?.message ?? null;
  }

  /** Aviso de lo que no cumple el esquema en el texto en edición, o null. No impide aplicarlo. */
  get draftWarning(): string | null {
    return this.draftSchemaIssue?.message ?? null;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["actions"]) {
      const actions = this.actions ?? [];
      if (actions.length > JV_MAX_LINE_ACTIONS) {
        console.warn(
          `[json-viewer] Se han configurado ${actions.length} acciones y el máximo es ${JV_MAX_LINE_ACTIONS}. ` +
            `Solo se muestran las ${JV_MAX_LINE_ACTIONS} primeras.`,
          actions,
        );
      }
      this.limitedActions = actions.slice(0, JV_MAX_LINE_ACTIONS);
    }
    if (changes["regions"]) {
      this.regionByPointer = new Map((this.regions ?? []).map((region) => [region.pointer, region]));
    }
    if (changes["lang"] || changes["texts"]) {
      const base = (this.lang && JV_I18N[this.lang]) || this.defaultTexts;
      // El español, debajo: cubre los textos que falten en una traducción propia
      this.t = { ...JV_TEXTS_ES, ...base, ...(this.texts ?? {}) };
    }
    if (changes["schema"]) {
      this.schemaEvaluator = this.schema == null ? null : new JsonSchemaEvaluator(this.schema);
    }
    if (changes["defaultDepth"]) this.openDepth = null;
    if (changes["value"]) this.recordValueChange(changes["value"].previousValue);
    // Un JSON nuevo no cambia el que se está editando: se ve al salir de la edición
    const isNewValue = !!changes["value"] && !this.editing;
    if (isNewValue) {
      // La línea resaltada puede ser otra en el JSON nuevo
      this.targetLine = null;
      this.refreshTree(changes["value"].previousValue);
    } else if (changes["schema"]) {
      this.applySchema();
      this.refreshEditGroup();
      this.forgetFieldErrors(this.shownValue);
    }
    if (changes["schema"] || changes["lang"] || changes["texts"]) {
      this.translateSchemaIssues();
      // El error o el aviso que se está mostrando, con el idioma o el esquema nuevos
      if (this.editing) this.checkDraft();
    }
    if (changes["selectedKey"]) {
      this.editedKey = this.selectedKey;
      this.refreshEditGroup();
    }
    if (changes["selectedKey"] && this.selectedKey) {
      this.revealPath(this.selectedKey);
      this.scrollPending = true;
    }
  }

  ngAfterViewChecked(): void {
    if (this.scrollToEditMatch) {
      this.scrollToEditMatch = false;
      this.revealEditMatch();
    }
    if (this.scrollToTargetLine) {
      this.scrollToTargetLine = false;
      this.revealTargetLine();
    }
    if (this.scrollToCaret) {
      this.scrollToCaret = false;
      this.revealCaret();
    }
    if (this.movedPointer !== null) {
      const handle = `[data-pointer="${CSS.escape(this.movedPointer)}"] > .jv__line .jv__grip`;
      this.movedPointer = null;
      this.host.nativeElement.querySelector<HTMLElement>(handle)?.focus();
    }
    let pointer: string | null = null;
    let isMatch = false;
    if (this.scrollTo) {
      pointer = this.scrollTo;
      isMatch = true;
      this.scrollTo = null;
    } else if (this.scrollPending && this.selectedKey) {
      pointer = this.selectedKey;
      this.scrollPending = false;
    }
    if (!pointer) return;
    // De un resultado, solo su línea: su margen la deja a la vista bajo la barra
    const selector = `[data-pointer="${CSS.escape(pointer)}"]${isMatch ? " > .jv__line" : ""}`;
    this.host.nativeElement
      .querySelector(selector)
      ?.scrollIntoView({ block: "nearest" });
  }

  ngOnDestroy(): void {
    this.drag?.stop();
  }

  /** Vuelve a montar el árbol con el JSON que se ve. `previousValue` es el que se veía antes. */
  private refreshTree(previousValue: unknown): void {
    const value = this.shownValue;
    this.applySchema();
    this.forgetFieldErrors(previousValue);
    this.translateSchemaIssues();
    this.refreshEditGroup();
    this.root = value === undefined ? null : buildNode(value, JV_ROOT_KEY, null, null, 0, true, { next: 1 });
    // Los resultados se recalculan con el JSON nuevo
    if (this.query) this.runSearch(false);
  }

  // ---- Búsqueda ----

  /** Busca un texto en las claves y en los valores (sin distinguir mayúsculas). */
  search(query: string): void {
    this.changeDetector.markForCheck();
    this.query = query;
    // También si busca la aplicación, para que se vean los resultados
    if (query) this.openTool = "search";
    if (this.isTextEditing) {
      this.current = 0;
      this.refreshHighlight();
      this.unfoldCurrentMatch();
      this.scrollToEditMatch = this.current >= 0;
    } else {
      this.runSearch(true);
    }
  }

  /** Número de coincidencias: en el árbol (lectura) o en el texto (edición). */
  get matchCount(): number {
    return this.isTextEditing ? this.editMatchCount : this.matches.length;
  }

  /** Pasa al resultado siguiente (o al anterior con -1), dando la vuelta al final. */
  goToMatch(step: 1 | -1): void {
    const count = this.matchCount;
    if (!count) return;
    this.changeDetector.markForCheck();
    this.current = (this.current + step + count) % count;
    if (this.isTextEditing) {
      this.refreshHighlight();
      this.unfoldCurrentMatch();
      this.scrollToEditMatch = true;
    } else {
      this.scrollTo = this.matches[this.current].node.pointer;
    }
  }

  /** Enter: siguiente; Mayús + Enter: anterior; Esc: cierra el buscador. */
  onSearchKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      this.goToMatch(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.closeTool();
    }
  }

  matchOf(node: JvNode): JvMatch | undefined {
    return this.matchByPointer.get(node.pointer);
  }

  isCurrentMatch(node: JvNode): boolean {
    return this.current >= 0 && this.matches[this.current]?.node === node;
  }

  /** "2 de 5", "Sin coincidencias" o nada si no se busca. */
  get matchStatus(): string {
    if (!this.query) return "";
    if (!this.matchCount) return this.t.noMatches;
    return jvFormat(this.t.matchCount, { current: this.current + 1, count: this.matchCount });
  }

  trackPart(index: number): number {
    return index;
  }

  private runSearch(jumpToFirst: boolean): void {
    this.matches = [];
    this.matchByPointer.clear();
    this.revealed.clear();
    const query = this.query.trim();
    if (query && this.root) {
      const visit = (node: JvNode): void => {
        const keyParts =
          node.name !== null && node.name.toLowerCase().includes(query.toLowerCase())
            ? splitMatches(node.name, query)
            : null;
        const valueParts =
          node.kind === "primitive" && node.display.toLowerCase().includes(query.toLowerCase())
            ? splitMatches(node.display, query)
            : null;
        if (keyParts || valueParts) {
          const match: JvMatch = { node, keyParts, valueParts };
          this.matches.push(match);
          this.matchByPointer.set(node.pointer, match);
          this.revealAncestors(node.pointer);
        }
        node.children.forEach(visit);
      };
      visit(this.root);
    }
    const previous = this.current;
    this.current = this.matches.length
      ? jumpToFirst ? 0 : Math.min(Math.max(previous, 0), this.matches.length - 1)
      : -1;
    if (jumpToFirst && this.current >= 0) {
      this.scrollTo = this.matches[0].node.pointer;
    }
  }

  /** Vuelve a colorear el texto en edición y a contar sus coincidencias. */
  private refreshHighlight(): void {
    let result = highlightJson(this.draft, this.query, this.current);
    const lastIndex = result.matchCount - 1;
    if (this.current > lastIndex) {
      this.current = lastIndex;
      result = highlightJson(this.draft, this.query, this.current);
    }
    if (this.current < 0 && result.matchCount) {
      this.current = 0;
      result = highlightJson(this.draft, this.query, this.current);
    }
    this.fullSegments = result.segments;
    this.draftSegments = this.draftText.visibleSegments(result.segments);
    this.editMatchCount = result.matchCount;
  }

  /** Expande lo que oculte la coincidencia actual del texto en edición. */
  private unfoldCurrentMatch(): void {
    let start = 0;
    for (const segment of this.fullSegments) {
      const end = start + segment.text.length;
      if (segment.current) {
        this.changeFolds(() => this.draftText.reveal({ start, end }));
        return;
      }
      start = end;
    }
  }

  /** Desplaza hasta la coincidencia actual del texto en edición. */
  private revealEditMatch(): void {
    const host = this.host.nativeElement;
    const mark = host.querySelector<HTMLElement>(".jv-edit__highlight .jv__mark--current");
    const highlight = host.querySelector<HTMLElement>(".jv-edit__highlight");
    const area = host.querySelector<HTMLTextAreaElement>(".jv-edit__area");
    if (!mark || !highlight || !area) return;
    // Horizontal: dentro del área de texto; vertical: en el contenedor con scroll de la página
    const markLeft = mark.offsetLeft;
    if (markLeft < area.scrollLeft || markLeft + mark.offsetWidth > area.scrollLeft + area.clientWidth) {
      area.scrollLeft = Math.max(0, markLeft - area.clientWidth / 3);
    }
    this.syncHighlightScroll(area, highlight);
    mark.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.syncHighlightScroll(area, highlight);
  }

  private revealAncestors(pointer: string): void {
    let current = pointer;
    while (current !== JV_ROOT_KEY) {
      current = current.slice(0, current.lastIndexOf("/")) || JV_ROOT_KEY;
      this.revealed.add(current);
    }
  }

  // ---- Barra de arriba: buscar e ir a una línea ----

  /** Herramienta que se ve: la abierta, si no se ha desactivado. */
  get visibleTool(): JvTool | null {
    const isEnabled = this.openTool === "search" ? this.searchable : this.lineNavigation;
    return isEnabled ? this.openTool : null;
  }

  /** Abre el buscador en lugar de los botones. */
  openSearch(): void {
    if (this.searchable) this.showTool("search");
  }

  /** Pide el número de línea al que ir, en lugar de los botones. Si había una búsqueda, se borra. */
  openLineRequest(): void {
    if (!this.lineNavigation) return;
    if (this.query) this.search("");
    this.showTool("line");
  }

  /** Cierra la herramienta abierta, borra la búsqueda y devuelve el foco al JSON. */
  closeTool(): void {
    this.changeDetector.markForCheck();
    if (this.query) this.search("");
    this.openTool = null;
    this.host.nativeElement.querySelector<HTMLElement>(".jv, .jv-edit__area")?.focus({ preventScroll: true });
  }

  private showTool(tool: JvTool): void {
    if (!this.lineCount) return;
    this.openTool = tool;
    // Se pinta ya para poder darle el foco
    this.changeDetector.detectChanges();
    this.host.nativeElement.querySelector<HTMLInputElement>(".jv-tools__input")?.select();
  }

  // ---- Ir a una línea ----

  /** Número de líneas del JSON completo (lectura) o del texto (edición); 0 si no hay datos. */
  get lineCount(): number {
    return this.isTextEditing ? this.draftText.lineCount : this.root?.closeLine ?? 0;
  }

  /** "Línea, del 1 al 57". */
  get lineRequestLabel(): string {
    return jvFormat(this.t.lineRange ?? "", { count: this.lineCount });
  }

  /**
   * Ctrl/⌘ + G y, en la edición visual, Ctrl/⌘ + Enter y Esc. Solo llega aquí con el foco dentro del visor:
   * fuera, siguen siendo los atajos del navegador.
   */
  @HostListener("keydown", ["$event"])
  onViewerKeydown(event: KeyboardEvent): void {
    if (this.isVisualEditing) this.onVisualKeydown(event);
    this.onHistoryKeydown(event);
    const isShortcut =
      (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "g";
    if (!isShortcut || !this.lineNavigation || !this.lineCount) return;
    event.preventDefault();
    this.openLineRequest();
  }

  /** Ctrl/⌘ + Enter aplica y Esc cancela, si no lo ha usado ya el control que tiene el foco. */
  private onVisualKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      this.applyEdit();
    } else if (event.key === "Escape" && !event.defaultPrevented) {
      // En una lista o en un color, Esc cierra su ventana
      const target = event.target as HTMLElement;
      if (!target.matches("select, input[type=color]")) this.cancelEdit();
    }
  }

  /** Va a la línea escrita y cierra la petición. Si no se ha escrito un número, no hace nada. */
  confirmLineRequest(input: HTMLInputElement): void {
    if (input.value === "") return;
    this.goToLine(Number(input.value));
    this.closeTool();
  }

  /** Enter va a la línea y Esc cierra. */
  onLineRequestKeydown(event: KeyboardEvent, input: HTMLInputElement): void {
    if (event.key === "Enter") {
      // Sin esto, Enter enviaría el formulario que contenga al visor
      event.preventDefault();
      this.confirmLineRequest(input);
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.closeTool();
    }
  }

  /**
   * Va a una línea y la resalta. En lectura abre los bloques plegados que la contienen; en edición, también, y pone
   * el cursor al principio de la línea. Un número fuera del JSON va a la primera o a la última línea.
   */
  goToLine(line: number): void {
    if (!this.lineCount || Number.isNaN(line)) return;
    this.changeDetector.markForCheck();
    const targetLine = Math.min(Math.max(Math.trunc(line), 1), this.lineCount);
    if (this.isTextEditing) {
      this.moveCaretToLine(targetLine);
    } else {
      this.expandToLine(targetLine);
    }
    this.targetLine = targetLine;
    this.scrollToTargetLine = true;
  }

  /** Abre los bloques que contienen una línea entre su apertura y su cierre. */
  private expandToLine(line: number): void {
    let container: JvNode | undefined = this.root ?? undefined;
    while (container && container.line < line) {
      this.overrides.set(container.pointer, true);
      container = container.children.find((child) => child.line <= line && line <= child.closeLine);
    }
  }

  private moveCaretToLine(line: number): void {
    const start = this.draftText.lineStart(line);
    // Con el salto de línea anterior, que es lo que oculta un bloque contraído
    this.changeFolds(() => this.draftText.reveal({ start: Math.max(0, start - 1), end: start }));
    this.editArea?.focus({ preventScroll: true });
    this.selectDraft({ start, end: start });
  }

  /** Desplaza hasta `targetLine`. */
  private revealTargetLine(): void {
    const host = this.host.nativeElement;
    const area = host.querySelector<HTMLTextAreaElement>(".jv-edit__area");
    const highlight = host.querySelector<HTMLElement>(".jv-edit__highlight");
    const line = host.querySelector<HTMLElement>(".jv__line--target, .jv-edit__target");
    if (area && highlight && line) {
      // El área de texto tiene su propio desplazamiento si se ha hecho más pequeña
      const isVisible =
        line.offsetTop >= area.scrollTop &&
        line.offsetTop + line.offsetHeight <= area.scrollTop + area.clientHeight;
      if (!isVisible) area.scrollTop = line.offsetTop - area.clientHeight / 2;
      area.scrollLeft = 0;
      this.syncHighlightScroll(area, highlight);
    }
    line?.scrollIntoView({ block: "nearest" });
  }

  // ---- Tramos ([regions]) ----

  /** Tramo de [regions] que empieza en ese nodo, o undefined. */
  regionOf(node: JvNode): JvRegion | undefined {
    return this.regionByPointer.get(node.pointer);
  }

  /** Pulsación de la etiqueta de un tramo. */
  selectRegion(region: JvRegion, event: MouseEvent): void {
    event.stopPropagation();
    this.regionSelect.emit(region);
  }

  // ---- Esquema ([schema]) ----

  /** Lo que dice el esquema de ese valor, o undefined si no dice nada. */
  fieldOf(node: JvNode): JvSchemaField | undefined {
    return this.schemaFields.get(node.pointer);
  }

  /** Errores del esquema en ese valor, para la ayuda de su línea; null si no hay. */
  schemaErrorOf(node: JvNode): string | null {
    return this.schemaErrors.get(node.pointer) ?? null;
  }

  /** Ancho de las casillas de número y texto: el de su valor, con unos límites. */
  fieldWidth(field: JvSchemaField): number {
    return Math.min(Math.max(field.text.length, 3), 48) + (field.control === "number" ? 4 : 0.5);
  }

  /** Se ha elegido uno de los valores posibles. */
  chooseOption(node: JvNode, field: JvSchemaField, select: HTMLSelectElement): void {
    const option = field.options[Number(select.value)];
    // Lo cambia el visor al pintar el JSON nuevo
    select.value = String(field.selectedIndex);
    if (option) this.changeNodeValue(node, option.value);
  }

  /** Se ha pulsado la casilla de un booleano. */
  toggleBoolean(node: JvNode, field: JvSchemaField, checkbox: HTMLInputElement): void {
    const { checked } = checkbox;
    checkbox.checked = !checked;
    this.changeNodeValue(node, checked);
  }

  /** Se ha elegido un color: se guarda como #rrggbb, con la opacidad que tuviera. */
  chooseColor(node: JvNode, field: JvSchemaField, picker: HTMLInputElement): void {
    const chosenColor = picker.value;
    picker.value = field.hexColor;
    const alpha = (field.color && parseCssColor(field.color)?.alpha) || "";
    this.changeNodeValue(node, chosenColor + alpha);
  }

  /** Se ha escrito un número o un texto. Si no cumple el esquema se enseña el error y no se cambia. */
  commitText(node: JvNode, field: JvSchemaField, input: HTMLInputElement): void {
    if (!input.validity.badInput && input.value === field.text) {
      this.fieldErrors.delete(node.pointer);
      return;
    }
    const error = this.fieldInputError(field, input);
    if (error) {
      this.fieldErrors.set(node.pointer, error);
      return;
    }
    this.fieldErrors.delete(node.pointer);
    const value = this.fieldInputValue(field, input);
    input.value = field.text;
    this.changeNodeValue(node, value);
  }

  /** Al corregir un valor, su error se quita mientras se escribe, para poder aplicar sin salir antes del campo. */
  onFieldInput(node: JvNode, field: JvSchemaField, input: HTMLInputElement): void {
    if (this.fieldErrors.has(node.pointer) && !this.fieldInputError(field, input)) this.fieldErrors.delete(node.pointer);
  }

  private fieldInputValue(field: JvSchemaField, input: HTMLInputElement): unknown {
    if (field.control === "text") return input.value;
    return input.value === "" ? null : Number(input.value);
  }

  /** Por qué no se puede guardar lo escrito, o null si se puede. */
  private fieldInputError(field: JvSchemaField, input: HTMLInputElement): string | null {
    const value = this.fieldInputValue(field, input);
    const [issue] = this.schemaEvaluator?.issuesOf(field.schemas, value) ?? [];
    if (issue) return this.issueMessage(issue);
    const isNumber = !input.validity.badInput && (value !== null || field.acceptsNull);
    return isNumber ? null : this.issueMessage({ pointer: "", text: "schemaType", params: { types: "number" } });
  }

  /** Enter guarda lo escrito y Esc lo deshace; si no hay nada que deshacer, Esc cancela la edición. */
  onFieldKeydown(event: KeyboardEvent, node: JvNode, field: JvSchemaField): void {
    const input = event.target as HTMLInputElement;
    const isUnchanged = input.value === field.text && !input.validity.badInput && !this.fieldErrors.has(node.pointer);
    if ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase()) && !isUnchanged) {
      // Mientras se escribe, deshacer es el de la casilla y no el del visor
      event.stopPropagation();
    } else if (event.key === "Enter") {
      // Sin esto, Enter enviaría el formulario que contenga al visor
      event.preventDefault();
      this.commitText(node, field, input);
    } else if (event.key === "Escape") {
      if (isUnchanged) return;
      event.preventDefault();
      input.value = field.text;
      this.fieldErrors.delete(node.pointer);
    }
  }

  /** Añade al final del array un elemento nuevo, con los valores iniciales de su esquema. */
  addItem(node: JvNode, field: JvSchemaField): void {
    const items = valueAtPointer(this.shownValue, node.pointer);
    if (!this.schemaEvaluator || !Array.isArray(items)) return;
    const item = newArrayItem(this.schemaEvaluator, field.schemas, items);
    if (item === undefined) return;
    this.overrides.set(node.pointer, true);
    this.changeNodeValue(node, [...items, item]);
  }

  /** Quita un elemento de su array. */
  removeItem(node: JvNode): void {
    this.changeEditedValue(
      changeAtPointer(this.shownValue, parentPointer(node.pointer) ?? JV_ROOT_KEY, (items) =>
        (items as unknown[]).filter((_item, index) => index !== node.index),
      ),
    );
  }

  private changeNodeValue(node: JvNode, value: unknown): void {
    if (jsonEquals(valueAtPointer(this.shownValue, node.pointer), value)) return;
    const pointers = this.groupPointers(node.pointer);
    this.changeEditedValue(
      pointers.reduce((changed, pointer) => changeAtPointer(changed, pointer, () => value), this.shownValue),
    );
  }

  // ---- Orden de las propiedades ----

  /** Si hay que enseñar los botones de ordenar. */
  get canShowSort(): boolean {
    return this.sortable && this.isVisualEditing;
  }

  /** Objeto que ordenan los botones: el que contiene la propiedad seleccionada o, sin ninguna, la raíz; o null. */
  get sortedPointer(): string | null {
    if (!this.isVisualEditing) return null;
    const isSelectedKey = this.editedKey !== null && valueAtPointer(this.editedValue, this.editedKey) !== undefined;
    const pointer = (isSelectedKey && parentPointer(this.editedKey!)) || JV_ROOT_KEY;
    const level = valueAtPointer(this.editedValue, pointer);
    return isJsonObject(level) && Object.keys(level).length > 1 ? pointer : null;
  }

  /** Ayuda de un botón de ordenar, con el objeto que ordena. */
  sortTitle(direction: JvSortDirection): string {
    const label = (direction === "asc" ? this.t.sortAscending : this.t.sortDescending) ?? "";
    const pointer = this.sortedPointer;
    return pointer === null || pointer === JV_ROOT_KEY ? label : `${label}: ${readablePath(this.editedValue, pointer)}`;
  }

  /**
   * Ordena alfabéticamente, en la edición visual, las propiedades del nivel de la seleccionada (sin ninguna, las
   * de la raíz). No cambia el orden dentro de cada una.
   */
  sortLevel(direction: JvSortDirection): void {
    if (this.sortedPointer !== null) this.changeOrder(this.sortedPointer, (level) => sortProperties(level, direction));
  }

  /**
   * Mueve una propiedad, en la edición visual, a otra posición de su objeto (desde 0). Las claves que son un
   * número entero van siempre las primeras y no se mueven.
   */
  moveKey(pointer: string, position: number): void {
    const parent = parentPointer(pointer);
    if (parent === null || !this.isVisualEditing || !isJsonObject(valueAtPointer(this.editedValue, parent))) return;
    this.changeOrder(parent, (level) => {
      const key = Object.keys(level).find((name) => `${parent}/${escapeSegment(name)}` === pointer);
      return key === undefined ? level : moveProperty(level, key, Math.max(position, 0));
    });
  }

  /** Si esa propiedad se puede arrastrar. Con un array de objetos seleccionado, las de sus elementos no. */
  canMove(node: JvNode): boolean {
    return (
      this.reorderable &&
      this.isVisualEditing &&
      node.name !== null &&
      !isIntegerKey(node.name) &&
      this.groupPath(node.pointer) === null
    );
  }

  /** Se ha pulsado el asa o la clave de una propiedad. Con el dedo, solo cuenta el asa: la clave desplaza el JSON. */
  startDrag(event: PointerEvent, node: JvNode, isHandle: boolean): void {
    if (event.button !== 0 || !this.canMove(node) || (!isHandle && event.pointerType === "touch")) return;
    this.drag?.stop();
    this.drag = new PropertyDrag({
      event,
      pointer: node.pointer,
      firstPosition: this.levelKeys(node.pointer).filter(isIntegerKey).length,
      onChange: () => this.changeDetector.markForCheck(),
      onDrop: (position) => this.moveKey(node.pointer, position),
    });
  }

  /** Flechas arriba y abajo en el asa: mueven la propiedad una posición. */
  onGripKeydown(event: KeyboardEvent, node: JvNode): void {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    const position = this.levelKeys(node.pointer).indexOf(node.name ?? "") + step;
    if (position < 0) return;
    this.moveKey(node.pointer, position);
    this.movedPointer = node.pointer;
  }

  /** Si se está arrastrando alguna propiedad. */
  get isDragging(): boolean {
    return !!this.drag?.isActive;
  }

  isDragged(node: JvNode): boolean {
    return this.isDragging && this.drag?.pointer === node.pointer;
  }

  /** Dónde se soltaría la propiedad, si es junto a ese bloque; si no, null. */
  dropTargetAt(node: JvNode): JvDropTarget | null {
    const target = this.drag?.target ?? null;
    return target?.pointer === node.pointer ? target : null;
  }

  /** Distancia a la izquierda de la línea que marca dónde se soltaría. */
  get dropIndent(): number {
    return this.drag?.indent ?? 0;
  }

  /** Claves del objeto que contiene una propiedad. */
  private levelKeys(pointer: string): string[] {
    const level = valueAtPointer(this.shownValue, parentPointer(pointer) ?? JV_ROOT_KEY);
    return isJsonObject(level) ? Object.keys(level) : [];
  }

  private changeOrder(pointer: string, change: (level: Record<string, unknown>) => Record<string, unknown>): void {
    this.changeDetector.markForCheck();
    const value = changeAtPointer(this.shownValue, pointer, (level) => change(level as Record<string, unknown>));
    if (!jsonEqualsInOrder(value, this.shownValue)) this.changeEditedValue(value);
  }

  // ---- Edición de los elementos de un array a la vez ----

  /**
   * Pulsación de una clave. En la edición visual, si es la de un array de objetos, sus elementos se editan a la
   * vez hasta que se pulsa otra clave o la misma.
   */
  selectKey(node: JvNode): void {
    if (this.isVisualEditing) {
      this.editedKey = this.editGroup?.pointer === node.pointer ? null : node.pointer;
      this.refreshEditGroup();
    }
    this.keySelect.emit(node.pointer);
  }

  /** Si ese valor no se puede cambiar en todos los elementos a la vez: no es común o es un identificador. */
  isLocked(node: JvNode): boolean {
    const path = this.groupPath(node.pointer);
    return !!path && !this.editGroup?.commonPaths.has(path);
  }

  /** Por qué no se puede cambiar ese valor en todos los elementos a la vez, o null si se puede. */
  lockedReason(node: JvNode): string | null {
    if (!this.isLocked(node)) return null;
    return (this.fieldOf(node)?.isIdentifier ? this.t.identifierLocked : this.t.groupLocked) ?? null;
  }

  /** Aviso de que se editan varios elementos a la vez, o null. */
  get editGroupNotice(): string | null {
    if (!this.editGroup) return null;
    const { pointer, count } = this.editGroup;
    return jvFormat(this.t.groupEditing ?? "", { count, path: readablePath(this.shownValue, pointer) });
  }

  private refreshEditGroup(): void {
    this.editGroup = null;
    if (!this.isVisualEditing || this.editedKey === null) return;
    const items = valueAtPointer(this.shownValue, this.editedKey);
    if (!Array.isArray(items) || items.length < 2 || !items.every(isJsonObject)) return;
    this.editGroup = {
      pointer: this.editedKey,
      count: items.length,
      commonPaths: new Set(commonPropertyPaths(items as Record<string, unknown>[])),
    };
    for (const [pointer, field] of this.schemaFields) {
      if (field.isIdentifier) this.editGroup.commonPaths.delete(this.groupPath(pointer) ?? "");
    }
  }

  /** Ruta de un valor desde su elemento ("" es el propio elemento), o null si no está en el array seleccionado. */
  private groupPath(pointer: string): string | null {
    const prefix = this.editGroup ? `${this.editGroup.pointer}/` : null;
    if (prefix === null || !pointer.startsWith(prefix)) return null;
    const itemPath = pointer.slice(prefix.length);
    const pathStart = itemPath.indexOf("/");
    return pathStart < 0 ? "" : itemPath.slice(pathStart);
  }

  /** Punteros que cambian con el de un valor: el suyo o, si es común, el de todos los elementos. */
  private groupPointers(pointer: string): string[] {
    const path = this.groupPath(pointer);
    if (!this.editGroup || !path) return [pointer];
    const { pointer: arrayPointer, count } = this.editGroup;
    return Array.from({ length: count }, (_item, index) => `${arrayPointer}/${index}${path}`);
  }

  /** Guarda un cambio de la edición visual. La aplicación no lo recibe hasta que se aplica. */
  private changeEditedValue(value: unknown): void {
    if (!this.isVisualEditing) return;
    this.editHistory.add(this.editedValue);
    this.showEditedValue(value);
  }

  private showEditedValue(value: unknown): void {
    const previousValue = this.editedValue;
    this.editedValue = value;
    this.targetLine = null;
    this.refreshTree(previousValue);
    this.checkDraft();
  }

  /** Comprueba el JSON con el esquema y prepara los controles de cada línea. */
  private applySchema(): void {
    this.schemaIssues = [];
    this.schemaFields = new Map();
    const value = this.shownValue;
    if (value === undefined || (!this.schemaEvaluator && !this.isVisualEditing)) return;
    // Sin esquema, cada valor se edita según el tipo que tiene
    const evaluator = this.schemaEvaluator ?? new JsonSchemaEvaluator(true);
    const { issues, records } = evaluator.evaluateRoot(value);
    const valueAt = (pointer: string): unknown => valueAtPointer(value, pointer);
    this.schemaIssues = [...issues, ...identifierIssues(evaluator, records, valueAt)];
    this.schemaFields = buildSchemaFields(evaluator, records, valueAt, this.isVisualEditing);
  }

  private translateSchemaIssues(): void {
    this.schemaErrors = new Map();
    for (const issue of this.schemaIssues) {
      const previous = this.schemaErrors.get(issue.pointer);
      const message = this.issueMessage(issue);
      if (previous?.split(" · ").includes(message)) continue;
      this.schemaErrors.set(issue.pointer, previous ? `${previous} · ${message}` : message);
    }
  }

  private issueMessage(issue: JvSchemaIssue): string {
    return jvFormat(this.t[issue.text] ?? "", issue.params);
  }

  /** Olvida los errores de lo escrito en los valores que han cambiado. */
  private forgetFieldErrors(previousValue: unknown): void {
    for (const pointer of [...this.fieldErrors.keys()]) {
      const isSame =
        this.schemaFields.has(pointer) &&
        jsonEquals(valueAtPointer(previousValue, pointer), valueAtPointer(this.shownValue, pointer));
      if (!isSame) this.fieldErrors.delete(pointer);
    }
  }

  // ---- Acciones propias ----

  /**
   * Acciones de [actions] que se muestran en esa línea (respeta el máximo, `kinds`, `keys` y `showOnRoot`).
   * Al editar no hay: podrían cambiar el JSON de la aplicación mientras se edita el del visor.
   */
  actionsFor(node: JvNode): JvLineAction[] {
    if (this.editing) return [];
    return this.limitedActions.filter(
      (action) =>
        (action.showOnRoot || node.depth > 0) &&
        (!action.kinds || action.kinds.includes(node.kind)) &&
        (!action.keys || (node.name !== null && action.keys.includes(node.name))),
    );
  }

  /** Pulsación de una acción propia: emite `lineAction` con los datos del nodo. */
  runLineAction(action: JvLineAction, node: JvNode, event: MouseEvent): void {
    event.stopPropagation();
    this.lineAction.emit({
      action,
      pointer: node.pointer,
      path: readablePath(this.shownValue, node.pointer),
      key: node.name,
      value: valueAtPointer(this.shownValue, node.pointer),
    });
  }

  trackAction(_index: number, action: JvLineAction): string {
    return action.name;
  }

  // ---- Copiar ----

  /** Copia el valor del nodo: un texto tal cual; lo demás, como JSON formateado. */
  copyNodeValue(node: JvNode): void {
    const value = valueAtPointer(this.shownValue, node.pointer);
    const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
    this.copy(node, "value", text);
  }

  /** Copia la ruta del nodo: config.columns[0].name */
  copyNodePath(node: JvNode): void {
    this.copy(node, "path", readablePath(this.shownValue, node.pointer));
  }

  isCopied(node: JvNode, kind: "value" | "path"): boolean {
    return this.copiedKey === `${kind}:${node.pointer}`;
  }

  private copy(node: JvNode, kind: "value" | "path", text: string): void {
    const done = (): void => {
      this.showCopied(`${kind}:${node.pointer}`);
      clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.showCopied(null), 1500);
      this.copied.emit({ pointer: node.pointer, kind, text });
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => this.copyFallback(text) && done());
    } else if (this.copyFallback(text)) {
      done();
    }
  }

  /** Pone o quita el aviso «Copiado». Llega fuera de un evento de la plantilla: hay que pedir que se pinte. */
  private showCopied(copiedKey: string | null): void {
    this.copiedKey = copiedKey;
    this.changeDetector.markForCheck();
  }

  /** Copia sin la API del portapapeles (http sin https, navegadores antiguos). */
  private copyFallback(text: string): boolean {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }

  /** Pasa a modo edición con el JSON actual, en la forma de [editMode] o en la indicada. */
  edit(mode: JvEditMode = this.editMode): void {
    if (!this.editable || this.editing) return;
    this.editedValue = this.value ?? null;
    this.draftText = new JsonDraft(this.editedText());
    this.editHistory.clear();
    this.fieldErrors.clear();
    this.editedKey = this.selectedKey;
    this.setEditing(true);
    this.showEditMode(mode);
  }

  /** Cambia entre la edición visual y la de texto sin perder los cambios. No lo hace si hay algún error. */
  changeEditMode(mode: JvEditMode): void {
    if (!this.editing || mode === this.currentEditMode || this.draftError) return;
    if (mode === "visual") {
      const value: unknown = JSON.parse(this.draft);
      // Como un cambio más, para poder deshacerlo
      if (!jsonEqualsInOrder(value, this.editedValue)) this.editHistory.add(this.editedValue);
      this.editedValue = value;
    } else if (!jsonEqualsInOrder(JSON.parse(this.draft), this.editedValue)) {
      // Como un cambio más del texto, para poder deshacerlo
      const text = this.editedText();
      const change = textChange(this.draft, text, text.length);
      const end = change.start + change.removed.length;
      this.draftText.replace({ start: change.start, end }, change.inserted, { start: change.start, end });
    }
    this.showEditMode(mode);
  }

  /** Sale del modo edición sin aplicar los cambios. */
  cancelEdit(): void {
    if (this.editing) this.leaveEditing();
  }

  /** Emite el JSON editado si es válido y vuelve al modo lectura. Devuelve si se aplicó. */
  applyEdit(): boolean {
    this.changeDetector.markForCheck();
    if (!this.editing) return false;
    this.checkDraft();
    if (this.draftError) return false;
    this.emitChange("apply", this.isTextEditing ? JSON.parse(this.draft) : this.editedValue);
    this.leaveEditing();
    return true;
  }

  // ---- Deshacer y rehacer ----

  /** Si hay algo que deshacer: al editar, un cambio sin aplicar; en modo lectura, uno aplicado. */
  get canUndo(): boolean {
    return this.editable && (this.isTextEditing ? this.draftText : this.valueHistory).canUndo;
  }

  /** Si hay algún cambio deshecho que se pueda rehacer. */
  get canRedo(): boolean {
    return this.editable && (this.isTextEditing ? this.draftText : this.valueHistory).canRedo;
  }

  /**
   * Deshace el último cambio. Al editar, el último sin aplicar; en modo lectura, el último aplicado: emite con
   * `valueEdit` el JSON que había antes, y se ve cuando la aplicación lo devuelve en [value].
   */
  undo(): void {
    if (this.canUndo) this.stepChange("undo");
  }

  /** Rehace el último cambio deshecho. En modo lectura emite `valueEdit`, como undo(). */
  redo(): void {
    if (this.canRedo) this.stepChange("redo");
  }

  private get valueHistory(): JsonHistory {
    return this.editing ? this.editHistory : this.appliedHistory;
  }

  private stepChange(action: "undo" | "redo"): void {
    this.changeDetector.markForCheck();
    if (this.isTextEditing) {
      this.stepHistory(action === "undo");
      this.editArea?.focus({ preventScroll: true });
      return;
    }
    const value = action === "undo" ? this.valueHistory.previousValue : this.valueHistory.undoneValue;
    if (this.editing) {
      this.editHistory[action](this.editedValue);
      this.showEditedValue(value);
    } else {
      this.emitChange(action, value);
    }
  }

  private emitChange(action: JvEmittedChange["action"], value: unknown): void {
    this.emittedChange = { action, value };
    this.valueEdit.emit(value);
  }

  /**
   * Apunta en el historial los cambios que la aplicación acepta, al llegar en [value]. Si llega otro JSON, el
   * historial se borra: deshacer no debe pisar lo que ha cambiado la aplicación.
   */
  private recordValueChange(previousValue: unknown): void {
    if (jsonEqualsInOrder(previousValue, this.value)) return;
    const change = this.emittedChange;
    this.emittedChange = null;
    if (!change || !jsonEquals(change.value, this.value)) this.appliedHistory.clear();
    else if (change.action === "apply") this.appliedHistory.add(previousValue);
    else this.appliedHistory[change.action](previousValue);
  }

  /** Ctrl/⌘ + Z deshace y Ctrl/⌘ + Mayús + Z o Ctrl + Y rehace, salvo en una casilla que se está escribiendo. */
  private onHistoryKeydown(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    const isRedo = (key === "z" && event.shiftKey) || (key === "y" && event.ctrlKey);
    const isShortcut = (event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || isRedo);
    if (!this.undoable || !isShortcut || event.defaultPrevented || !(isRedo ? this.canRedo : this.canUndo)) return;
    if ((event.target as HTMLElement).closest(".jv-tools__panel")) return;
    event.preventDefault();
    this.stepChange(isRedo ? "redo" : "undo");
  }

  private editedText(): string {
    return JSON.stringify(this.editedValue, null, 2);
  }

  private showEditMode(mode: JvEditMode): void {
    this.changeDetector.markForCheck();
    this.drag?.stop();
    this.currentEditMode = mode;
    this.targetLine = null;
    if (this.openTool === "line") this.openTool = null;
    this.checkDraft();
    if (mode === "visual") {
      this.refreshTree(this.editedValue);
    } else {
      // Con los mismos niveles abiertos que marca la línea de expansión
      this.draftText.foldFrom(this.expansionLevels > 0 ? this.treeDepth : Infinity);
      this.current = 0;
      this.refreshHighlight();
    }
  }

  private leaveEditing(): void {
    this.drag?.stop();
    this.draftIssue = null;
    this.draftSchemaIssue = null;
    this.fieldErrors.clear();
    this.setEditing(false);
    this.refreshTree(this.value);
  }

  /** Sustituye el texto en edición completo. */
  onDraftInput(text: string): void {
    const nextText = text.replace(/\r\n?/g, "\n");
    const change = textChange(this.draft, nextText, nextText.length);
    const range = { start: change.start, end: change.start + change.removed.length };
    const caret = this.draftText.replace(range, change.inserted, this.draftSelection());
    this.refreshDraft({ start: caret, end: caret });
  }

  /** Antes de cada cambio del área se guarda la selección. Deshacer y repetir usan el historial del visor. */
  onAreaBeforeInput(event: InputEvent): void {
    this.selectionBeforeInput = this.draftSelection();
    if (event.inputType !== "historyUndo" && event.inputType !== "historyRedo") return;
    event.preventDefault();
    this.stepHistory(event.inputType === "historyUndo");
  }

  /** Se ha escrito, pegado o borrado en el área de texto. */
  onAreaInput(area: HTMLTextAreaElement): void {
    const wholeText = { start: 0, end: this.draft.length };
    const selectionBefore = this.selectionBeforeInput ?? wholeText;
    this.selectionBeforeInput = null;
    const caret = this.draftText.changeVisible(area.value, area.selectionEnd, selectionBefore);
    this.refreshDraft({ start: caret, end: caret });
  }

  /** Copia o corta el texto completo de los bloques contraídos, no los «…» que se ven. */
  onAreaCopy(event: ClipboardEvent): void {
    const range = this.draftSelection();
    if (range.start === range.end || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", this.draft.slice(range.start, range.end));
    if (event.type === "cut") this.replaceDraft(range, "");
  }

  /** Al arrastrar texto seleccionado también se lleva lo contraído. */
  onAreaDragStart(event: DragEvent): void {
    const { start, end } = this.draftSelection();
    if (start < end) event.dataTransfer?.setData("text/plain", this.draft.slice(start, end));
  }

  /** Al pulsar en el «…» de un bloque contraído, se expande. */
  onAreaClick(event: MouseEvent): void {
    const { start, end } = this.draftSelection();
    if (start !== end) return;
    const placeholders = Array.from(this.host.nativeElement.querySelectorAll(".jv-edit__fold"));
    const foldIndex = placeholders.findIndex((placeholder) => {
      const { left, right, top, bottom } = placeholder.getBoundingClientRect();
      return event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
    });
    if (foldIndex >= 0) this.toggleDraftBlock(this.draftText.visibleFolds[foldIndex]);
  }

  /** Contrae o expande un bloque del texto en edición. */
  toggleDraftBlock(block: JvTextRange): void {
    this.changeFolds(() => this.draftText.toggle(block));
    this.editArea?.focus({ preventScroll: true });
  }

  trackDraftLine(_index: number, draftLine: JvDraftLine): number {
    return draftLine.line;
  }

  /** El texto coloreado se mueve con el área de texto al desplazarla. */
  syncHighlightScroll(area: HTMLTextAreaElement, highlight: HTMLElement): void {
    highlight.scrollTop = area.scrollTop;
    highlight.scrollLeft = area.scrollLeft;
  }

  /**
   * Atajos: Cmd/Ctrl + Enter aplica, Esc cancela, Tab inserta 2 espacios, Cmd/Ctrl + Z deshace y
   * Cmd/Ctrl + Mayús + Z o Ctrl + Y repite. Para contraer y expandir, los de VS Code (foldShortcut).
   */
  onDraftKeydown(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    const isCommand = (event.ctrlKey || event.metaKey) && !event.altKey;
    const isRedo = (key === "z" && event.shiftKey) || (key === "y" && event.ctrlKey);
    const foldShortcut = this.foldShortcut(event);
    if (isCommand && event.key === "Enter") {
      event.preventDefault();
      this.applyEdit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.cancelEdit();
    } else if (event.key === "Tab") {
      event.preventDefault();
      this.replaceDraft(this.draftSelection(), "  ");
    } else if (isCommand && (key === "z" || isRedo)) {
      event.preventDefault();
      this.stepHistory(!isRedo);
    } else if (foldShortcut) {
      event.preventDefault();
      const { start } = this.draftSelection();
      this.changeFolds(() =>
        foldShortcut === "fold" ? this.draftText.foldAt(start) : this.draftText.unfoldAt(start),
      );
    }
  }

  /**
   * Ctrl + Mayús + [ contrae y Ctrl + Mayús + ] expande; en Mac, ⌥⌘[ y ⌥⌘]. Cuenta el sitio de la tecla y no su
   * letra, porque en un teclado español los corchetes están en otras.
   */
  private foldShortcut(event: KeyboardEvent): "fold" | "unfold" | null {
    const hasModifiers =
      (event.ctrlKey && event.shiftKey && !event.altKey) || (event.metaKey && event.altKey && !event.shiftKey);
    if (!hasModifiers) return null;
    return event.code === "BracketLeft" ? "fold" : event.code === "BracketRight" ? "unfold" : null;
  }

  private get editArea(): HTMLTextAreaElement | null {
    return this.host.nativeElement.querySelector<HTMLTextAreaElement>(".jv-edit__area");
  }

  /** Selección del área, en posiciones del texto completo. */
  private draftSelection(): JvTextRange {
    const area = this.editArea;
    if (!area) return { start: 0, end: 0 };
    return { start: this.draftText.toFull(area.selectionStart), end: this.draftText.toFull(area.selectionEnd) };
  }

  /** Selecciona un tramo del texto completo en el área. */
  private selectDraft({ start, end }: JvTextRange): void {
    this.editArea?.setSelectionRange(this.draftText.toVisible(start), this.draftText.toVisible(end));
  }

  private replaceDraft(range: JvTextRange, inserted: string): void {
    const caret = this.draftText.replace(range, inserted, this.draftSelection());
    this.refreshDraft({ start: caret, end: caret });
  }

  private stepHistory(isUndo: boolean): void {
    const selection = isUndo ? this.draftText.undo() : this.draftText.redo();
    if (!selection) return;
    this.refreshDraft(selection);
    this.scrollToCaret = true;
  }

  /** Tras cambiar el texto: lo comprueba, lo colorea y actualiza el área. */
  private refreshDraft(selection: JvTextRange): void {
    this.targetLine = null;
    this.checkDraft();
    this.refreshHighlight();
    this.writeArea(selection);
  }

  /** Contrae o expande bloques del texto en edición sin perder la selección. */
  private changeFolds(change: () => void): void {
    const selection = this.draftSelection();
    change();
    this.draftSegments = this.draftText.visibleSegments(this.fullSegments);
    this.writeArea(selection);
  }

  /** Pone en el área el texto que se ve. Si ya lo tiene, no la toca: así no se corta lo que se está escribiendo. */
  private writeArea(selection: JvTextRange): void {
    const area = this.editArea;
    if (!area || area.value === this.visibleDraft) return;
    area.value = this.visibleDraft;
    this.selectDraft(selection);
  }

  /** Desplaza hasta la línea del cursor del texto en edición. */
  private revealCaret(): void {
    const row = this.draftText.rowOfOffset(this.draftSelection().end);
    this.host.nativeElement.querySelectorAll(".jv-edit__row")[row]?.scrollIntoView({ block: "nearest" });
  }

  /** Fila en la que se ve `targetLine`. */
  get targetRow(): number | null {
    return this.targetLine === null ? null : this.draftText.rowOfLine(this.targetLine);
  }

  /** Fila del aviso del esquema; si está contraída, la de su bloque. */
  get draftWarningRow(): number | null {
    return this.draftWarningLine === null ? null : this.draftText.rowOfLine(this.draftWarningLine);
  }

  /** Fila del error; si está contraída, la de su bloque. */
  get draftErrorRow(): number | null {
    return this.draftErrorLine === null ? null : this.draftText.rowOfLine(this.draftErrorLine);
  }

  /** Línea del aviso del esquema, para marcarla. */
  get draftWarningLine(): number | null {
    return this.draftSchemaIssue?.line ?? null;
  }

  /** Línea del error (sintaxis o clave repetida), para marcarla en rojo. */
  get draftErrorLine(): number | null {
    return this.draftIssue?.line ?? null;
  }

  /** Filas del área de texto: tantas como líneas se vean (mínimo 10). */
  get draftRows(): number {
    return Math.max(10, this.draftLines.length + 1);
  }

  isExpanded(node: JvNode): boolean {
    // Mientras se busca, los bloques con resultados dentro se ven abiertos
    if (this.revealed.has(node.pointer)) return true;
    return this.overrides.get(node.pointer) ?? node.depth < this.treeDepth;
  }

  toggle(node: JvNode): void {
    const open = this.isExpanded(node);
    this.revealed.delete(node.pointer);
    this.overrides.set(node.pointer, !open);
  }

  /** Niveles abiertos, sin contar lo que se abre o se cierra a mano. */
  private get treeDepth(): number {
    return this.openDepth ?? this.defaultDepth;
  }

  /** Último paso de la línea de expansión, detrás de los niveles: todo expandido. */
  get allLevelsStep(): number {
    return this.expansionLevels + 1;
  }

  /** Paso en el que está la línea de expansión. */
  get expandedLevel(): number {
    return Math.max(0, Math.min(this.treeDepth, this.allLevelsStep));
  }

  /** Lo que se ve en el círculo: el nivel o, en el último paso, la inicial de «Todo». */
  get expandedLevelLabel(): string {
    return this.expandedLevel === this.allLevelsStep ? (this.t.allLevels ?? "").charAt(0) : String(this.expandedLevel);
  }

  /** Mueve la línea de expansión: 0 contrae todo y pasar del último nivel lo expande todo. */
  setExpandedLevel(level: number): void {
    this.openLevels(level >= this.allLevelsStep ? Infinity : level);
  }

  /** Abre todos los bloques, en lectura o en edición. */
  expandAll(): void {
    this.openLevels(Infinity);
  }

  /** Cierra todos los bloques menos la raíz, en lectura o en edición. */
  collapseAll(): void {
    this.openLevels(1);
  }

  /** Abre los primeros niveles y cierra los demás, también lo que se había abierto o cerrado a mano. */
  private openLevels(depth: number): void {
    this.changeDetector.markForCheck();
    this.openDepth = depth;
    this.overrides.clear();
    this.revealed.clear();
    if (this.isTextEditing) this.changeFolds(() => this.draftText.foldFrom(depth));
  }

  isSelected(node: JvNode): boolean {
    // Al editar también se marca un valor simple: los botones de ordenar cuentan con su nivel
    if (this.isVisualEditing) return node.depth > 0 && node.pointer === this.editedKey;
    return node.kind !== "primitive" && node.pointer === this.selectedKey;
  }

  hasError(node: JvNode): boolean {
    return this.errorPointers.has(node.pointer) || this.schemaErrors.has(node.pointer);
  }

  open(node: JvNode): string {
    return node.kind === "array" ? "[" : "{";
  }

  close(node: JvNode): string {
    return node.kind === "array" ? "]" : "}";
  }

  summary(node: JvNode): string {
    return node.kind === "array"
      ? jvPlural(this.t.items, node.count)
      : jvPlural(this.t.properties, node.count);
  }

  trackNode(_: number, node: JvNode): string {
    return node.pointer;
  }

  private revealPath(key: string): void {
    let current = key;
    while (current !== JV_ROOT_KEY) {
      current = current.slice(0, current.lastIndexOf("/")) || JV_ROOT_KEY;
      this.overrides.set(current, true);
    }
    this.overrides.set(key, true);
  }

  private setEditing(editing: boolean): void {
    this.editing = editing;
    this.changeDetector.markForCheck();
    if (this.openTool === "line") this.openTool = null;
    this.targetLine = null;
    this.editingChange.emit(editing);
  }

  /**
   * Comprueba lo que se está editando. En el texto, primero la sintaxis y, si es JSON válido, que no tenga claves repetidas.
   * Sin esos errores, avisa de lo que no cumple el esquema.
   */
  private checkDraft(): void {
    const text = this.isVisualEditing ? this.editedText() : this.draft;
    this.draftIssue = this.isVisualEditing ? null : jsonSyntaxIssue(text, this.t) ?? duplicateKeysIssue(text, this.t);
    this.draftSchemaIssue = this.draftIssue ? null : this.schemaDraftIssue(text);
  }

  /** Primer error del esquema en un texto JSON válido. */
  private schemaDraftIssue(text: string): JvTextError | null {
    if (!this.schemaEvaluator) return null;
    const value: unknown = JSON.parse(text);
    const evaluation = this.schemaEvaluator.evaluateRoot(value);
    const repeated = identifierIssues(this.schemaEvaluator, evaluation.records, (pointer) => valueAtPointer(value, pointer));
    const issues = [...evaluation.issues, ...repeated];
    if (!issues.length) return null;
    const locations = pointerLocations(text);
    const located = issues
      .map((issue) => ({ issue, location: locations.get(issue.pointer) ?? { line: 1, column: 1 } }))
      .sort((first, second) => first.location.line - second.location.line);
    const [{ issue, location }] = located;
    const path = issue.pointer === JV_ROOT_KEY ? "" : `${readablePath(value, issue.pointer)}: `;
    return {
      message: jvFormat(this.t.invalidSchema ?? "", {
        location: jvFormat(this.t.location, { ...location }),
        detail: path + this.issueMessage(issue),
        more: issues.length > 1 ? jvFormat(this.t.andMore, { count: issues.length - 1 }) : "",
      }),
      line: location.line,
    };
  }
}
