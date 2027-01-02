import { ViewerOptions } from './models/viewer-options.model';

/** Código de la plantilla que corresponde a las opciones: solo lo que cambia respecto al visor sin configurar. */
export function templateCode(options: ViewerOptions): string {
  const attributes = ['[value]="tren"'];
  if (!options.searchable) attributes.push('[searchable]="false"');
  if (!options.lineNavigation) attributes.push('[lineNavigation]="false"');
  if (!options.showLineNumbers) attributes.push('[showLineNumbers]="false"');
  if (!options.copyable) attributes.push('[copyable]="false"');
  if (options.defaultDepth !== 2) attributes.push(`[defaultDepth]="${options.defaultDepth}"`);
  if (options.expansionLevels !== 5) attributes.push(`[expansionLevels]="${options.expansionLevels}"`);
  if (options.lang !== 'es') attributes.push(`lang="${options.lang}"`);
  if (options.dark) attributes.push('class="oscuro"');
  if (options.schema) attributes.push('[schema]="esquema"');
  if (options.errors) attributes.push('[errorPointers]="errores"');
  if (options.regions) attributes.push('[regions]="tramos"', '(regionSelect)="abrirFichero($event)"');
  if (options.actions) attributes.push('[actions]="acciones"', '(lineAction)="cambiar($event)"');
  if (options.editable) attributes.push('[editable]="true"', '(valueEdit)="tren = $event"');
  if (options.editable && !options.undoable) attributes.push('[undoable]="false"');
  if (options.editable && !options.reorderable) attributes.push('[reorderable]="false"');
  if (options.editable && !options.sortable) attributes.push('[sortable]="false"');
  const separator = attributes.length > 1 ? '\n  ' : ' ';
  return `<jv-json-viewer${separator}${attributes.join(separator)}></jv-json-viewer>`;
}
