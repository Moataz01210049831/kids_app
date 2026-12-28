/**
 * Why an SVG template was refused. `code` is stable (returned to the operator as svg_<code>);
 * `detail` names the element, attribute or region at fault, never the file content.
 */
export class SvgRejected extends Error {
  constructor(
    readonly code: string,
    readonly detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'SvgRejected';
  }
}
