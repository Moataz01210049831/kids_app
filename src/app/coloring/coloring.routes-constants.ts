/** Coloring World screens (the library is a tab-less page of the child area; the editor is full screen). */
export const COLORING_ROUTES = {
  library: '/kids/coloring',
} as const;

export const coloringEditorRoute = (slug: string, version: number): string =>
  `/coloring/${encodeURIComponent(slug)}/${version}`;
