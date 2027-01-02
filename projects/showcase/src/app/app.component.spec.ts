import { ComponentFixture, TestBed } from '@angular/core/testing';
import { JsonViewerModule } from '@robequiron/json-viewer';
import { AppComponent } from './app.component';
import { NIGHT_TRAIN, overbookedPointers, restaurantPointer } from './night-train.example';

describe('Showcase', () => {
  let fixture: ComponentFixture<AppComponent>;
  let host: HTMLElement;

  function lineAt(pointer: string): HTMLElement {
    return host.querySelector<HTMLElement>(`[data-pointer="${pointer}"] > .jv__line`)!;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ declarations: [AppComponent], imports: [JsonViewerModule] });
    fixture = TestBed.createComponent(AppComponent);
    host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  it('enseña el ejemplo con su error y su tramo', () => {
    expect(lineAt('#/coches/1/reservas').classList).toContain('jv__line--error');
    expect(lineAt('#/coches/2').querySelector('.jv__region')?.textContent).toContain('restaurante.json');
  });

  it('la acción propia emite su evento sin cambiar el JSON', () => {
    lineAt('#/coches/1/numero').querySelector<HTMLElement>('.jv__action')!.click();
    fixture.detectChanges();
    expect(host.querySelector('.events__item')?.textContent).toContain('lineAction');
    expect(fixture.componentInstance.train).toBe(NIGHT_TRAIN);
  });

  it('los valores solo se cambian tras «Editar JSON», y al aplicar llegan a la aplicación', () => {
    expect(host.querySelector('.jv select, .jv input')).toBeNull();
    host.querySelector<HTMLElement>('.button--main')!.click();
    fixture.detectChanges();
    const select = lineAt('#/coches/0/tipo').querySelector('select')!;
    select.value = '1';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.componentInstance.train).toBe(NIGHT_TRAIN);
    host.querySelector<HTMLElement>('.jv-edit__btn--primary')!.click();
    fixture.detectChanges();
    expect((fixture.componentInstance.train as typeof NIGHT_TRAIN).coches[0].tipo).toBe('literas');
    expect(NIGHT_TRAIN.coches[0].tipo).toBe('butacas');
    expect(host.querySelector('.jv select, .jv input')).toBeNull();
  });

  it('las opciones cambian el visor y el código', () => {
    fixture.componentInstance.setToggle('searchable', false);
    fixture.componentInstance.setToggle('errors', false);
    fixture.componentInstance.setToggle('lineNavigation', false);
    fixture.componentInstance.setToggle('undoable', false);
    fixture.componentInstance.setExpansionLevels('0');
    fixture.detectChanges();
    expect(host.querySelector('.jv-tools')).toBeNull();
    expect(host.querySelector('.jv__line--error')).toBeNull();
    expect(host.querySelector('.code__text')?.textContent).toContain('[searchable]="false"');
    expect(host.querySelector('.code__text')?.textContent).toContain('[lineNavigation]="false"');
    expect(host.querySelector('.code__text')?.textContent).not.toContain('errorPointers');
  });

  it('al quitar la edición se sale del modo edición', () => {
    const { viewer } = fixture.componentInstance;
    viewer.edit();
    fixture.componentInstance.setToggle('editable', false);
    expect(viewer.editing).toBeFalse();
  });

  it('acepta cualquier JSON editado', () => {
    for (const train of [null, 3, [], { coches: 'x' }, { coches: [null, 1] }]) {
      expect(overbookedPointers(train).size).toBe(0);
      expect(restaurantPointer(train)).toBeNull();
    }
  });
});
