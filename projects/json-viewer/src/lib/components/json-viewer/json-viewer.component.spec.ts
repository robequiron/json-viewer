import { ChangeDetectionStrategy, Component, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { JsonViewerComponent } from './json-viewer.component';
import { JV_TEXTS, JV_TEXTS_EN } from '../../i18n/json-viewer.i18n';
import { JsonViewerModule } from '../../json-viewer.module';
import { JvCopyEvent } from '../../models/copy.model';
import { JvLineAction, JvLineActionEvent } from '../../models/line-action.model';
import { JvRegion } from '../../models/region.model';
import { JvSchema } from '../../models/schema.model';
import { JvTexts } from '../../models/texts.model';

const SAMPLE = {
  config: { columns: [{ name: 'uno' }, { name: 'dos' }], visible: true },
  title: 'Hola',
};

/** Aplicación que solo se vuelve a pintar cuando se le pide, como las de Angular sin zone.js. */
@Component({
  standalone: true,
  imports: [JsonViewerModule],
  template: '<jv-json-viewer [value]="value"></jv-json-viewer>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class OnPushHostComponent {
  @ViewChild(JsonViewerComponent) viewer!: JsonViewerComponent;
  readonly value = SAMPLE;
}

describe('JsonViewerComponent', () => {
  let fixture: ComponentFixture<JsonViewerComponent>;
  let viewer: JsonViewerComponent;
  let host: HTMLElement;

  /** Crea el visor con los inputs indicados. */
  function createViewer(inputs: Partial<JsonViewerComponent>): void {
    fixture = TestBed.createComponent(JsonViewerComponent);
    viewer = fixture.componentInstance;
    host = fixture.nativeElement as HTMLElement;
    setInputs(inputs);
  }

  /** Cambia inputs como lo haría una plantilla y vuelve a pintar. */
  function setInputs(inputs: Partial<JsonViewerComponent>): void {
    Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
  }

  /** Bloque pintado de un puntero, o null si está plegado. */
  function blockAt(pointer: string): HTMLElement | null {
    return host.querySelector(`[data-pointer="${pointer}"]`);
  }

  function click(selector: string, parent: Element | null = host): void {
    parent!.querySelector<HTMLElement>(selector)!.click();
    fixture.detectChanges();
  }

  function pointers(): (string | null)[] {
    return Array.from(host.querySelectorAll('[data-pointer]')).map((block) => block.getAttribute('data-pointer'));
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [JsonViewerModule] });
  });

  describe('lectura', () => {
    it('sin datos enseña el texto vacío, y null es un dato', () => {
      createViewer({});
      expect(host.querySelector('.jv__empty')?.textContent).toBe('Sin datos.');
      setInputs({ value: null });
      expect(host.querySelector('.jv__null')?.textContent).toBe('null');
    });

    it('despliega los niveles de defaultDepth', () => {
      createViewer({ value: SAMPLE, defaultDepth: 1 });
      expect(pointers()).toEqual(['#', '#/config', '#/title']);
      expect(host.querySelector('.jv__summary')?.textContent).toBe('2 propiedades');
    });

    it('abre y cierra un bloque, y todos a la vez', () => {
      createViewer({ value: SAMPLE, defaultDepth: 1 });
      click('.jv__toggle', blockAt('#/config'));
      expect(blockAt('#/config/columns')).not.toBeNull();
      click('.jv__toggle', blockAt('#/config'));
      expect(blockAt('#/config/columns')).toBeNull();

      viewer.expandAll();
      fixture.detectChanges();
      expect(blockAt('#/config/columns/1/name')).not.toBeNull();
      viewer.collapseAll();
      fixture.detectChanges();
      expect(pointers()).toEqual(['#', '#/config', '#/title']);
    });

    it('la línea de expansión abre un nivel en cada paso y, tras el último, todo', () => {
      const deep = { first: { second: { third: { fourth: { fifth: 1 } } } } };
      createViewer({ value: deep, expansionLevels: 3, defaultDepth: 1, editable: true });
      const slider = host.querySelector<HTMLInputElement>('.jv-levels__input')!;
      const moveTo = (level: string): void => {
        slider.value = level;
        slider.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };
      expect(slider.value).toBe('1');
      moveTo('0');
      expect(pointers()).toEqual(['#']);
      expect(host.querySelector('.jv-levels__thumb')!.textContent).toBe('0');
      moveTo('2');
      expect(pointers()).toEqual(['#', '#/first', '#/first/second']);
      click('.jv__toggle', blockAt('#/first'));
      moveTo('3');
      expect(pointers().length).toBe(4);
      expect(slider.max).toBe('4');
      moveTo('4');
      expect(pointers().length).toBe(6);
      const thumbText = (): string => host.querySelector('.jv-levels__thumb')!.textContent!;
      expect(thumbText()).toBe('T');
      expect(slider.getAttribute('aria-valuetext')).toBe('Todo');
      setInputs({ lang: 'en' });
      expect(thumbText()).toBe('A');

      moveTo('2');
      viewer.edit('text');
      fixture.detectChanges();
      expect(viewer.visibleDraft).toContain('"second": {…}');
      moveTo('4');
      expect(viewer.visibleDraft).toBe(viewer.draft);
      setInputs({ expansionLevels: 0 });
      expect(host.querySelector('.jv-levels')).toBeNull();
    });

    it('selectedKey abre el camino y resalta el bloque', () => {
      createViewer({ value: SAMPLE, defaultDepth: 0, selectedKey: '#/config/columns/1' });
      expect(blockAt('#/config/columns/1')?.classList).toContain('jv__block--selected');
    });

    it('marca los errores y oculta los números de línea', () => {
      createViewer({ value: SAMPLE, errorPointers: new Set(['#/title']), showLineNumbers: false });
      expect(host.querySelectorAll('.jv__line--error').length).toBe(1);
      expect(host.querySelector('.jv__ln')).toBeNull();
    });

    it('emite el puntero al pulsar una clave', () => {
      createViewer({ value: SAMPLE });
      const selected: string[] = [];
      viewer.keySelect.subscribe((pointer) => selected.push(pointer));
      click('.jv__key', blockAt('#/title'));
      expect(selected).toEqual(['#/title']);
    });
  });

  describe('textos', () => {
    /** Etiquetas de accesibilidad de los botones de plegar que se ven. */
    function toggleLabels(): (string | null)[] {
      return Array.from(host.querySelectorAll('.jv__toggle')).map((toggle) => toggle.getAttribute('aria-label'));
    }

    it('los botones de plegar están en español por defecto', () => {
      createViewer({ value: SAMPLE, defaultDepth: 1 });
      expect(toggleLabels()).toEqual(['Contraer', 'Expandir']);
    });

    it('los botones de plegar siguen el idioma y las traducciones propias', () => {
      createViewer({ value: SAMPLE, defaultDepth: 1, lang: 'en' });
      expect(toggleLabels()).toEqual(['Collapse', 'Expand']);
      setInputs({ texts: { expand: 'Déplier', collapse: 'Replier' } });
      expect(toggleLabels()).toEqual(['Replier', 'Déplier']);
    });

    it('una traducción anterior, sin esos textos, conserva los de español', () => {
      const { expand: _expand, collapse: _collapse, ...olderTexts } = JV_TEXTS_EN;
      TestBed.overrideProvider(JV_TEXTS, { useValue: olderTexts as JvTexts });
      createViewer({ value: SAMPLE, defaultDepth: 1 });
      expect(toggleLabels()).toEqual(['Contraer', 'Expandir']);
      expect(host.querySelector('.jv__summary')?.textContent).toBe('2 properties');
    });
  });

  describe('búsqueda', () => {
    it('abre los bloques con resultados y pasa de uno a otro', () => {
      createViewer({ value: SAMPLE, defaultDepth: 0 });
      viewer.search('NAME');
      fixture.detectChanges();
      expect(viewer.matchStatus).toBe('1 de 2');
      expect(host.querySelectorAll('mark').length).toBe(2);
      viewer.goToMatch(-1);
      expect(viewer.matchStatus).toBe('2 de 2');
      viewer.goToMatch(1);
      expect(viewer.matchStatus).toBe('1 de 2');

      viewer.search('');
      fixture.detectChanges();
      expect(pointers()).toEqual(['#']);
    });

    it('recalcula los resultados al cambiar el JSON', () => {
      createViewer({ value: SAMPLE });
      viewer.search('uno');
      setInputs({ value: { other: 1 } });
      expect(viewer.matchStatus).toBe('Sin coincidencias');
    });
  });

  describe('ir a una línea', () => {
    // 1 {  2 config {  3 columns [  4 {  5 name uno  6 }  7 {  8 name dos  9 }  10 ]  11 visible  12 }  13 title  14 }
    function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    }

    function lineInput(): HTMLInputElement | null {
      return host.querySelector('.jv-tools__input');
    }

    function targetText(): (string | undefined)[] {
      return Array.from(host.querySelectorAll('.jv__line--target')).map((line) =>
        line.querySelector('.jv__ln')?.textContent?.trim()
      );
    }

    it('Ctrl + G y ⌘ + G piden el número, y Enter abre los bloques plegados y resalta la línea', () => {
      createViewer({ value: SAMPLE, defaultDepth: 0 });
      const json = host.querySelector<HTMLElement>('.jv')!;
      expect(press(json, { key: 'g', ctrlKey: true }).defaultPrevented).toBeTrue();
      expect(lineInput()!.placeholder).toBe('Línea, del 1 al 14');
      expect(document.activeElement).toBe(lineInput());
      lineInput()!.value = '8';
      press(lineInput()!, { key: 'Enter' });
      expect(lineInput()).toBeNull();
      expect(targetText()).toEqual(['8']);
      expect(blockAt('#/config/columns/1/name')!.querySelector('.jv__line--target')).not.toBeNull();
      expect(blockAt('#/config/columns/0/name')).toBeNull();
      expect(document.activeElement).toBe(json);

      expect(press(json, { key: 'g', metaKey: true }).defaultPrevented).toBeTrue();
      press(lineInput()!, { key: 'Escape' });
      expect(lineInput()).toBeNull();
      expect(targetText()).toEqual(['8']);
    });

    it('va a una línea de cierre, y fuera del JSON a la primera o a la última', () => {
      createViewer({ value: SAMPLE, defaultDepth: 0 });
      const targetOf = (line: number): (string | undefined)[] => {
        viewer.goToLine(line);
        fixture.detectChanges();
        return targetText();
      };
      expect(targetOf(10)).toEqual(['10']);
      expect(targetOf(99)).toEqual(['14']);
      expect(targetOf(-3)).toEqual(['1']);
      setInputs({ value: { other: 1 } });
      expect(targetText()).toEqual([]);
    });

    it('en edición pone el cursor al principio de la línea', () => {
      createViewer({ value: SAMPLE, editable: true });
      viewer.edit('text');
      fixture.detectChanges();
      const area = host.querySelector<HTMLTextAreaElement>('.jv-edit__area')!;
      press(area, { key: 'g', ctrlKey: true });
      lineInput()!.value = '11';
      click('.jv-tools__go');
      expect(viewer.visibleDraft.slice(area.selectionStart).startsWith('    "visible"')).toBeTrue();
      expect(document.activeElement).toBe(area);
      expect(host.querySelector('.jv-edit__target')).not.toBeNull();
      area.value = '{}';
      area.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(host.querySelector('.jv-edit__target')).toBeNull();
    });

    it('buscar e ir a la línea son dos botones: al abrir uno desaparece el otro, y al cerrar vuelven', () => {
      createViewer({ value: SAMPLE, defaultDepth: 0 });
      const buttons = (): number => host.querySelectorAll('.jv-tools__open').length;
      expect(buttons()).toBe(2);
      click('.jv-tools__open--search');
      expect(buttons()).toBe(0);
      const searchInput = host.querySelector<HTMLInputElement>('.jv-tools__input')!;
      expect(searchInput.type).toBe('search');
      expect(document.activeElement).toBe(searchInput);
      searchInput.value = 'uno';
      searchInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(viewer.matchStatus).toBe('1 de 1');

      press(searchInput, { key: 'g', ctrlKey: true });
      expect(host.querySelectorAll('.jv-tools__input').length).toBe(1);
      expect(lineInput()!.type).toBe('number');
      expect(viewer.query).toBe('');
      click('.jv-tools__close');
      expect(buttons()).toBe(2);

      viewer.search('uno');
      fixture.detectChanges();
      press(host.querySelector('.jv-tools__input')!, { key: 'Escape' });
      expect(buttons()).toBe(2);
      expect(viewer.matches).toEqual([]);
    });

    it('desactivado, sin datos o fuera del visor, el atajo es el del navegador', () => {
      createViewer({ value: SAMPLE, lineNavigation: false });
      expect(host.querySelector('.jv-tools__open--line')).toBeNull();
      expect(press(host.querySelector('.jv')!, { key: 'g', ctrlKey: true }).defaultPrevented).toBeFalse();
      setInputs({ lineNavigation: true });
      expect(press(document.body, { key: 'g', ctrlKey: true }).defaultPrevented).toBeFalse();
      setInputs({ value: undefined });
      expect(press(host, { key: 'g', ctrlKey: true }).defaultPrevented).toBeFalse();
      expect(lineInput()).toBeNull();
    });
  });

  it('los métodos que llama la aplicación piden pintar el visor', () => {
    const hostFixture = TestBed.createComponent(OnPushHostComponent);
    const hostElement = hostFixture.nativeElement as HTMLElement;
    hostFixture.detectChanges();
    const hostViewer = hostFixture.componentInstance.viewer;
    hostViewer.collapseAll();
    hostFixture.detectChanges();
    expect(hostElement.querySelector('[data-pointer="#/config/visible"]')).toBeNull();
    hostViewer.expandAll();
    hostFixture.detectChanges();
    expect(hostElement.querySelector('[data-pointer="#/config/visible"]')).not.toBeNull();
    hostViewer.goToLine(2);
    hostFixture.detectChanges();
    expect(hostElement.querySelector('.jv__line--target')).not.toBeNull();
    hostViewer.search('dos');
    hostFixture.detectChanges();
    expect(hostElement.querySelector('.jv__mark')).not.toBeNull();
  });

  describe('copiar', () => {
    /** Copia con los botones de una línea y devuelve lo que se ha emitido. */
    async function copyBoth(pointer: string): Promise<JvCopyEvent[]> {
      spyOn(navigator.clipboard, 'writeText').and.resolveTo();
      const events: JvCopyEvent[] = [];
      viewer.copied.subscribe((event) => events.push(event));
      const buttons = blockAt(pointer)!.querySelectorAll<HTMLElement>('.jv__copy');
      buttons[0].click();
      buttons[1].click();
      await fixture.whenStable();
      return events;
    }

    it('copia un texto tal cual y su ruta', async () => {
      createViewer({ value: SAMPLE });
      expect((await copyBoth('#/title')).map((event) => event.text)).toEqual(['Hola', 'title']);
    });

    it('el aviso «Copiado» se ve y se quita también dentro de un componente OnPush', async () => {
      spyOn(navigator.clipboard, 'writeText').and.resolveTo();
      const hostFixture = TestBed.createComponent(OnPushHostComponent);
      hostFixture.detectChanges();
      const button = (hostFixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.jv__copy')!;
      jasmine.clock().install();
      try {
        button.click();
        // El clic ya pide pintar: se gasta antes de que acabe la copia
        hostFixture.detectChanges();
        await Promise.resolve();
        await Promise.resolve();
        hostFixture.detectChanges();
        expect(button.title).toBe('Copiado');
        jasmine.clock().tick(1500);
        hostFixture.detectChanges();
        expect(button.title).not.toBe('Copiado');
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('copia un objeto como JSON formateado', async () => {
      createViewer({ value: { list: [1] } });
      expect((await copyBoth('#/list'))[0].text).toBe('[\n  1\n]');
    });

    it('con una clave vacía copia su valor, no el del objeto que la contiene', async () => {
      createViewer({ value: { '': 'vacía', other: 1 } });
      expect((await copyBoth('#/')).map((event) => event.text)).toEqual(['vacía', '[""]']);
    });
  });

  describe('acciones y tramos', () => {
    it('filtra las acciones por tipo, clave y raíz, y emite los datos de la línea', () => {
      const actions: JvLineAction[] = [
        { name: 'toggleBoolean', keys: ['visible'] },
        { name: 'newFile', kinds: ['array'] },
        { name: 'root', kinds: ['object'], showOnRoot: true },
      ];
      createViewer({ value: SAMPLE, actions });
      const namesAt = (pointer: string): (string | undefined)[] =>
        Array.from(blockAt(pointer)!.querySelector('.jv__line')!.querySelectorAll('.jv__action')).map((button) =>
          button.textContent?.trim()
        );
      expect(namesAt('#')).toEqual(['root']);
      expect(namesAt('#/config/visible')).toEqual(['toggleBoolean']);
      expect(namesAt('#/title')).toEqual([]);

      const events: JvLineActionEvent[] = [];
      viewer.lineAction.subscribe((event) => events.push(event));
      click('.jv__action', blockAt('#/config/columns'));
      expect(events).toEqual([
        {
          action: actions[1],
          pointer: '#/config/columns',
          path: 'config.columns',
          key: 'columns',
          value: SAMPLE.config.columns,
        },
      ]);
    });

    it('muestra como máximo 4 acciones y avisa', () => {
      const warning = spyOn(console, 'warn');
      createViewer({ value: SAMPLE, actions: ['1', '2', '3', '4', '5'].map((name) => ({ name })) });
      expect(viewer.limitedActions.length).toBe(4);
      expect(warning).toHaveBeenCalledTimes(1);
    });

    it('pinta la etiqueta de un tramo y emite el tramo al pulsarla', () => {
      const region: JvRegion = { pointer: '#/config', label: 'config.json', data: 7 };
      createViewer({ value: SAMPLE, regions: [region] });
      const selected: JvRegion[] = [];
      viewer.regionSelect.subscribe((selectedRegion) => selected.push(selectedRegion));
      expect(host.querySelector('.jv__region')?.textContent?.trim()).toBe('config.json');
      click('.jv__region');
      expect(selected).toEqual([region]);
    });
  });

  describe('edición', () => {
    function type(text: string): void {
      const area = host.querySelector<HTMLTextAreaElement>('.jv-edit__area')!;
      area.value = text;
      area.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    function startEditing(): void {
      createViewer({ value: SAMPLE, editable: true, editMode: 'text', defaultDepth: 5 });
      viewer.edit();
      fixture.detectChanges();
    }

    it('no entra en edición si no es editable', () => {
      createViewer({ value: SAMPLE });
      viewer.edit();
      expect(viewer.editing).toBeFalse();
    });

    it('aplica un JSON válido y vuelve a lectura', () => {
      startEditing();
      const edited: unknown[] = [];
      viewer.valueEdit.subscribe((value) => edited.push(value));
      type('{"nuevo": 1}');
      click('.jv-edit__btn--primary');
      expect(edited).toEqual([{ nuevo: 1 }]);
      expect(viewer.editing).toBeFalse();
    });

    it('no aplica un JSON con error y marca su línea en rojo', () => {
      startEditing();
      const edited: unknown[] = [];
      viewer.valueEdit.subscribe((value) => edited.push(value));
      type('{\n  "a": 1,\n  "b": }');
      expect(host.querySelector<HTMLButtonElement>('.jv-edit__btn--primary')!.disabled).toBeTrue();
      expect(host.querySelector('.jv-edit__ln--error')?.textContent).toBe('3');
      expect(viewer.applyEdit()).toBeFalse();
      expect(edited).toEqual([]);
    });

    it('no aplica claves repetidas y marca su línea', () => {
      startEditing();
      type('{\n  "a": 1,\n  "a": 2\n}');
      expect(viewer.draftError).toContain('Clave repetida «a»');
      expect(host.querySelector('.jv-edit__ln--error')?.textContent).toBe('3');
      expect(viewer.applyEdit()).toBeFalse();
    });

    it('Esc cancela, Tab inserta dos espacios y Ctrl + Enter aplica', () => {
      startEditing();
      const press = (init: KeyboardEventInit): void => {
        host.querySelector('.jv-edit__area')!.dispatchEvent(new KeyboardEvent('keydown', init));
        fixture.detectChanges();
      };
      type('1');
      host.querySelector<HTMLTextAreaElement>('.jv-edit__area')!.setSelectionRange(0, 0);
      press({ key: 'Tab' });
      expect(viewer.draft).toBe('  1');
      press({ key: 'Escape' });
      expect(viewer.editing).toBeFalse();

      viewer.edit();
      fixture.detectChanges();
      const edited: unknown[] = [];
      viewer.valueEdit.subscribe((value) => edited.push(value));
      press({ key: 'Enter', ctrlKey: true });
      expect(edited).toEqual([SAMPLE]);
    });

    describe('contraer', () => {
      const visibleText = (): string => editArea().value;

      function editArea(): HTMLTextAreaElement {
        return host.querySelector<HTMLTextAreaElement>('.jv-edit__area')!;
      }

      /** Botón de contraer o expandir de una línea que se ve. */
      function toggleOf(line: number): HTMLButtonElement | null {
        const rows = Array.from(host.querySelectorAll('.jv-edit__row'));
        return rows.find((row) => row.textContent === String(line))!.querySelector('button');
      }

      it('la flecha de la línea contrae el bloque y, al aplicar, el JSON sale completo', () => {
        startEditing();
        expect(toggleOf(4)!.getAttribute('aria-expanded')).toBe('true');
        expect(toggleOf(5)).toBeNull();
        toggleOf(2)!.click();
        fixture.detectChanges();
        expect(visibleText()).toBe('{\n  "config": {…},\n  "title": "Hola"\n}');
        expect(host.querySelector('.jv-edit__ln')!.textContent).toBe('1' + '2' + '13' + '14');
        expect(host.querySelector('.jv-edit__highlight')!.textContent).toBe(visibleText() + '\n ');
        const edited: unknown[] = [];
        viewer.valueEdit.subscribe((value) => edited.push(value));
        type(visibleText().replace('Hola', 'Adiós'));
        click('.jv-edit__btn--primary');
        expect(edited).toEqual([{ ...SAMPLE, title: 'Adiós' }]);
      });

      it('«Contraer todo» y «Expandir todo» funcionan al editar', () => {
        startEditing();
        viewer.collapseAll();
        fixture.detectChanges();
        expect(host.querySelectorAll('.jv-edit__fold').length).toBe(1);
        viewer.expandAll();
        fixture.detectChanges();
        expect(visibleText()).toBe(viewer.draft);
      });

      it('buscar e ir a una línea expanden el bloque que las oculta', () => {
        startEditing();
        viewer.collapseAll();
        viewer.goToLine(5);
        fixture.detectChanges();
        expect(viewer.draft.split('\n')[4]).toContain('uno');
        expect(visibleText()).toContain('uno');
        viewer.collapseAll();
        viewer.search('dos');
        fixture.detectChanges();
        expect(host.querySelector('.jv__mark--current')?.textContent).toBe('dos');
      });

      it('copiar y cortar se llevan lo contraído, y Ctrl + Z lo devuelve', () => {
        startEditing();
        viewer.collapseAll();
        fixture.detectChanges();
        const clipboardData = new DataTransfer();
        editArea().setSelectionRange(0, visibleText().length);
        editArea().dispatchEvent(new ClipboardEvent('copy', { clipboardData }));
        expect(JSON.parse(clipboardData.getData('text/plain'))).toEqual(SAMPLE);
        editArea().dispatchEvent(new ClipboardEvent('cut', { clipboardData }));
        expect(viewer.draft).toBe('');
        editArea().dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
        expect(JSON.parse(viewer.draft)).toEqual(SAMPLE);
      });

      it('los atajos de VS Code contraen y expanden el bloque del cursor', () => {
        startEditing();
        const inside = viewer.draft.indexOf('"visible"');
        editArea().setSelectionRange(inside, inside);
        editArea().dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', ctrlKey: true, shiftKey: true }));
        expect(visibleText()).toContain('"config": {…}');
        editArea().dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketRight', metaKey: true, altKey: true }));
        expect(visibleText()).toBe(viewer.draft);
      });

      it('marca el error de un bloque contraído en la línea que se ve, y sin números quedan las flechas', () => {
        startEditing();
        viewer.onDraftInput('{\n  "a": {\n    "b": 1,\n    "b": 2\n  }\n}');
        viewer.collapseAll();
        fixture.detectChanges();
        expect(host.querySelector('.jv-edit__ln--error')?.textContent).toBe('2');
        setInputs({ showLineNumbers: false });
        expect(host.querySelector('.jv-edit__number')).toBeNull();
        expect(host.querySelectorAll('.jv-edit__toggle').length).toBe(2);
      });
    });
  });

  describe('esquema', () => {
    const CONFIG = { theme: 'dark', color: '#d5d4ce', visible: true, columns: 3, title: 'Hola', tags: ['a'], size: null };
    const SCHEMA: JvSchema = {
      properties: {
        theme: { enum: ['light', 'dark'] },
        color: { type: 'string', format: 'color' },
        visible: { type: 'boolean' },
        columns: { type: 'integer', minimum: 1, maximum: 12 },
        title: { type: 'string', minLength: 2 },
        tags: { type: 'array', maxItems: 2, items: { type: 'string', default: 'b' } },
        size: { oneOf: [{ const: 's', title: 'Pequeño' }, { const: 'l', title: 'Grande' }, { type: 'null' }] },
      },
    };
    let edited: unknown[];

    /** Visor en edición visual cuyo JSON se actualiza al aplicar, como en una aplicación. */
    function createEditable(value: unknown = CONFIG, schema: JvSchema | null = SCHEMA): void {
      edited = [];
      createViewer({ value, schema, editable: true });
      viewer.edit();
      fixture.detectChanges();
      viewer.valueEdit.subscribe((newValue) => {
        edited.push(newValue);
        setInputs({ value: newValue });
      });
    }

    function controlAt<Control extends HTMLElement>(pointer: string, selector = 'input'): Control {
      return blockAt(pointer)!.querySelector<Control>(selector)!;
    }

    function change(control: HTMLInputElement | HTMLSelectElement, value: string): void {
      control.value = value;
      control.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }

    it('elige un valor de una lista, con el nombre que le da el esquema', () => {
      createEditable();
      const theme = controlAt<HTMLSelectElement>('#/theme', 'select');
      expect(theme.selectedOptions[0].textContent).toBe('"dark"');
      change(theme, '0');
      expect(viewer.shownValue).toEqual({ ...CONFIG, theme: 'light' });
      expect(theme.selectedOptions[0].textContent).toBe('"light"');
      expect(CONFIG.theme).toBe('dark');

      const size = controlAt<HTMLSelectElement>('#/size', 'select');
      expect(Array.from(size.options).map((option) => option.textContent)).toEqual(['"s" · Pequeño', '"l" · Grande', 'null']);
      change(size, '1');
      expect(edited).toEqual([]);
      click('.jv-edit__btn--primary');
      expect(edited).toEqual([{ ...CONFIG, theme: 'light', size: 'l' }]);
      expect(blockAt('#/theme')!.textContent).toContain('"light"');
    });

    it('un valor fuera de la lista se marca y se enseña hasta que se elige otro', () => {
      createEditable({ theme: 'blue' });
      const line = blockAt('#/theme')!.querySelector('.jv__line')!;
      expect(line.classList).toContain('jv__line--error');
      expect(line.getAttribute('title')).toBe('Tiene que ser uno de estos valores: "light", "dark"');
      expect(controlAt<HTMLSelectElement>('#/theme', 'select').selectedOptions[0].textContent).toBe('"blue"');
      change(controlAt<HTMLSelectElement>('#/theme', 'select'), '1');
      expect(host.querySelector('.jv__line--error')).toBeNull();
    });

    it('cambia un booleano con su casilla', () => {
      createEditable();
      const checkbox = controlAt<HTMLInputElement>('#/visible');
      expect(checkbox.checked).toBeTrue();
      checkbox.click();
      fixture.detectChanges();
      expect(viewer.shownValue).toEqual({ ...CONFIG, visible: false });
      expect(checkbox.checked).toBeFalse();
    });

    it('cambia un color y conserva su opacidad', () => {
      createEditable();
      expect(controlAt<HTMLInputElement>('#/color').value).toBe('#d5d4ce');
      change(controlAt('#/color'), '#112233');
      expect(viewer.shownValue).toEqual({ ...CONFIG, color: '#112233' });
      createEditable({ color: '#ff000080' });
      change(controlAt('#/color'), '#112233');
      expect(viewer.shownValue).toEqual({ color: '#11223380' });
    });

    it('guarda un número solo si cumple el esquema', () => {
      createEditable();
      const columns = controlAt<HTMLInputElement>('#/columns');
      change(columns, '13');
      expect(viewer.shownValue).toEqual(CONFIG);
      expect(blockAt('#/columns')!.querySelector('.jv__field-error')?.textContent).toBe('Tiene que ser 12 o menos');
      expect(host.querySelector<HTMLButtonElement>('.jv-edit__btn--primary')!.disabled).toBeTrue();
      expect(viewer.applyEdit()).toBeFalse();
      change(columns, '');
      expect(viewer.shownValue).toEqual(CONFIG);
      columns.value = '5';
      columns.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(host.querySelector<HTMLButtonElement>('.jv-edit__btn--primary')!.disabled).toBeFalse();
      change(columns, '5');
      expect(viewer.shownValue).toEqual({ ...CONFIG, columns: 5 });
      expect(columns.value).toBe('5');
      expect(host.querySelector('.jv__field-error')).toBeNull();
    });

    it('en un texto, Enter guarda y Esc deshace', () => {
      createEditable();
      const title = controlAt<HTMLInputElement>('#/title');
      const press = (key: string): void => {
        title.dispatchEvent(new KeyboardEvent('keydown', { key }));
        fixture.detectChanges();
      };
      title.value = 'X';
      press('Enter');
      expect(host.querySelector('.jv__field-error')?.textContent).toBe('Longitud mínima: 2');
      press('Escape');
      expect(title.value).toBe('Hola');
      expect(host.querySelector('.jv__field-error')).toBeNull();
      title.value = 'Adiós';
      press('Enter');
      expect(viewer.shownValue).toEqual({ ...CONFIG, title: 'Adiós' });
      title.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(viewer.editing).toBeFalse();
      expect(edited).toEqual([]);
    });

    it('añade y quita elementos de un array dentro de sus límites', () => {
      createEditable();
      click('.jv__add', blockAt('#/tags'));
      expect(viewer.shownValue).toEqual({ ...CONFIG, tags: ['a', 'b'] });
      expect(blockAt('#/tags')!.querySelector('.jv__add')).toBeNull();
      click('.jv__remove', blockAt('#/tags/0'));
      expect(viewer.shownValue).toEqual({ ...CONFIG, tags: ['b'] });
    });

    it('Cancelar deja el JSON como estaba, y un JSON nuevo no pisa lo que se está editando', () => {
      createEditable();
      change(controlAt('#/columns'), '5');
      setInputs({ value: { ...CONFIG, columns: 7 } });
      expect(viewer.shownValue).toEqual({ ...CONFIG, columns: 5 });
      viewer.cancelEdit();
      fixture.detectChanges();
      expect(edited).toEqual([]);
      expect(blockAt('#/columns')!.textContent).toContain('7');
    });

    it('con edición permitida, pero sin empezarla, no se puede cambiar nada', () => {
      createViewer({ value: CONFIG, schema: SCHEMA, editable: true });
      expect(host.querySelector('.jv input, .jv select, .jv__add, .jv__remove')).toBeNull();
    });

    it('sin esquema, o donde no dice nada, cada valor se edita según su tipo', () => {
      createEditable({ name: 'uno', size: 2, active: true, list: [1, 2], nothing: null }, null);
      change(controlAt('#/name'), 'dos');
      change(controlAt('#/size'), '');
      expect(viewer.draftError).toBe('Tiene que ser de tipo number');
      change(controlAt('#/size'), '2.5');
      controlAt<HTMLInputElement>('#/active').click();
      fixture.detectChanges();
      click('.jv__remove', blockAt('#/list/0'));
      viewer.applyEdit();
      expect(edited).toEqual([{ name: 'dos', size: 2.5, active: false, list: [2], nothing: null }]);

      createEditable({ theme: 'dark', other: 'x', fixed: { deep: 1 } }, { properties: { fixed: { readOnly: true } } });
      expect(controlAt('#/other')).not.toBeNull();
      expect(controlAt('#/fixed/deep')).toBeNull();
    });

    it('con un array de objetos seleccionado, solo se editan sus propiedades comunes, en todos a la vez', () => {
      const coaches = [
        { id: 1, wifi: true, seats: 64, place: { city: 'a', zip: 1 }, tags: ['x'] },
        { id: 2, wifi: false, state: 'ok', place: { city: 'b' }, tags: [] },
      ];
      createEditable({ coaches, other: 'x' }, null);
      viewer.expandAll();
      fixture.detectChanges();
      expect(controlAt<HTMLInputElement>('#/coaches/0/seats').disabled).toBeFalse();
      const selected: string[] = [];
      viewer.keySelect.subscribe((pointer) => selected.push(pointer));
      click('.jv__key', blockAt('#/coaches'));
      expect(selected).toEqual(['#/coaches']);
      expect(blockAt('#/coaches')!.classList).toContain('jv__block--selected');
      const isDisabled = (pointer: string): boolean => controlAt<HTMLInputElement>(pointer).disabled;
      expect(['0/seats', '1/state', '0/place/zip', '0/tags/0'].map((path) => isDisabled(`#/coaches/${path}`))).toEqual([true, true, true, true]);
      expect(['0/id', '1/wifi', '1/place/city'].map((path) => isDisabled(`#/coaches/${path}`))).toEqual([false, false, false]);
      expect(isDisabled('#/other')).toBeFalse();
      expect(blockAt('#/coaches/0/seats')!.querySelector('.jv__line--locked')).not.toBeNull();
      expect(host.querySelector('.jv-edit__status')!.textContent).toContain('los 2 elementos de «coaches»');

      change(controlAt('#/coaches/1/place/city'), 'c');
      controlAt<HTMLInputElement>('#/coaches/0/wifi').click();
      fixture.detectChanges();
      click('.jv__key', blockAt('#/coaches'));
      expect(isDisabled('#/coaches/0/seats')).toBeFalse();
      change(controlAt('#/coaches/0/id'), '7');
      viewer.applyEdit();
      expect(edited).toEqual([{
        coaches: [
          { ...coaches[0], id: 7, wifi: false, place: { city: 'c', zip: 1 } },
          { ...coaches[1], wifi: false, place: { city: 'c' } },
        ],
        other: 'x',
      }]);
    });

    it('un identificador se edita por separado, pero no en grupo, y avisa si se repite', () => {
      const schema: JvSchema = { items: { properties: { id: { type: 'integer', 'x-identifier': true } } } };
      createEditable([{ id: 1, wifi: true }, { id: 2, wifi: true }], schema);
      viewer.selectKey(viewer.root!);
      fixture.detectChanges();
      expect(controlAt<HTMLInputElement>('#/0/id').disabled).toBeTrue();
      expect(blockAt('#/0/id')!.querySelector('.jv__line')!.getAttribute('title')).toContain('es un identificador');
      expect(controlAt<HTMLInputElement>('#/0/wifi').disabled).toBeFalse();
      viewer.selectKey(viewer.root!);
      fixture.detectChanges();
      change(controlAt('#/0/id'), '2');
      expect(blockAt('#/1/id')!.querySelector('.jv__line--error')!.getAttribute('title')).toBe('Identificador repetido: 2');
      expect(viewer.draftWarning).toContain('Identificador repetido: 2');
      expect(viewer.applyEdit()).toBeTrue();
      expect(edited).toEqual([[{ id: 2, wifi: true }, { id: 2, wifi: true }]]);
    });

    it('Visual y Texto comparten los cambios, y con un error en el texto no se cambia', () => {
      createEditable();
      change(controlAt('#/columns'), '5');
      const [visualButton, textButton] = Array.from(host.querySelectorAll<HTMLButtonElement>('.jv-edit__mode'));
      textButton.click();
      fixture.detectChanges();
      expect(JSON.parse(viewer.draft)).toEqual({ ...CONFIG, columns: 5 });
      expect(visualButton.isConnected).toBeFalse();
      viewer.onDraftInput('{"columns": 5, ');
      fixture.detectChanges();
      expect(host.querySelector<HTMLButtonElement>('.jv-edit__mode')!.disabled).toBeTrue();
      viewer.onDraftInput('{"columns": 5, "nueva": "x"}');
      fixture.detectChanges();
      click('.jv-edit__mode');
      expect(controlAt<HTMLInputElement>('#/nueva').value).toBe('x');
      viewer.applyEdit();
      expect(edited).toEqual([{ columns: 5, nueva: 'x' }]);
    });

    describe('deshacer', () => {
      function button(action: 'undo' | 'redo'): HTMLButtonElement | null {
        return host.querySelector(`.jv-tools__open--${action}`);
      }

      function isAvailable(action: 'undo' | 'redo'): boolean {
        return button(action)?.getAttribute('aria-disabled') === 'false';
      }

      function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
      }

      /** Aplica un cambio de `columns`, y la aplicación lo acepta. */
      function applyColumns(columns: number): void {
        viewer.edit();
        fixture.detectChanges();
        change(controlAt('#/columns'), String(columns));
        click('.jv-edit__btn--primary');
      }

      it('en modo lectura vuelve, uno a uno, a los JSON de antes de aplicar, y los rehace', () => {
        createEditable({ columns: 1 });
        viewer.cancelEdit();
        fixture.detectChanges();
        expect([isAvailable('undo'), isAvailable('redo')]).toEqual([false, false]);
        button('undo')!.click();
        applyColumns(2);
        applyColumns(3);
        edited.length = 0;
        click('.jv-tools__open--undo');
        click('.jv-tools__open--undo');
        expect(edited).toEqual([{ columns: 2 }, { columns: 1 }]);
        expect(viewer.value).toEqual({ columns: 1 });
        expect([isAvailable('undo'), isAvailable('redo')]).toEqual([false, true]);
        press(host.querySelector('.jv')!, { key: 'Z', metaKey: true, shiftKey: true });
        expect(viewer.value).toEqual({ columns: 2 });
        press(host.querySelector('.jv')!, { key: 'z', ctrlKey: true });
        expect(viewer.value).toEqual({ columns: 1 });
        applyColumns(5);
        expect(isAvailable('redo')).toBeFalse();
      });

      it('un JSON distinto de la aplicación borra el historial, y aplicar sin cambios no lo toca', () => {
        createEditable({ columns: 1 });
        click('.jv-edit__btn--primary');
        expect(viewer.canUndo).toBeFalse();
        applyColumns(2);
        setInputs({ value: { columns: 2 } });
        expect(viewer.canUndo).toBeTrue();
        setInputs({ value: { columns: 8 } });
        expect(viewer.canUndo).toBeFalse();
      });

      it('si la aplicación no acepta el cambio, no hay nada que deshacer', () => {
        createViewer({ value: { columns: 1 }, schema: SCHEMA, editable: true });
        applyColumns(2);
        expect(viewer.canUndo).toBeFalse();
      });

      it('en la edición visual deshace los cambios sin aplicar, también los de un grupo de una vez', () => {
        const cars = [{ seats: 1 }, { seats: 2 }];
        createEditable({ cars }, null);
        viewer.expandAll();
        fixture.detectChanges();
        click('[data-pointer="#/cars"] > .jv__line .jv__key');
        change(controlAt('#/cars/0/seats'), '9');
        expect(viewer.shownValue).toEqual({ cars: [{ seats: 9 }, { seats: 9 }] });
        click('.jv-tools__open--undo');
        expect(viewer.shownValue).toEqual({ cars });
        expect(controlAt<HTMLInputElement>('#/cars/1/seats').value).toBe('2');
        click('.jv-tools__open--redo');
        expect(viewer.shownValue).toEqual({ cars: [{ seats: 9 }, { seats: 9 }] });
        expect(edited).toEqual([]);
        viewer.cancelEdit();
        fixture.detectChanges();
        expect(viewer.canUndo).toBeFalse();
      });

      it('mientras se escribe en una casilla, Ctrl + Z es el del navegador', () => {
        createEditable({ columns: 1 });
        change(controlAt('#/columns'), '2');
        const input = controlAt<HTMLInputElement>('#/columns');
        input.value = '4';
        expect(press(input, { key: 'z', ctrlKey: true }).defaultPrevented).toBeFalse();
        input.value = '2';
        expect(press(input, { key: 'z', ctrlKey: true }).defaultPrevented).toBeTrue();
        expect(viewer.shownValue).toEqual({ columns: 1 });
      });

      it('en el texto usa su historial, y pasar de una forma a otra se deshace como un cambio', () => {
        createEditable({ columns: 1 });
        viewer.changeEditMode('text');
        viewer.onDraftInput('{"columns": 2}');
        fixture.detectChanges();
        click('.jv-tools__open--undo');
        expect(JSON.parse(viewer.draft)).toEqual({ columns: 1 });
        click('.jv-tools__open--redo');
        viewer.changeEditMode('visual');
        fixture.detectChanges();
        click('.jv-tools__open--undo');
        expect(viewer.shownValue).toEqual({ columns: 1 });
      });

      it('los botones solo están si se puede editar y no se han quitado', () => {
        createViewer({ value: { columns: 1 } });
        expect(button('undo')).toBeNull();
        setInputs({ editable: true });
        expect(button('undo')).not.toBeNull();
        setInputs({ undoable: false });
        expect(button('undo')).toBeNull();
      });
    });

    describe('mover y ordenar propiedades', () => {
      const keysAt = (pointer: string): string[] =>
        Object.keys((pointer === '#' ? viewer.shownValue : (viewer.shownValue as Record<string, object>)[pointer.slice(2)]) as object);

      function point(type: string, target: EventTarget, clientY: number, init: PointerEventInit = {}): void {
        const event = new PointerEvent(type, { bubbles: true, cancelable: true, clientY, pointerId: 1, ...init });
        target.dispatchEvent(event);
        fixture.detectChanges();
      }

      /** Arrastra una clave hasta la mitad superior o inferior de otro bloque, sin soltarla. */
      function dragOver(pointer: string, overPointer: string, part: 'top' | 'bottom', selector = '.jv__key'): number {
        const handle = blockAt(pointer)!.querySelector(selector)!;
        const { top, bottom } = blockAt(overPointer)!.getBoundingClientRect();
        const clientY = part === 'top' ? top + 2 : bottom - 2;
        point('pointerdown', handle, handle.getBoundingClientRect().top + 5);
        point('pointermove', document, clientY);
        return clientY;
      }

      beforeEach(() => {
        createEditable({ b: 1, d: { z: 1, y: 2 }, a: 2, C: [{ n: 1, m: 2 }, { n: 1, m: 2 }] }, null);
        document.body.appendChild(host);
        viewer.expandAll();
        fixture.detectChanges();
      });

      it('arrastrar una clave la mueve dentro de su nivel, y se puede deshacer y aplicar', () => {
        const clientY = dragOver('#/a', '#/b', 'top');
        expect(host.querySelector('.jv__drop')?.parentElement).toBe(blockAt('#/b'));
        expect(blockAt('#/a')!.classList).toContain('jv__block--dragged');
        point('pointerup', document, clientY);
        expect(keysAt('#')).toEqual(['a', 'b', 'd', 'C']);
        expect(host.querySelector('.jv__drop, .jv__block--dragged')).toBeNull();
        click('.jv-tools__open--undo');
        expect(keysAt('#')).toEqual(['b', 'd', 'a', 'C']);
        click('.jv-tools__open--redo');
        click('.jv-edit__btn--primary');
        expect(Object.keys(edited[0] as object)).toEqual(['a', 'b', 'd', 'C']);
        // También cuenta como un cambio aplicado, aunque solo varíe el orden
        click('.jv-tools__open--undo');
        expect(keysAt('#')).toEqual(['b', 'd', 'a', 'C']);
      });

      it('hacia abajo, con el asa, y nunca fuera de su objeto', () => {
        point('pointerup', document, dragOver('#/b', '#/C', 'bottom', '.jv__grip'));
        expect(keysAt('#')).toEqual(['d', 'a', 'C', 'b']);
        point('pointerup', document, dragOver('#/d/z', '#/b', 'bottom'));
        expect(keysAt('#/d')).toEqual(['y', 'z']);
        expect(keysAt('#')).toEqual(['d', 'a', 'C', 'b']);
      });

      it('Esc deja la propiedad en su sitio sin salir de la edición, y una pulsación sin mover no arrastra', () => {
        const clientY = dragOver('#/a', '#/b', 'top');
        host.querySelector('.jv')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        point('pointerup', document, clientY);
        expect(viewer.editing).toBeTrue();
        const key = blockAt('#/a')!.querySelector('.jv__key')!;
        point('pointerdown', key, 10);
        point('pointermove', document, 12);
        point('pointerup', document, 12);
        expect(keysAt('#')).toEqual(['b', 'd', 'a', 'C']);
        expect(viewer.canUndo).toBeFalse();
      });

      it('las flechas mueven la propiedad del asa, que conserva el foco', () => {
        const grip = blockAt('#/a')!.querySelector<HTMLElement>('.jv__grip')!;
        grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        fixture.detectChanges();
        expect(keysAt('#')).toEqual(['b', 'a', 'd', 'C']);
        expect(document.activeElement?.closest('.jv__block')).toBe(blockAt('#/a'));
      });

      it('los botones ordenan solo el nivel de la propiedad seleccionada', () => {
        click('.jv-tools__open--sort-asc');
        expect(keysAt('#')).toEqual(['a', 'b', 'C', 'd']);
        expect(keysAt('#/d')).toEqual(['z', 'y']);
        click('.jv__key', blockAt('#/d/z'));
        expect(blockAt('#/d/z')!.classList).toContain('jv__block--selected');
        expect(host.querySelector('.jv-tools__open--sort-asc')?.getAttribute('title')).toBe('Ordenar de la A a la Z: d');
        click('.jv-tools__open--sort-asc');
        expect(keysAt('#/d')).toEqual(['y', 'z']);
        click('.jv-tools__open--undo');
        expect(keysAt('#/d')).toEqual(['z', 'y']);
        click('.jv__key', blockAt('#/d'));
        click('.jv-tools__open--sort-desc');
        expect(keysAt('#')).toEqual(['d', 'C', 'b', 'a']);
      });

      it('el orden pasa al texto y vuelve, como un cambio más', () => {
        viewer.sortLevel('asc');
        viewer.changeEditMode('text');
        expect(Object.keys(JSON.parse(viewer.draft))).toEqual(['a', 'b', 'C', 'd']);
        viewer.undo();
        viewer.changeEditMode('visual');
        expect(keysAt('#')).toEqual(['b', 'd', 'a', 'C']);
      });

      it('las claves que son un entero no se mueven ni dejan pasar a otra por delante', () => {
        viewer.cancelEdit();
        setInputs({ value: { b: 1, 2: 'dos', a: 1, 1: 'uno' } });
        viewer.edit();
        fixture.detectChanges();
        expect(blockAt('#/1')!.querySelector('.jv__grip')).toBeNull();
        point('pointerup', document, dragOver('#/a', '#/1', 'top'));
        expect(keysAt('#')).toEqual(['1', '2', 'a', 'b']);
        viewer.sortLevel('desc');
        expect(keysAt('#')).toEqual(['1', '2', 'b', 'a']);
      });

      it('con un array seleccionado no se arrastra lo de sus elementos, y fuera de la edición visual, nada', () => {
        expect(blockAt('#/C/0/n')!.querySelector('.jv__grip')).not.toBeNull();
        click('.jv__key', blockAt('#/C'));
        expect(blockAt('#/C/0/n')!.querySelector('.jv__grip')).toBeNull();
        setInputs({ reorderable: false, sortable: false });
        expect(host.querySelector('.jv__grip, .jv-tools__open--sort-asc')).toBeNull();
        setInputs({ reorderable: true, sortable: true });
        viewer.cancelEdit();
        fixture.detectChanges();
        expect(host.querySelector('.jv__grip, .jv-tools__open--sort-asc')).toBeNull();
        viewer.moveKey('#/a', 0);
        viewer.sortLevel('asc');
        expect(keysAt('#')).toEqual(['b', 'd', 'a', 'C']);
      });
    });

    it('sin edición no hay controles, pero sí la muestra de color y los errores', () => {
      createViewer({ value: { ...CONFIG, columns: 99 }, schema: SCHEMA });
      expect(host.querySelector('.jv input, .jv select, .jv__add')).toBeNull();
      expect(blockAt('#/color')!.querySelector<HTMLElement>('.jv__swatch')!.style.backgroundColor).toBe('rgb(213, 212, 206)');
      expect(blockAt('#/columns')!.querySelector('.jv__line--error')).not.toBeNull();
      setInputs({ lang: 'en' });
      expect(blockAt('#/columns')!.querySelector('.jv__line')!.getAttribute('title')).toBe('Must be 12 or less');
      setInputs({ schema: null });
      expect(host.querySelector('.jv__line--error, .jv__swatch')).toBeNull();
    });

    it('el modo edición avisa de lo que no cumple el esquema, pero lo aplica', () => {
      createEditable();
      viewer.changeEditMode('text');
      expect(viewer.draftWarning).toBeNull();
      viewer.onDraftInput('{\n  "visible": true,\n  "columns": 0.5\n}');
      fixture.detectChanges();
      expect(viewer.draftError).toBeNull();
      expect(host.querySelector('.jv-edit__status--warning')?.textContent?.trim()).toBe(
        'No cumple el esquema (línea 3, columna 3): columns: Tiene que ser de tipo integer (y 1 más)'
      );
      expect(host.querySelector('.jv-edit__ln--warning')?.textContent).toBe('3');
      click('.jv-edit__btn--primary');
      expect(edited).toEqual([{ visible: true, columns: 0.5 }]);
      expect(blockAt('#/columns')!.querySelector('.jv__line--error')).not.toBeNull();
    });

    it('al empezar a editar ya avisa, y un error de sintaxis va antes que el aviso', () => {
      createEditable({ columns: 99 });
      viewer.changeEditMode('text');
      expect(viewer.draftWarning).toContain('Tiene que ser 12 o menos');
      viewer.onDraftInput('{"columns": 99');
      expect(viewer.draftWarning).toBeNull();
      expect(viewer.applyEdit()).toBeFalse();
    });
  });
});
