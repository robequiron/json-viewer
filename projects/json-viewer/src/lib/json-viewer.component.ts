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
  Output,
  SimpleChanges,
} from "@angular/core";
import { JV_I18N, JV_TEXTS, JV_TEXTS_ES, jvFormat, jvPlural } from "./json-viewer.i18n";
import { JvCopyEvent } from "./models/copy.model";
import { JvLineAction, JvLineActionEvent } from "./models/line-action.model";
import { JvRegion } from "./models/region.model";
import { JvTextError } from "./models/json-check.model";
import { JvNode } from "./models/node.model";
import { JvHighlightSegment, JvMatch } from "./models/search.model";
import { JvSchemaIssue } from "./models/schema-evaluation.model";
import { JvSchemaField } from "./models/schema-field.model";
import { JvSchema } from "./models/schema.model";
import { JvTexts } from "./models/texts.model";
import { JvTool } from "./models/tool.model";
import { JsonSchemaEvaluator } from "./json-schema.evaluator";
import { buildSchemaFields, newArrayItem } from "./json-schema.fields";
import {
  buildNode,
  changeAtPointer,
  duplicateKeysIssue,
  JV_ROOT_KEY,
  highlightJson,
  jsonEquals,
  jsonSyntaxIssue,
  parseCssColor,
  pointerLocations,
  readablePath,
  splitMatches,
  valueAtPointer,
} from "./json-viewer.utils";

/** Máximo de acciones propias por línea; las demás se ignoran con un aviso en la consola. */
export const JV_MAX_LINE_ACTIONS = 4;

@Component({
  selector: "jv-json-viewer",
  templateUrl: "./json-viewer.component.html",
  styleUrls: ["./json-viewer.component.scss"],
})
export class JsonViewerComponent implements OnChanges, AfterViewChecked {
  @Input() value: unknown;
  /** Clave del nodo seleccionado en el árbol: se despliega su camino y se resalta. */
  @Input() selectedKey: string | null = null;
  /**
   * Esquema JSON Schema 2020-12 del JSON. Marca los valores que no lo cumplen y, con [editable], permite
   * cambiar cada valor desde su línea con el control que le corresponde.
   */
  @Input() schema?: JvSchema | null;
  /** Punteros (formato "#/...") con errores de validación. */
  @Input() errorPointers: Set<string> = new Set();
  /** Niveles desplegados por defecto (0 = solo la raíz). */
  @Input() defaultDepth = 2;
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
  /**
   * Permite pasar a modo edición y, con [schema], cambiar los valores desde su línea (por defecto el visor
   * es de solo lectura).
   */
  @Input() editable = false;
  /** Texto del botón Aplicar (por defecto, el del idioma). */
  @Input() applyText?: string;
  /** Texto del botón Cancelar (por defecto, el del idioma). */
  @Input() cancelText?: string;

  /** JSON editado y válido, al pulsar Aplicar o al cambiar un valor desde su línea. Quien lo use decide qué hacer con él. */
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
  /** Texto que se está editando. */
  draft = "";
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
  /** Números de línea del texto en edición (se reutiliza mientras no cambie el número de líneas). */
  private lineNumbersCache: number[] = [];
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

  /** Mensaje del error del texto en edición, o null si es válido. */
  get draftError(): string | null {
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
    if (changes["schema"] || changes["value"]) {
      this.applySchema();
      this.forgetFieldErrors(changes["value"]?.previousValue);
    }
    if (changes["schema"] || changes["value"] || changes["lang"] || changes["texts"]) this.translateSchemaIssues();
    // El error o el aviso que se está mostrando, con el idioma o el esquema nuevos
    if (this.editing && (changes["schema"] || changes["lang"] || changes["texts"])) {
      this.checkDraft();
    }
    if (changes["value"]) {
      // En lectura, la línea resaltada puede ser otra en el JSON nuevo
      if (!this.editing) this.targetLine = null;
      this.root = null;
      if (this.value !== undefined) {
        this.root = buildNode(this.value, JV_ROOT_KEY, null, null, 0, true, {
          next: 1,
        });
      }
      // Los resultados se recalculan con el JSON nuevo
      if (this.query) this.runSearch(false);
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

  // ---- Búsqueda ----

  /** Busca un texto en las claves y en los valores (sin distinguir mayúsculas). */
  search(query: string): void {
    this.changeDetector.markForCheck();
    this.query = query;
    // También si busca la aplicación, para que se vean los resultados
    if (query) this.openTool = "search";
    if (this.editing) {
      this.current = 0;
      this.refreshHighlight();
      this.scrollToEditMatch = this.current >= 0;
    } else {
      this.runSearch(true);
    }
  }

  /** Número de coincidencias: en el árbol (lectura) o en el texto (edición). */
  get matchCount(): number {
    return this.editing ? this.editMatchCount : this.matches.length;
  }

  /** Pasa al resultado siguiente (o al anterior con -1), dando la vuelta al final. */
  goToMatch(step: 1 | -1): void {
    const count = this.matchCount;
    if (!count) return;
    this.changeDetector.markForCheck();
    this.current = (this.current + step + count) % count;
    if (this.editing) {
      this.refreshHighlight();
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
    this.draftSegments = result.segments;
    this.editMatchCount = result.matchCount;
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
    return this.editing ? this.draftLineNumbers.length : this.root?.closeLine ?? 0;
  }

  /** "Línea, del 1 al 57". */
  get lineRequestLabel(): string {
    return jvFormat(this.t.lineRange ?? "", { count: this.lineCount });
  }

  /** Ctrl/⌘ + G. Solo llega aquí con el foco dentro del visor: fuera, sigue siendo el atajo del navegador. */
  @HostListener("keydown", ["$event"])
  onViewerKeydown(event: KeyboardEvent): void {
    const isShortcut =
      (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "g";
    if (!isShortcut || !this.lineNavigation || !this.lineCount) return;
    event.preventDefault();
    this.openLineRequest();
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
   * Va a una línea y la resalta. En lectura abre los bloques plegados que la contienen; en edición pone el
   * cursor al principio de la línea. Un número fuera del JSON va a la primera o a la última línea.
   */
  goToLine(line: number): void {
    if (!this.lineCount || Number.isNaN(line)) return;
    this.changeDetector.markForCheck();
    const targetLine = Math.min(Math.max(Math.trunc(line), 1), this.lineCount);
    if (this.editing) {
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
    const area = this.host.nativeElement.querySelector<HTMLTextAreaElement>(".jv-edit__area");
    if (!area) return;
    const previousLines = this.draft.split("\n").slice(0, line - 1);
    const lineStart = previousLines.reduce((offset, previousLine) => offset + previousLine.length + 1, 0);
    area.focus({ preventScroll: true });
    area.setSelectionRange(lineStart, lineStart);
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
    // Se queda el valor actual hasta que llegue el JSON nuevo, por si quien usa el visor no lo acepta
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
    const isEmptyNumber = field.control === "number" && input.value === "";
    const value = field.control === "text" ? input.value : isEmptyNumber ? null : Number(input.value);
    const [issue] = this.schemaEvaluator?.issuesOf(field.schemas, value) ?? [];
    if (issue || input.validity.badInput) {
      this.fieldErrors.set(node.pointer, this.issueMessage(issue ?? { pointer: "", text: "schemaType", params: { types: "number" } }));
      return;
    }
    this.fieldErrors.delete(node.pointer);
    input.value = field.text;
    this.changeNodeValue(node, value);
  }

  /** Enter guarda lo escrito y Esc lo deshace. */
  onFieldKeydown(event: KeyboardEvent, node: JvNode, field: JvSchemaField): void {
    const input = event.target as HTMLInputElement;
    if (event.key === "Enter") {
      // Sin esto, Enter enviaría el formulario que contenga al visor
      event.preventDefault();
      this.commitText(node, field, input);
    } else if (event.key === "Escape") {
      event.preventDefault();
      input.value = field.text;
      this.fieldErrors.delete(node.pointer);
    }
  }

  /** Añade al final del array un elemento nuevo, con los valores iniciales de su esquema. */
  addItem(node: JvNode, field: JvSchemaField): void {
    const items = valueAtPointer(this.value, node.pointer);
    if (!this.schemaEvaluator || !Array.isArray(items)) return;
    const item = newArrayItem(this.schemaEvaluator, field.schemas, items);
    if (item === undefined) return;
    this.overrides.set(node.pointer, true);
    this.changeNodeValue(node, [...items, item]);
  }

  /** Quita un elemento de su array. */
  removeItem(node: JvNode): void {
    const parentPointer = node.pointer.slice(0, node.pointer.lastIndexOf("/"));
    this.valueEdit.emit(
      changeAtPointer(this.value, parentPointer, (items) =>
        (items as unknown[]).filter((_item, index) => index !== node.index),
      ),
    );
  }

  private changeNodeValue(node: JvNode, value: unknown): void {
    if (jsonEquals(valueAtPointer(this.value, node.pointer), value)) return;
    this.valueEdit.emit(changeAtPointer(this.value, node.pointer, () => value));
  }

  /** Comprueba el JSON con el esquema y prepara los controles de cada línea. */
  private applySchema(): void {
    this.schemaIssues = [];
    this.schemaFields = new Map();
    if (!this.schemaEvaluator || this.value === undefined) return;
    const { issues, records } = this.schemaEvaluator.evaluateRoot(this.value);
    this.schemaIssues = issues;
    this.schemaFields = buildSchemaFields(this.schemaEvaluator, records, (pointer) =>
      valueAtPointer(this.value, pointer),
    );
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
        jsonEquals(valueAtPointer(previousValue, pointer), valueAtPointer(this.value, pointer));
      if (!isSame) this.fieldErrors.delete(pointer);
    }
  }

  // ---- Acciones propias ----

  /** Acciones de [actions] que se muestran en esa línea (respeta el máximo, `kinds`, `keys` y `showOnRoot`). */
  actionsFor(node: JvNode): JvLineAction[] {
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
      path: readablePath(this.value, node.pointer),
      key: node.name,
      value: valueAtPointer(this.value, node.pointer),
    });
  }

  trackAction(_index: number, action: JvLineAction): string {
    return action.name;
  }

  // ---- Copiar ----

  /** Copia el valor del nodo: un texto tal cual; lo demás, como JSON formateado. */
  copyNodeValue(node: JvNode): void {
    const value = valueAtPointer(this.value, node.pointer);
    const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
    this.copy(node, "value", text);
  }

  /** Copia la ruta del nodo: config.columns[0].name */
  copyNodePath(node: JvNode): void {
    this.copy(node, "path", readablePath(this.value, node.pointer));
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

  /** Pasa a modo edición con el JSON actual formateado. */
  edit(): void {
    if (!this.editable || this.editing) return;
    this.draft = JSON.stringify(this.value ?? null, null, 2);
    this.checkDraft();
    this.setEditing(true);
    this.current = 0;
    this.refreshHighlight();
  }

  /** Sale del modo edición sin aplicar los cambios. */
  cancelEdit(): void {
    this.draftIssue = null;
    this.setEditing(false);
    if (this.query) this.runSearch(false);
  }

  /** Emite el JSON editado si es válido y vuelve al modo lectura. Devuelve si se aplicó. */
  applyEdit(): boolean {
    this.changeDetector.markForCheck();
    this.checkDraft();
    if (this.draftIssue) return false;
    this.valueEdit.emit(JSON.parse(this.draft));
    this.setEditing(false);
    return true;
  }

  onDraftInput(text: string): void {
    this.draft = text;
    this.targetLine = null;
    this.checkDraft();
    this.refreshHighlight();
  }

  /** El texto coloreado se mueve con el área de texto al desplazarla. */
  syncHighlightScroll(area: HTMLTextAreaElement, highlight: HTMLElement): void {
    highlight.scrollTop = area.scrollTop;
    highlight.scrollLeft = area.scrollLeft;
  }

  /** Atajos: Cmd/Ctrl + Enter aplica, Esc cancela y Tab inserta 2 espacios. */
  onDraftKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      this.applyEdit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.cancelEdit();
    } else if (event.key === "Tab") {
      event.preventDefault();
      const area = event.target as HTMLTextAreaElement;
      const { selectionStart: start, selectionEnd: end } = area;
      area.setRangeText("  ", start, end, "end");
      this.onDraftInput(area.value);
    }
  }

  /** Filas del área de texto: tantas como líneas tenga el JSON (mínimo 10). */
  /** 1, 2, 3… una por cada línea del texto en edición. */
  get draftLineNumbers(): number[] {
    const count = this.draft.split('\n').length;
    if (this.lineNumbersCache.length !== count) {
      this.lineNumbersCache = Array.from({ length: count }, (_, i) => i + 1);
    }
    return this.lineNumbersCache;
  }

  /** Línea del aviso del esquema, para marcarla. */
  get draftWarningLine(): number | null {
    return this.draftSchemaIssue?.line ?? null;
  }

  /** Línea del error (sintaxis o clave repetida), para marcarla en rojo. */
  get draftErrorLine(): number | null {
    return this.draftIssue?.line ?? null;
  }

  get draftRows(): number {
    return Math.max(10, this.draft.split("\n").length + 1);
  }

  isExpanded(node: JvNode): boolean {
    // Mientras se busca, los bloques con resultados dentro se ven abiertos
    if (this.revealed.has(node.pointer)) return true;
    return this.overrides.get(node.pointer) ?? node.depth < this.defaultDepth;
  }

  toggle(node: JvNode): void {
    const open = this.isExpanded(node);
    this.revealed.delete(node.pointer);
    this.overrides.set(node.pointer, !open);
  }

  expandAll(): void {
    this.changeDetector.markForCheck();
    this.forEachContainer((node) => this.overrides.set(node.pointer, true));
  }

  collapseAll(): void {
    this.changeDetector.markForCheck();
    this.forEachContainer((node) =>
      this.overrides.set(node.pointer, node.depth === 0),
    );
  }

  isSelected(node: JvNode): boolean {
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

  /**
   * Ejecuta `fn` con cada bloque plegable del visor (objetos y arrays),
   * empezando por la raíz. Lo usan expandAll() y collapseAll().
   */
  private forEachContainer(fn: (node: JvNode) => void): void {
    /**
     * Recorre recursivamente el árbol del visor, a cualquier profundidad:
     * - Valor simple (texto, número…) o nodo nulo → no hace nada.
     * - Objeto o array → llama a `fn` con él y después baja a cada hijo.
     * El orden es "primero el padre, luego los hijos".
     */
    const visitContainersRecursively = (node: JvNode | null): void => {
      if (!node || node.kind === "primitive") return;
      fn(node);
      node.children.forEach(visitContainersRecursively);
    };
    visitContainersRecursively(this.root);
  }

  private setEditing(editing: boolean): void {
    this.editing = editing;
    this.changeDetector.markForCheck();
    if (this.openTool === "line") this.openTool = null;
    this.targetLine = null;
    this.editingChange.emit(editing);
  }

  /**
   * Comprueba el texto en edición: primero la sintaxis y, si es JSON válido, que no tenga claves repetidas.
   * Sin esos errores, avisa de lo que no cumple el esquema.
   */
  private checkDraft(): void {
    this.draftIssue = jsonSyntaxIssue(this.draft, this.t) ?? duplicateKeysIssue(this.draft, this.t);
    this.draftSchemaIssue = this.draftIssue ? null : this.schemaDraftIssue(this.draft);
  }

  /** Primer error del esquema en un texto JSON válido. */
  private schemaDraftIssue(text: string): JvTextError | null {
    if (!this.schemaEvaluator) return null;
    const value: unknown = JSON.parse(text);
    const { issues } = this.schemaEvaluator.evaluateRoot(value);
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
