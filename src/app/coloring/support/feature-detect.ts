/**
 * What this WebView/browser supports, checked at runtime (the Android version alone does not tell:
 * the WebView is updated separately). Coloring degrades instead of breaking when something is missing.
 */
export interface ColoringFeatures {
  indexedDb: boolean;
  pointerEvents: boolean;
  /** SVGGeometryElement.isPointInFill: precise, geometry-based tap detection. */
  pointInFill: boolean;
  storageEstimate: boolean;
}

export function detectColoringFeatures(win: Window & typeof globalThis = window): ColoringFeatures {
  const geometry = (win as unknown as { SVGGeometryElement?: { prototype: object } }).SVGGeometryElement;
  return {
    indexedDb: typeof win.indexedDB !== 'undefined' && win.indexedDB !== null,
    pointerEvents: typeof win.PointerEvent === 'function',
    pointInFill: !!geometry && 'isPointInFill' in geometry.prototype,
    storageEstimate: typeof win.navigator?.storage?.estimate === 'function',
  };
}
