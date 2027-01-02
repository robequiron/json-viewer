import { draftBlocks, JsonDraft, textChange } from './json-draft';
import { highlightJson } from '../utils/json-viewer.utils';

const TEXT = JSON.stringify({ items: [{ id: 1 }, { id: 1 }, { id: 2 }], title: 'a{b' }, null, 2);

describe('JsonDraft', () => {
  /** Escribe en el texto visible como lo haría el navegador: sustituye un tramo y deja el cursor detrás. */
  function typeVisible(draft: JsonDraft, start: number, end: number, inserted: string, selectionStart = start): number {
    const next = draft.visibleText.slice(0, start) + inserted + draft.visibleText.slice(end);
    const selectionBefore = { start: draft.toFull(selectionStart), end: draft.toFull(end) };
    return draft.changeVisible(next, start + inserted.length, selectionBefore);
  }

  /** Contrae el bloque que se abre en una línea. */
  function foldLine(draft: JsonDraft, line: number): void {
    draft.foldAt(draft.lineStart(line));
  }

  it('encuentra los bloques de varias líneas, también en un JSON a medio escribir', () => {
    expect(draftBlocks(TEXT).map((block) => block.depth)).toEqual([0, 1, 2, 2, 2]);
    expect(draftBlocks('{"a": [1, 2], "b": {}}')).toEqual([]);
    expect(draftBlocks('{\n  "a": "sin cerrar {\n  "b": [\n  1 ] }\n}').length).toBe(2);
    expect(draftBlocks('] } [\n')).toEqual([]);
  });

  it('con líneas iguales, la posición del cursor dice cuál se ha borrado', () => {
    expect(textChange('ab\nab\n', 'ab\n', 0)).toEqual({ start: 0, removed: 'ab\n', inserted: '' });
    expect(textChange('ab\nab\n', 'ab\n', 3)).toEqual({ start: 3, removed: 'ab\n', inserted: '' });
  });

  it('contrae y expande sin cambiar el texto ni los números de línea', () => {
    const draft = new JsonDraft(TEXT);
    foldLine(draft, 3);
    foldLine(draft, 2);
    expect(draft.visibleText).toBe('{\n  "items": […],\n  "title": "a{b"\n}');
    expect(draft.lines.map((draftLine) => draftLine.line)).toEqual([1, 2, 13, 14]);
    expect(draft.text).toBe(TEXT);
    // Lo contraído por dentro sigue contraído
    draft.unfoldAt(draft.lineStart(2));
    expect(draft.lines.map((draftLine) => draftLine.line)).toEqual([1, 2, 3, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    draft.foldFrom(Infinity);
    expect(draft.visibleText).toBe(TEXT);
  });

  it('convierte las posiciones entre el texto visible y el completo', () => {
    const draft = new JsonDraft(TEXT);
    draft.foldFrom(1);
    for (let offset = 0; offset <= draft.visibleText.length; offset++) {
      expect(draft.toVisible(draft.toFull(offset))).toBe(offset);
    }
    expect(draft.toFull(draft.visibleText.length)).toBe(TEXT.length);
  });

  it('lo escrito fuera de un bloque contraído conserva su contenido', () => {
    const draft = new JsonDraft(TEXT);
    foldLine(draft, 2);
    const before = draft.visibleText.indexOf('"items"');
    typeVisible(draft, before, before, '"x": 0, ');
    const after = draft.visibleText.indexOf('a{b');
    typeVisible(draft, after, after + 3, 'fin');
    expect(JSON.parse(draft.text)).toEqual({ x: 0, items: [{ id: 1 }, { id: 1 }, { id: 2 }], title: 'fin' });
    expect(draft.visibleFolds.length).toBe(1);
  });

  it('borra el bloque contraído que se ha seleccionado, aunque haya otro igual al lado', () => {
    const draft = new JsonDraft(TEXT.replace('"id": 1', '"id": 0'));
    [3, 6, 9].forEach((line) => foldLine(draft, line));
    const start = draft.visibleText.indexOf('{…}');
    typeVisible(draft, start, draft.visibleText.indexOf('{…}', start + 1), '');
    expect((JSON.parse(draft.text) as { items: unknown }).items).toEqual([{ id: 1 }, { id: 2 }]);
    expect(draft.visibleFolds.length).toBe(2);
  });

  it('la tecla de borrar junto a «…» expande el bloque en vez de borrarlo', () => {
    const draft = new JsonDraft(TEXT);
    foldLine(draft, 2);
    const placeholder = draft.visibleText.indexOf('…');
    typeVisible(draft, placeholder, placeholder + 1, '', placeholder + 1);
    expect(draft.text).toBe(TEXT);
    expect(draft.visibleText).toBe(TEXT);
  });

  it('deshace y repite, palabra a palabra, sin perder lo contraído', () => {
    const draft = new JsonDraft(TEXT);
    foldLine(draft, 2);
    let caret = draft.visibleText.indexOf('a{b');
    for (const letter of 'uno dos') typeVisible(draft, caret, caret++, letter);
    const typed = draft.text;
    expect(typed).toContain('uno dosa{b');
    draft.undo();
    draft.undo();
    expect(draft.text).toContain('unoa{b');
    draft.undo();
    expect(draft.text).toBe(TEXT);
    expect(draft.undo()).toBeNull();
    while (draft.redo());
    expect(draft.text).toBe(typed);
    expect(draft.visibleFolds.length).toBe(1);
  });

  it('un acento se deshace con su palabra', () => {
    const draft = new JsonDraft('');
    typeVisible(draft, 0, 0, 't');
    typeVisible(draft, 1, 1, '´');
    typeVisible(draft, 1, 2, 'ú');
    expect(draft.text).toBe('tú');
    draft.undo();
    expect(draft.text).toBe('');
  });

  it('los trozos coloreados forman el texto visible', () => {
    const draft = new JsonDraft(TEXT);
    draft.foldFrom(1);
    const { segments } = highlightJson(TEXT, 'id', 0);
    const visible = draft.visibleSegments(segments).map((segment) => segment.text).join('');
    expect(visible).toBe(draft.visibleText + '\n ');
  });
});
