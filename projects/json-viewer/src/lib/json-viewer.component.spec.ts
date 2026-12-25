import { SimpleChange } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { JsonViewerComponent } from './json-viewer.component';
import { JV_TEXTS, JV_TEXTS_EN } from './json-viewer.i18n';
import { JsonViewerModule } from './json-viewer.module';
import { JvCopyEvent } from './models/copy.model';
import { JvLineAction, JvLineActionEvent } from './models/line-action.model';
import { JvRegion } from './models/region.model';
import { JvTexts } from './models/texts.model';

const SAMPLE = {
  config: { columns: [{ name: 'uno' }, { name: 'dos' }], visible: true },
  title: 'Hola',
};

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

  /** Cambia inputs como lo haría una plantilla: avisa con ngOnChanges y vuelve a pintar. */
  function setInputs(inputs: Partial<JsonViewerComponent>): void {
    const changes = Object.fromEntries(
      Object.entries(inputs).map(([name, value]) => [name, new SimpleChange(undefined, value, false)])
    );
    Object.assign(viewer, inputs);
    viewer.ngOnChanges(changes);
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
      createViewer({ value: SAMPLE, editable: true });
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
  });
});
