import { JV_TEXTS_EN, JV_TEXTS_ES, jvFormat, jvPlural } from './json-viewer.i18n';

describe('json-viewer.i18n', () => {
  it('jvFormat rellena los huecos y deja los desconocidos', () => {
    expect(jvFormat('{current} de {count} {other}', { current: 0, count: 5 })).toBe('0 de 5 {other}');
  });

  it('jvPlural elige singular o plural', () => {
    expect(jvPlural(JV_TEXTS_ES.items, 1)).toBe('1 elemento');
    expect(jvPlural(JV_TEXTS_ES.items, 0)).toBe('0 elementos');
    expect(jvPlural(JV_TEXTS_EN.properties, 3)).toBe('3 properties');
  });

  it('los idiomas incluidos tienen los mismos textos y los mismos huecos', () => {
    const holesByText = (texts: object): Record<string, string[]> =>
      Object.fromEntries(
        Object.entries(texts).map(([name, text]) => [name, (JSON.stringify(text).match(/\{\w+\}/g) ?? []).sort()])
      );
    expect(holesByText(JV_TEXTS_EN)).toEqual(holesByText(JV_TEXTS_ES));
  });
});
