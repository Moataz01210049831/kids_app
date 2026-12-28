/** One step the child can undo. */
type Step =
  | { kind: 'fill'; region: string; from: string | null; to: string | null }
  | { kind: 'reset'; before: Record<string, string> };

export const HISTORY_LIMIT = 50;

/**
 * The coloring of one template: region → color, with undo / redo (50 steps) and reset (undoable too).
 * Pure state, no rendering: the editor turns it into signals.
 */
export class ColoringDocument {
  private fills = new Map<string, string>();
  private undoStack: Step[] = [];
  private redoStack: Step[] = [];

  constructor(
    private readonly regionIds: ReadonlySet<string>,
    initial: Record<string, string> = {},
  ) {
    for (const [region, color] of Object.entries(initial)) {
      if (regionIds.has(region) && isColor(color)) this.fills.set(region, color);
    }
  }

  get regionCount(): number {
    return this.regionIds.size;
  }
  get filledCount(): number {
    return this.fills.size;
  }
  /** 0..1, for the progress ring (no score: a drawing never has to be "complete"). */
  get progress(): number {
    return this.regionIds.size ? this.fills.size / this.regionIds.size : 0;
  }
  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get isEmpty(): boolean {
    return this.fills.size === 0;
  }

  colorOf(region: string): string | null {
    return this.fills.get(region) ?? null;
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries(this.fills);
  }

  /** Colors a region (null = erase it back to white). Returns false when nothing changed. */
  fill(region: string, color: string | null): boolean {
    if (!this.regionIds.has(region) || (color !== null && !isColor(color))) return false;
    const from = this.fills.get(region) ?? null;
    if (from === color) return false;
    this.set(region, color);
    this.push({ kind: 'fill', region, from, to: color });
    return true;
  }

  /** Clears everything (one undo step brings it all back). */
  reset(): boolean {
    if (this.fills.size === 0) return false;
    this.push({ kind: 'reset', before: this.snapshot() });
    this.fills.clear();
    return true;
  }

  undo(): boolean {
    const step = this.undoStack.pop();
    if (!step) return false;
    if (step.kind === 'fill') this.set(step.region, step.from);
    else this.fills = new Map(Object.entries(step.before));
    this.redoStack.push(step);
    return true;
  }

  redo(): boolean {
    const step = this.redoStack.pop();
    if (!step) return false;
    if (step.kind === 'fill') this.set(step.region, step.to);
    else this.fills.clear();
    this.undoStack.push(step);
    return true;
  }

  private push(step: Step): void {
    this.undoStack.push(step);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }

  private set(region: string, color: string | null): void {
    if (color === null) this.fills.delete(region);
    else this.fills.set(region, color);
  }
}

export function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value);
}
