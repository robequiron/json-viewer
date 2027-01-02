import { JvDraftBlock, JvDraftEdit, JvDraftLine, JvTextChange, JvTextRange } from '../models/draft.model';
import { JvHighlightSegment } from '../models/search.model';

/** Lo que se ve en lugar del contenido de un bloque contraído. Un solo carácter: el cursor no puede quedar dentro. */
export const JV_FOLD_PLACEHOLDER = '…';

/** Textos (aunque estén sin cerrar), saltos de línea, llaves y corchetes. */
const BLOCK_TOKEN = /"(?:\\.|[^"\\\n])*"?|[{}[\]]/g;

/**
 * Bloques de un texto JSON que ocupan más de una línea, por orden de apertura. Funciona también con JSON a
 * medio escribir: un cierre que no corresponde a ningún bloque abierto se ignora.
 */
export function draftBlocks(text: string): JvDraftBlock[] {
  const openBlocks: { start: number; closing: string }[] = [];
  const blocks: JvDraftBlock[] = [];
  for (const token of text.matchAll(BLOCK_TOKEN)) {
    const [content] = token;
    const offset = token.index ?? 0;
    if (content === '{' || content === '[') {
      openBlocks.push({ start: offset + 1, closing: content === '{' ? '}' : ']' });
    } else if (content === '}' || content === ']') {
      const depth = openBlocks.map((openBlock) => openBlock.closing).lastIndexOf(content);
      if (depth < 0) continue;
      const { start } = openBlocks[depth];
      openBlocks.length = depth;
      if (text.slice(start, offset).includes('\n')) blocks.push({ start, end: offset, depth });
    }
  }
  return blocks.sort((first, second) => first.start - second.start);
}

/**
 * Qué ha cambiado entre dos textos. `caret` es la posición del cursor en el nuevo: lo que hay detrás de él no
 * ha cambiado. Sin ese dato, al borrar una de dos líneas iguales no se sabría cuál se ha borrado.
 */
export function textChange(previous: string, next: string, caret: number): JvTextChange {
  let unchangedEnd = next.length - caret;
  if (unchangedEnd > previous.length || previous.slice(previous.length - unchangedEnd) !== next.slice(caret)) {
    unchangedEnd = 0;
  }
  let start = 0;
  const maxStart = Math.min(previous.length, next.length) - unchangedEnd;
  while (start < maxStart && previous[start] === next[start]) start++;
  // Lo que se sustituye por lo mismo tampoco es un cambio
  while (unchangedEnd < Math.min(previous.length, next.length) - start) {
    if (previous[previous.length - 1 - unchangedEnd] !== next[next.length - 1 - unchangedEnd]) break;
    unchangedEnd++;
  }
  return {
    start,
    removed: previous.slice(start, previous.length - unchangedEnd),
    inserted: next.slice(start, next.length - unchangedEnd),
  };
}

/**
 * Texto en edición con bloques que se pueden contraer. Un área de texto no puede ocultar líneas, así que
 * recibe un texto más corto (`visibleText`), con «…» en lugar de lo contraído; el completo (`text`) se
 * guarda aquí, y los cambios del visible se pasan a él.
 *
 * Lleva además su propio historial de deshacer, porque el navegador borra el suyo al cambiar el texto del área.
 * Salvo donde se indica, las posiciones son del texto completo.
 */
export class JsonDraft {
  /** Texto completo. */
  text = '';
  /** Texto del área, sin lo contraído. */
  visibleText = '';
  /** Líneas que se ven. */
  lines: JvDraftLine[] = [];
  /** Número de líneas del texto completo. */
  lineCount = 0;
  /** Bloques contraídos que se ven: sin los que están dentro de otro contraído. */
  visibleFolds: JvTextRange[] = [];

  /** Bloques contraídos, por orden. Los que están dentro de otro lo siguen estando al expandirlo. */
  private folds: JvTextRange[] = [];
  /** Bloques del texto que se pueden contraer. */
  private blocks: JvDraftBlock[] = [];
  private undoStack: JvDraftEdit[] = [];
  private redoStack: JvDraftEdit[] = [];

  constructor(text = '') {
    this.text = text;
    this.blocks = draftBlocks(text);
    this.refreshVisible();
  }

  /** Si hay algún cambio que deshacer. */
  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /** Si hay algún cambio deshecho que repetir. */
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  // ---- Posiciones ----

  /** Posición en el texto completo de una posición del visible. */
  toFull(visibleOffset: number): number {
    let offset = visibleOffset;
    for (const fold of this.visibleFolds) {
      if (offset <= fold.start) break;
      offset += fold.end - fold.start - JV_FOLD_PLACEHOLDER.length;
    }
    return offset;
  }

  /** Posición en el texto visible de una posición del completo; dentro de un bloque contraído, su principio. */
  toVisible(offset: number): number {
    let hiddenLength = 0;
    for (const fold of this.visibleFolds) {
      if (offset <= fold.start) break;
      if (offset < fold.end) return fold.start - hiddenLength;
      hiddenLength += fold.end - fold.start - JV_FOLD_PLACEHOLDER.length;
    }
    return offset - hiddenLength;
  }

  /** Posición en la que empieza una línea (desde 1). */
  lineStart(line: number): number {
    let start = 0;
    for (let current = 1; current < line; current++) start = this.text.indexOf('\n', start) + 1;
    return start;
  }

  /** Fila (desde 0) en la que se ve una línea; si está contraída, la de su bloque. */
  rowOfLine(line: number): number {
    const nextRow = this.lines.findIndex((draftLine) => draftLine.line > line);
    return (nextRow < 0 ? this.lines.length : nextRow) - 1;
  }

  /** Fila (desde 0) de una posición. */
  rowOfOffset(offset: number): number {
    return this.visibleText.slice(0, this.toVisible(offset)).split('\n').length - 1;
  }

  // ---- Contraer y expandir ----

  /** Contrae un bloque o, si ya lo está, lo expande. */
  toggle(block: JvTextRange): void {
    const otherFolds = this.folds.filter((fold) => fold.start !== block.start);
    const isFolded = otherFolds.length < this.folds.length;
    this.setFolds(isFolded ? otherFolds : [...otherFolds, { start: block.start, end: block.end }]);
  }

  /** Contrae el bloque que empieza en la línea de esa posición o, si no empieza ninguno, el que la contiene. */
  foldAt(offset: number): void {
    const draftLine = this.lines[this.rowOfOffset(offset)];
    const containers = this.blocks.filter((block) => block.start <= offset && offset <= block.end);
    const block = draftLine.block && !draftLine.isFolded ? draftLine.block : containers.pop();
    if (block && !this.folds.some((fold) => fold.start === block.start)) this.toggle(block);
  }

  /** Expande el bloque contraído de la línea de esa posición. */
  unfoldAt(offset: number): void {
    const { block, isFolded } = this.lines[this.rowOfOffset(offset)];
    if (block && isFolded) this.toggle(block);
  }

  /** Deja abiertos los bloques de los primeros niveles y contrae los demás (0 = todos contraídos). */
  foldFrom(openDepth: number): void {
    this.setFolds(this.blocks.filter((block) => block.depth >= openDepth).map(({ start, end }) => ({ start, end })));
  }

  /** Expande los bloques que ocultan un tramo del texto. */
  reveal(range: JvTextRange): void {
    this.setFolds(this.folds.filter((fold) => range.end <= fold.start || range.start >= fold.end));
  }

  /** Trozos coloreados del texto completo, con lo contraído cambiado por «…». */
  visibleSegments(segments: JvHighlightSegment[]): JvHighlightSegment[] {
    if (!this.visibleFolds.length) return segments;
    const visible: JvHighlightSegment[] = [];
    let offset = 0;
    let foldIndex = 0;
    for (const segment of segments) {
      const segmentEnd = offset + segment.text.length;
      let cursor = offset;
      while (cursor < segmentEnd) {
        const fold: JvTextRange | undefined = this.visibleFolds[foldIndex];
        const isHidden = !!fold && cursor >= fold.start;
        const pieceEnd = Math.min(segmentEnd, fold ? (isHidden ? fold.end : fold.start) : segmentEnd);
        if (!isHidden) visible.push({ ...segment, text: segment.text.slice(cursor - offset, pieceEnd - offset) });
        cursor = pieceEnd;
        if (isHidden && cursor === fold.end) {
          visible.push({ text: JV_FOLD_PLACEHOLDER, cssClass: 'jv-edit__fold', match: false, current: false });
          foldIndex++;
        }
      }
      offset = segmentEnd;
    }
    return visible;
  }

  // ---- Cambios ----

  /**
   * Pasa al texto completo lo que se ha escrito en el área. Si se ha pulsado la tecla de borrar junto a un
   * bloque contraído, no se borra su contenido sin verlo: se expande. Devuelve dónde queda el cursor.
   */
  changeVisible(nextVisibleText: string, caret: number, selectionBefore: JvTextRange): number {
    const change = textChange(this.visibleText, nextVisibleText, caret);
    const range = {
      start: this.toFull(change.start),
      end: this.toFull(change.start + change.removed.length),
    };
    const isCollapsed = selectionBefore.start === selectionBefore.end;
    const hiddenFold = this.visibleFolds.find((fold) => range.start <= fold.start && fold.end <= range.end);
    if (isCollapsed && hiddenFold && change.removed) {
      this.toggle(hiddenFold);
      return selectionBefore.start;
    }
    return this.replace(range, change.inserted, selectionBefore);
  }

  /** Sustituye un tramo y lo apunta para deshacerlo. Devuelve dónde queda el cursor. */
  replace(range: JvTextRange, inserted: string, selectionBefore: JvTextRange): number {
    const edit: JvDraftEdit = {
      start: range.start,
      removed: this.text.slice(range.start, range.end),
      inserted,
      selectionBefore,
    };
    if (edit.removed !== edit.inserted) {
      this.redoStack = [];
      if (!this.joinLastEdit(edit)) this.undoStack.push(edit);
      this.apply(edit);
    }
    return range.start + inserted.length;
  }

  /** Deshace el último cambio. Devuelve la selección que había antes de él, o null si no hay cambios. */
  undo(): JvTextRange | null {
    const edit = this.undoStack.pop();
    if (!edit) return null;
    this.redoStack.push(edit);
    this.apply({ start: edit.start, removed: edit.inserted, inserted: edit.removed });
    return edit.selectionBefore;
  }

  /** Repite el último cambio deshecho. Devuelve la selección que queda, o null si no hay nada que repetir. */
  redo(): JvTextRange | null {
    const edit = this.redoStack.pop();
    if (!edit) return null;
    this.undoStack.push(edit);
    this.apply(edit);
    const caret = edit.start + edit.inserted.length;
    return { start: caret, end: caret };
  }

  /** Lo que se escribe o se borra seguido se deshace junto, palabra a palabra. Devuelve si se ha unido. */
  private joinLastEdit(edit: JvDraftEdit): boolean {
    const lastEdit = this.undoStack[this.undoStack.length - 1];
    if (!lastEdit) return false;
    const lastEnd = lastEdit.start + lastEdit.inserted.length;
    const isTyping = !edit.removed && edit.inserted.length === 1 && edit.start === lastEnd && !!lastEdit.inserted;
    if (isTyping && !/\s/.test(edit.inserted) && !/\s$/.test(lastEdit.inserted)) {
      lastEdit.inserted += edit.inserted;
      return true;
    }
    // Un acento: el navegador escribe «´» y después lo cambia por «á»
    const isAccent = edit.removed.length === 1 && edit.inserted.length === 1 && edit.start + 1 === lastEnd;
    if (isAccent && lastEdit.inserted) {
      lastEdit.inserted = lastEdit.inserted.slice(0, -1) + edit.inserted;
      return true;
    }
    const isDeleting = !edit.inserted && edit.removed.length === 1 && !lastEdit.inserted;
    if (isDeleting && !/\s/.test(edit.removed + lastEdit.removed)) {
      if (edit.start + 1 === lastEdit.start) {
        lastEdit.start = edit.start;
        lastEdit.removed = edit.removed + lastEdit.removed;
        return true;
      }
      if (edit.start === lastEdit.start) {
        lastEdit.removed += edit.removed;
        return true;
      }
    }
    return false;
  }

  private apply({ start, removed, inserted }: JvTextChange): void {
    const end = start + removed.length;
    const shift = inserted.length - removed.length;
    this.text = this.text.slice(0, start) + inserted + this.text.slice(end);
    this.blocks = draftBlocks(this.text);
    // Se expanden los bloques a los que el cambio les toca el contenido, la llave o el corchete
    this.setFolds(
      this.folds
        .filter((fold) => end < fold.start || start > fold.end)
        .map((fold) => (end < fold.start ? { start: fold.start + shift, end: fold.end + shift } : fold))
    );
  }

  private setFolds(folds: JvTextRange[]): void {
    this.folds = folds.sort((first, second) => first.start - second.start);
    this.refreshVisible();
  }

  private refreshVisible(): void {
    this.visibleFolds = [];
    let visibleEnd = 0;
    for (const fold of this.folds) {
      if (fold.start < visibleEnd) continue;
      this.visibleFolds.push(fold);
      visibleEnd = fold.end;
    }

    let position = 0;
    this.visibleText = '';
    for (const fold of this.visibleFolds) {
      this.visibleText += this.text.slice(position, fold.start) + JV_FOLD_PLACEHOLDER;
      position = fold.end;
    }
    this.visibleText += this.text.slice(position);
    this.refreshLines();
  }

  private refreshLines(): void {
    this.lines = [];
    let foldIndex = 0;
    let blockIndex = 0;
    let lineStart = 0;
    const textLines = this.text.split('\n');
    this.lineCount = textLines.length;
    textLines.forEach((textLine, index) => {
      const lineEnd = lineStart + textLine.length;
      while (this.visibleFolds[foldIndex]?.end < lineStart) foldIndex++;
      const fold: JvTextRange | undefined = this.visibleFolds[foldIndex];
      const isHidden = !!fold && fold.start < lineStart;
      // El primero que se abre en la línea; los bloques van por orden de apertura
      while (this.blocks[blockIndex]?.start <= lineStart) blockIndex++;
      const block: JvTextRange | undefined = this.blocks[blockIndex];
      if (!isHidden) {
        const isFolded = !!fold && fold.start <= lineEnd;
        const hasBlock = !!block && block.start <= lineEnd;
        const lineBlock = isFolded ? fold : hasBlock ? block : null;
        this.lines.push({ line: index + 1, block: lineBlock, isFolded });
      }
      lineStart = lineEnd + 1;
    });
  }
}
