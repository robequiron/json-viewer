# @robequiron/json-viewer

Visor de JSON para Angular 15 a 22, sin dependencias: plegado por bloques, resaltado de
sintaxis, números de línea, selección de claves, marcas de error y modo edición
opcional con detección de errores de sintaxis y de claves repetidas. Con un esquema JSON Schema
2020-12, marca los errores y cambia cada valor desde su línea. Textos en
español e inglés, y traducible a cualquier idioma con un fichero JSON.

## Instalación

```bash
npm install @robequiron/json-viewer
```

```ts
import { JsonViewerModule } from '@robequiron/json-viewer';

@NgModule({
  imports: [JsonViewerModule]
})
export class AppModule {}
```

Funciona con Angular 15 (desde la 15.1.1) a 22, también en aplicaciones sin zone.js, como las que se crean por
defecto desde Angular 21. En un componente standalone, añade `JsonViewerModule` a sus `imports`.

## Uso

```html
<jv-json-viewer [value]="config"></jv-json-viewer>
```

Con selección, errores y edición:

```html
<jv-json-viewer
  #viewer
  [value]="config"
  [selectedKey]="'#/config/columns/0'"
  [errorPointers]="errores"
  [editable]="true"
  (keySelect)="seleccionar($event)"
  (valueEdit)="config = $event"></jv-json-viewer>

<button (click)="viewer.edit()">Editar</button>
<button (click)="viewer.expandAll()">Expandir todo</button>
<button (click)="viewer.collapseAll()">Contraer todo</button>
```

Las claves usan el formato JSON Pointer con `#` delante: `#` es la raíz y
`#/config/columns/0` el primer elemento de `columns`.

### Inputs

| Input | Tipo | Por defecto | Qué hace |
| --- | --- | --- | --- |
| `value` | `unknown` | — | JSON que se muestra |
| `schema` | `JvSchema \| null` | — | Esquema JSON Schema 2020-12: marca los errores y, con `editable`, pone un control en cada valor ([más abajo](#esquema-schema)) |
| `selectedKey` | `string \| null` | `null` | Bloque resaltado; se despliega su camino y se desplaza hasta él |
| `errorPointers` | `Set<string>` | vacío | Claves marcadas con error |
| `defaultDepth` | `number` | `2` | Niveles desplegados al empezar (0 = solo la raíz) |
| `showLineNumbers` | `boolean` | `true` | Números de línea, en lectura y en edición |
| `editable` | `boolean` | `false` | Permite pasar a modo edición con `edit()` y, con `schema`, cambiar los valores desde su línea |
| `searchable` | `boolean` | `true` | Buscador de claves y valores, con el botón de la lupa ([más abajo](#buscador)) |
| `lineNavigation` | `boolean` | `true` | Ir a una línea por su número con **Ctrl/⌘ + G** o con el botón de arriba a la derecha ([más abajo](#ir-a-una-línea)) |
| `copyable` | `boolean` | `true` | Botones de copiar en cada línea, al pasar el ratón (activa o quita los dos) |
| `copyValue` | `boolean` | `true` | Botón «Copiar valor» |
| `copyPath` | `boolean` | `true` | Botón «Copiar ruta» |
| `actions` | `JvLineAction[]` | `[]` | Acciones propias en cada línea, al pasar el ratón (máximo 4) |
| `lang` | `string` | — | Idioma de los textos incluidos: `es` o `en` |
| `texts` | `Partial<JvTexts>` | — | Traducciones propias, completas o solo algunos textos |
| `emptyText`, `keyTitle`, `applyText`, `cancelText` | `string` | del idioma | Cambian un texto concreto |

### Outputs

| Output | Valor | Cuándo |
| --- | --- | --- |
| `keySelect` | `string` | Al pulsar una clave: su puntero (`#/config/columns`) |
| `valueEdit` | `unknown` | Al aplicar un JSON editado y válido, o al cambiar un valor desde su línea: siempre el JSON completo |
| `editingChange` | `boolean` | Al entrar (`true`) o salir (`false`) del modo edición |
| `copied` | `JvCopyEvent` | Tras copiar: `{ pointer, kind: 'value' \| 'path', text }` |
| `lineAction` | `JvLineActionEvent` | Al pulsar una acción propia: `{ action, pointer, path, key, value }` |

### Métodos

`edit()`, `cancelEdit()`, `applyEdit()`, `expandAll()`, `collapseAll()`, `search(texto)`,
`goToMatch(1 | -1)`, `goToLine(numero)`, `openSearch()`,
`openLineRequest()`, `closeTool()`.

### Buscador

Arriba a la derecha hay dos botones: buscar e ir a una línea. Al pulsar uno, su casilla ocupa el sitio de los dos; al
cerrarla con **Esc** o con la cruz, vuelven los botones y se borra la búsqueda.

Busca el texto en las claves y en los valores, sin distinguir mayúsculas. Resalta las
coincidencias, abre los bloques que las contienen (sin cambiar lo que el usuario había
plegado) y muestra la posición: «2 de 5». **Enter** va al siguiente resultado,
**Mayús + Enter** al anterior y **Esc** cierra el buscador. Al cambiar el JSON, los
resultados se recalculan.

### Ir a una línea

**Ctrl + G** o **⌘ + G**, en lectura y en edición, pide un número de línea. **Enter** va a ella y la resalta, y
**Esc** cierra. En lectura se abren los bloques plegados que la contienen; en edición, el cursor queda al principio de
la línea. Un número mayor que el de la última línea va a la última.

En los navegadores ese atajo es «buscar siguiente», así que el visor solo lo usa cuando el foco está dentro de él (por
ejemplo, tras pulsar en el JSON); en el resto de la página sigue siendo el del navegador. También se puede usar el
botón de la esquina superior derecha del visor o, desde la aplicación, `openLineRequest()` (pide el número) y
`goToLine(numero)` (va directamente). Con `[lineNavigation]="false"` se quitan el atajo y el botón.

### Copiar

Al pasar el ratón por una línea aparecen dos botones, que se activan por separado con
`[copyValue]` y `[copyPath]` (o los dos a la vez con `[copyable]`):

- **Copiar valor**: un texto se copia tal cual; un número, booleano, objeto o array,
  como JSON formateado.
- **Copiar ruta**: la ruta como se escribiría en JavaScript, p. ej.
  `config.columns[0]["fhir-path"]`.

Funciona también sin HTTPS (usa un método alternativo si el navegador no deja usar el
portapapeles).

### Acciones propias

Además de copiar, cada línea puede tener **hasta 4 acciones propias** (`JV_MAX_LINE_ACTIONS`),
que aparecen al pasar el ratón, después de los botones de copiar. Si se pasan más, se usan las
4 primeras y se avisa en la consola. El visor no hace nada con ellas: al pulsar una emite
`lineAction` con la acción y los datos de la línea, y quien lo usa decide qué hacer.

```ts
import { JvLineAction, JvLineActionEvent } from '@robequiron/json-viewer';

actions: JvLineAction[] = [
  // Solo en los textos (valores): p. ej. abrir el fichero al que apunta "prop:x.json"
  { name: 'openFile', icon: 'pi pi-external-link', title: 'Abrir fichero', kinds: ['primitive'] },
  // En objetos y arrays: crear un fichero nuevo con ese bloque
  { name: 'newFile', icon: 'pi pi-file-plus', title: 'Nuevo fichero con este bloque', kinds: ['object', 'array'] },
  // Solo en la propiedad "visible": cambiar su valor a true/false
  { name: 'toggleBoolean', icon: 'pi pi-eye', title: 'Cambiar a true/false', kinds: ['primitive'], keys: ['visible'] },
];

onLineAction(event: JvLineActionEvent): void {
  // event = { action: { name: 'newFile', … }, pointer: '#/config/columns', path: 'config.columns',
  //           key: 'columns', value: [ … ] }
}
```

```html
<jv-json-viewer [value]="json" [actions]="actions" (lineAction)="onLineAction($event)"></jv-json-viewer>
```

| Campo de `JvLineAction` | Qué hace |
| --- | --- |
| `name` | Identificador; llega en el evento para saber cuál se pulsó |
| `icon` | Clases del icono de la librería que use la aplicación (p. ej. PrimeIcons: `pi pi-file`) |
| `text` | Texto del botón, si no hay icono o además de él |
| `title` | Ayuda al pasar el ratón (si falta, se usa `text` o `name`) |
| `kinds` | Solo en esos tipos de línea: `object`, `array`, `primitive`. Sin indicar, en todas |
| `keys` | Solo en las propiedades con esos nombres (distingue mayúsculas). Sin indicar, en todas. Ej.: `['visible']` |
| `showOnRoot` | `true` para mostrarla también en la primera línea (la raíz). Por defecto no |

Las acciones se muestran aunque `[copyable]` esté a `false`.

## Esquema (`schema`)

`[schema]` recibe un esquema [JSON Schema 2020-12](https://json-schema.org/draft/2020-12) del JSON que se muestra:

```ts
import { JvSchema } from '@robequiron/json-viewer';

config = { theme: 'dark', color: '#d5d4ce', visible: true, columns: 3, tags: ['new'] };
schema: JvSchema = {
  type: 'object',
  properties: {
    theme: { enum: ['light', 'dark'] },
    color: { type: 'string', format: 'color' },
    visible: { type: 'boolean' },
    columns: { type: 'integer', minimum: 1, maximum: 12 },
    tags: { type: 'array', maxItems: 5, items: { type: 'string', minLength: 1 } },
  },
};
```

```html
<jv-json-viewer [value]="config" [schema]="schema" [editable]="true" (valueEdit)="config = $event"></jv-json-viewer>
```

Los valores que no cumplen el esquema se marcan como error, y al pasar el ratón por su línea se ve el motivo.
Con `[editable]="true"`, además, cada valor se cambia desde su línea:

| En el esquema | Control |
| --- | --- |
| `enum`, u `oneOf`/`anyOf` con un `const` en cada opción (`title` le pone nombre) | Lista de valores |
| `type: 'boolean'` | Casilla |
| `type: 'string'` con `format: 'color'` | Muestra del color que abre el selector |
| `type: 'number'` o `'integer'` | Campo de número, con `minimum`, `maximum` y `multipleOf` |
| `type: 'string'` | Campo de texto (si el texto no tiene saltos de línea) |
| `type: 'array'` con `items` o `prefixItems` | Botones de añadir y quitar elementos, al pasar el ratón; respetan `minItems` y `maxItems` |

- Cada cambio emite `valueEdit` con el JSON completo ya cambiado. El visor no modifica `value`: el cambio se ve
  cuando la aplicación le pasa el JSON nuevo.
- Un número o un texto que no cumple el esquema no se guarda: el motivo aparece al lado. **Enter** guarda y
  **Esc** deshace.
- Un elemento nuevo se crea con su `default` o, si no tiene, con su primer valor posible o con sus propiedades
  obligatorias vacías.
- `readOnly: true` quita los controles de un valor y de todo lo que contiene.
- El modo edición (`edit()`) avisa de lo que no cumple el esquema y marca su línea, pero deja aplicarlo.
- Los `$ref` tienen que apuntar dentro del propio esquema (`#/$defs/…`, `$anchor` o `$id`): el visor no descarga
  nada. Si uno no se encuentra, avisa en la consola y esa parte no se comprueba.
- `format` no se comprueba (en 2020-12 es informativo). `color` no es un formato del estándar: lo usa el visor, y
  admite cualquier color CSS. Los vocabularios propios (`$vocabulary`) no se tienen en cuenta.

## Tramos señalados (`regions`)

`[regions]` marca bloques del JSON con un **fondo gris** (y una raya a la izquierda) y pone en su primera línea una **etiqueta** que se puede pulsar. Sirve, por ejemplo, para indicar que un bloque viene de otro fichero. Los tramos se pueden anidar: el fondo se suma y se ve más oscuro. Al pulsar la etiqueta se emite `regionSelect` con el tramo.

```ts
import { JvRegion } from '@robequiron/json-viewer';

json = { defaultAction: true, actions: [{ label: 'ver' }] };
regions: JvRegion[] = [
  { pointer: '#/actions', label: 'widget.actions.json', title: 'Viene de widget.actions.json', data: 'id-del-nodo' },
];

onRegionSelect(region: JvRegion): void {
  // region.data → 'id-del-nodo': abrir ese fichero
}
```

```html
<jv-json-viewer [value]="json" [regions]="regions" (regionSelect)="onRegionSelect($event)"></jv-json-viewer>
```

| Campo de `JvRegion` | Qué hace |
| --- | --- |
| `pointer` | Puntero del bloque (`#/actions`, `#/columns/0`) |
| `label` | Texto de la etiqueta |
| `title` | Ayuda al pasar el ratón |
| `data` | Dato libre que vuelve en `regionSelect` |

Colores: `--jv-color-region` (fondo) y `--jv-color-region-border` (raya y borde de la etiqueta).

En modo edición: **Ctrl/⌘ + Enter** aplica, **Esc** cancela y **Tab** inserta dos espacios.
No se puede aplicar un JSON con errores de sintaxis ni con claves repetidas; la línea
del error se marca en rojo. Si no cumple `[schema]`, solo avisa.

## Traducciones

Los textos están en ficheros JSON, uno por idioma, en `i18n/` dentro del paquete
(`node_modules/@robequiron/json-viewer/i18n/es.json` y `en.json`).

```json
{
  "empty": "Sin datos.",
  "selectKey": "Seleccionar",
  "items": { "one": "1 elemento", "other": "{count} elementos" },
  "properties": { "one": "1 propiedad", "other": "{count} propiedades" },
  "expand": "Expandir",
  "collapse": "Contraer",
  "apply": "Aplicar",
  "cancel": "Cancelar",
  "valid": "JSON válido",
  "shortcuts": "Ctrl/⌘ + Enter aplica · Esc cancela",
  "location": "(línea {line}, columna {column})",
  "invalidJson": "JSON no válido {location}: {detail}",
  "duplicateKey": "Clave repetida «{key}»{path} {location}{more}",
  "inPath": " en {path}",
  "andMore": " (y {count} más)",
  "search": "Buscar clave o valor",
  "matchCount": "{current} de {count}",
  "noMatches": "Sin coincidencias",
  "previous": "Anterior (Mayús + Enter)",
  "next": "Siguiente (Enter)",
  "copyValue": "Copiar valor",
  "copyPath": "Copiar ruta",
  "copied": "Copiado"
}
```

- `es.json` tiene además los textos de `[schema]`: `chooseValue`, `chooseColor`, `addItem`, `removeItem`,
  `invalidSchema` y los errores, que empiezan por `schema` (`schemaType`, `schemaRequired`…). Son opcionales: los
  que falten en una traducción salen en español.
- También son opcionales los de ir a una línea: `goToLine`, `lineRange` y `go`, y el de cerrar: `close`.
- Los datos van en huecos entre llaves: `{count}`, `{line}`, `{column}`, `{key}`,
  `{path}`, `{more}`, `{location}`, `{detail}`, `{current}`. Se traducen los textos, nunca las
  claves ni los huecos.
- `items` y `properties` llevan singular (`one`) y plural (`other`).
- `{detail}` es el mensaje técnico del navegador y sale en su idioma.

### Elegir un idioma incluido

```html
<jv-json-viewer [value]="config" lang="en"></jv-json-viewer>
```

### Añadir un idioma (ejemplo: francés)

1. Copia `es.json` en tu aplicación como `assets/i18n/fr.json` y traduce los valores:

```json
{
  "empty": "Aucune donnée.",
  "selectKey": "Sélectionner",
  "items": { "one": "1 élément", "other": "{count} éléments" },
  "properties": { "one": "1 propriété", "other": "{count} propriétés" },
  "expand": "Déplier",
  "collapse": "Replier",
  "apply": "Appliquer",
  "cancel": "Annuler",
  "valid": "JSON valide",
  "shortcuts": "Ctrl/⌘ + Entrée applique · Échap annule",
  "location": "(ligne {line}, colonne {column})",
  "invalidJson": "JSON non valide {location} : {detail}",
  "duplicateKey": "Clé dupliquée « {key} »{path} {location}{more}",
  "inPath": " dans {path}",
  "andMore": " (et {count} de plus)",
  "search": "Rechercher une clé ou une valeur",
  "matchCount": "{current} sur {count}",
  "noMatches": "Aucun résultat",
  "previous": "Précédent (Maj + Entrée)",
  "next": "Suivant (Entrée)",
  "copyValue": "Copier la valeur",
  "copyPath": "Copier le chemin",
  "copied": "Copié"
}
```

2. Pásalo a todos los visores de la aplicación con el token `JV_TEXTS`
   (requiere `"resolveJsonModule": true` en el `tsconfig.json`):

```ts
import { JV_TEXTS } from '@robequiron/json-viewer';
import frTexts from '../assets/i18n/fr.json';

@NgModule({
  providers: [{ provide: JV_TEXTS, useValue: frTexts }]
})
export class AppModule {}
```

   O solo a un visor, con el input `texts`:

```ts
frTexts = frTexts;
```

```html
<jv-json-viewer [value]="config" [texts]="frTexts"></jv-json-viewer>
```

   También se puede cargar en tiempo de ejecución, sin importar el fichero:

```ts
this.http.get<JvTexts>('assets/i18n/fr.json').subscribe(texts => (this.frTexts = texts));
```

### Cambiar solo algunos textos

```html
<jv-json-viewer [texts]="{ apply: 'Guardar', empty: 'Nada que mostrar.' }"></jv-json-viewer>
```

Prioridad: `applyText`/`cancelText`/`emptyText`/`keyTitle` → `texts` → `lang` →
token `JV_TEXTS` → español.

### Utilidades exportadas

| Export | Qué es |
| --- | --- |
| `JvSchema`, `JvSchemaObject` | Tipos de un esquema |
| `JvTexts`, `JvPlural` | Tipos de un fichero de traducción |
| `JV_TEXTS` | Token con los textos por defecto de la aplicación |
| `JV_TEXTS_ES`, `JV_TEXTS_EN`, `JV_I18N` | Textos incluidos |
| `jvFormat(texto, datos)` | Rellena los huecos: `jvFormat('{count} elementos', { count: 3 })` |
| `jvPlural(plural, n)` | Elige singular o plural |
| `valueAtPointer(json, puntero)` | Valor en un puntero: `valueAtPointer(json, '#/config/columns/0')` |
| `readablePath(json, puntero)` | Ruta legible: `config.columns[0].name` |

## Estilos

Los colores y la fuente se cambian con variables CSS. Por defecto usan las del tema de
PrimeNG si existen (`--primary-color`, `--surface-border`…).

| Variable | Para |
| --- | --- |
| `--jv-font-family` | Fuente monoespaciada |
| `--jv-color-key`, `--jv-color-string`, `--jv-color-number`, `--jv-color-boolean` | Resaltado de sintaxis |
| `--jv-color-muted` | Números de línea, resúmenes, puntuación |
| `--jv-color-primary` | Selección y foco |
| `--jv-color-selected`, `--jv-color-hover` | Fondo del bloque seleccionado y al pasar el ratón |
| `--jv-color-text-selection` | Fondo del texto seleccionado en el modo edición. Tiene que ser semitransparente (por defecto `rgba(59, 130, 246, 0.25)`): uno opaco tapa el texto |
| `--jv-color-error` | Errores |
| `--jv-color-warning` | Aviso del esquema en el modo edición |
| `--jv-color-match`, `--jv-color-match-current` | Resaltado de la búsqueda y del resultado actual |
| `--jv-color-border`, `--jv-color-badge`, `--jv-color-gutter` | Bordes, resúmenes plegados, fondo |

```css
jv-json-viewer {
  --jv-color-key: #9333ea;
  --jv-font-family: 'JetBrains Mono', monospace;
}
```

## Showcase

El repositorio incluye una aplicación de demostración (`projects/showcase`) con un ejemplo en el que
se prueban las opciones del visor y se ve el código que corresponde a cada una:

```bash
npm install
npm start           # abre http://localhost:4200
```

## Compilar

```bash
npm run build   # → dist/json-viewer (incluye i18n/*.json)
```

## Tests

```bash
npm test            # abre Chrome y repite los tests al guardar
npm run test:ci     # una sola vez, sin ventana, con cobertura en coverage/json-viewer
```

## Licencia

MIT © robequiron
