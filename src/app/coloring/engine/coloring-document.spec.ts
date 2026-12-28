import { ColoringDocument, HISTORY_LIMIT } from './coloring-document';

const ids = new Set(['r-a', 'r-b', 'r-c', 'r-d']);

describe('ColoringDocument', () => {
  it('fills, recolors and erases regions; progress counts colored regions', () => {
    const doc = new ColoringDocument(ids);
    expect(doc.progress).toBe(0);
    expect(doc.fill('r-a', '#ff0000')).toBe(true);
    expect(doc.fill('r-a', '#ff0000')).toBe(false);
    expect(doc.fill('r-a', '#00ff00')).toBe(true);
    expect(doc.fill('r-b', '#0000ff')).toBe(true);
    expect(doc.progress).toBe(0.5);
    expect(doc.fill('r-b', null)).toBe(true);
    expect(doc.colorOf('r-b')).toBeNull();
    expect(doc.filledCount).toBe(1);
  });

  it('ignores unknown regions and invalid colors', () => {
    const doc = new ColoringDocument(ids, { 'r-a': '#ff0000', 'r-zzz': '#ff0000', 'r-b': 'red' });
    expect(doc.snapshot()).toEqual({ 'r-a': '#ff0000' });
    expect(doc.fill('r-x', '#ff0000')).toBe(false);
    expect(doc.fill('r-a', 'url(#x)')).toBe(false);
    expect(doc.canUndo).toBe(false);
  });

  it('undoes and redoes step by step; a new change clears redo', () => {
    const doc = new ColoringDocument(ids);
    doc.fill('r-a', '#111111');
    doc.fill('r-a', '#222222');
    doc.fill('r-b', '#333333');
    expect(doc.undo()).toBe(true);
    expect(doc.snapshot()).toEqual({ 'r-a': '#222222' });
    expect(doc.undo()).toBe(true);
    expect(doc.snapshot()).toEqual({ 'r-a': '#111111' });
    expect(doc.redo()).toBe(true);
    expect(doc.snapshot()).toEqual({ 'r-a': '#222222' });
    doc.fill('r-c', '#444444');
    expect(doc.canRedo).toBe(false);
    expect(doc.redo()).toBe(false);
  });

  it('reset clears everything in one undoable step', () => {
    const doc = new ColoringDocument(ids, { 'r-a': '#111111', 'r-b': '#222222' });
    expect(doc.reset()).toBe(true);
    expect(doc.isEmpty).toBe(true);
    expect(doc.reset()).toBe(false);
    doc.undo();
    expect(doc.snapshot()).toEqual({ 'r-a': '#111111', 'r-b': '#222222' });
    doc.redo();
    expect(doc.isEmpty).toBe(true);
  });

  it(`keeps at most ${HISTORY_LIMIT} undo steps`, () => {
    const doc = new ColoringDocument(ids);
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) doc.fill('r-a', `#${String(i).padStart(6, '0')}`);
    let undos = 0;
    while (doc.undo()) undos++;
    expect(undos).toBe(HISTORY_LIMIT);
    expect(doc.colorOf('r-a')).toBe('#000009');
  });
});
