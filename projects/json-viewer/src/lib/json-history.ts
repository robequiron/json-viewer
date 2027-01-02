/** Historial de un JSON: los que ha habido antes del actual y los que se han deshecho, para volver a ellos. */
export class JsonHistory {
  private previousValues: unknown[] = [];
  private undoneValues: unknown[] = [];

  get canUndo(): boolean {
    return this.previousValues.length > 0;
  }

  get canRedo(): boolean {
    return this.undoneValues.length > 0;
  }

  /** JSON al que se vuelve al deshacer. */
  get previousValue(): unknown {
    return this.previousValues[this.previousValues.length - 1];
  }

  /** JSON al que se vuelve al rehacer. */
  get undoneValue(): unknown {
    return this.undoneValues[this.undoneValues.length - 1];
  }

  /** Apunta un cambio nuevo, con el JSON que había antes. Lo deshecho ya no se puede rehacer. */
  add(replacedValue: unknown): void {
    this.previousValues.push(replacedValue);
    this.undoneValues = [];
  }

  /** Da por deshecho el último cambio; `currentValue` es el JSON que había hasta ahora. */
  undo(currentValue: unknown): void {
    if (!this.canUndo) return;
    this.previousValues.pop();
    this.undoneValues.push(currentValue);
  }

  /** Da por rehecho el último cambio deshecho; `currentValue` es el JSON que había hasta ahora. */
  redo(currentValue: unknown): void {
    if (!this.canRedo) return;
    this.undoneValues.pop();
    this.previousValues.push(currentValue);
  }

  clear(): void {
    this.previousValues = [];
    this.undoneValues = [];
  }
}
