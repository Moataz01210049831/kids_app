import { SvgRejected } from './svg-error';

/** One element of the parsed document. Attribute values are already entity-decoded. */
export interface SvgElement {
  name: string;
  attrs: Map<string, string>;
  children: SvgElement[];
}

const MAX_DEPTH = 8;
const MAX_ELEMENTS = 5000;
const MAX_ATTRIBUTES = 24;
const NAME = /^[A-Za-z_][\w.:-]*/;
const XML_DECLARATION =
  /^<\?xml\s+version\s*=\s*(["'])1\.[01]\1(\s+encoding\s*=\s*(["'])utf-8\3)?(\s+standalone\s*=\s*(["'])(yes|no)\5)?\s*\?>/i;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/**
 * A deliberately small XML reader for coloring templates: elements, attributes and whitespace only.
 * It refuses everything a template never needs and that has been used to attack XML parsers or
 * renderers: DOCTYPE and entity declarations, CDATA, comments, processing instructions (other than
 * the leading XML declaration), text content, unknown entity references and deep nesting.
 */
export function parseSvgDocument(source: string): SvgElement {
  const text = source.startsWith('\uFEFF') ? source.slice(1) : source;
  let pos = 0;
  const declaration = XML_DECLARATION.exec(text);
  if (declaration) pos = declaration[0].length;

  const stack: SvgElement[] = [];
  let root: SvgElement | null = null;
  let count = 0;

  while (pos < text.length) {
    const lt = text.indexOf('<', pos);
    const between = lt === -1 ? text.slice(pos) : text.slice(pos, lt);
    if (between.trim() !== '') throw new SvgRejected('text_not_allowed', 'Text content is not allowed');
    if (lt === -1) break;
    pos = lt;

    if (text.startsWith('<!--', pos)) throw new SvgRejected('comment_not_allowed', 'Comments are not allowed');
    if (text.startsWith('<![CDATA[', pos)) throw new SvgRejected('cdata_not_allowed', 'CDATA sections are not allowed');
    if (/^<!doctype/i.test(text.slice(pos, pos + 9))) {
      throw new SvgRejected('doctype_not_allowed', 'DOCTYPE declarations are not allowed');
    }
    if (text.startsWith('<!', pos))
      throw new SvgRejected('declaration_not_allowed', 'Markup declarations are not allowed');
    if (text.startsWith('<?', pos)) {
      throw new SvgRejected('processing_instruction_not_allowed', 'Processing instructions are not allowed');
    }

    if (text.startsWith('</', pos)) {
      const match = NAME.exec(text.slice(pos + 2));
      if (!match) throw new SvgRejected('malformed_xml', 'Malformed closing tag');
      const end = pos + 2 + match[0].length;
      const close = /^\s*>/.exec(text.slice(end));
      if (!close) throw new SvgRejected('malformed_xml', `Malformed closing tag </${match[0]}>`);
      const open = stack.pop();
      if (!open || open.name !== match[0]) {
        throw new SvgRejected('malformed_xml', `Unexpected closing tag </${match[0]}>`);
      }
      pos = end + close[0].length;
      continue;
    }

    const match = NAME.exec(text.slice(pos + 1));
    if (!match) throw new SvgRejected('malformed_xml', 'Malformed tag');
    const element: SvgElement = { name: match[0], attrs: new Map(), children: [] };
    if (++count > MAX_ELEMENTS) throw new SvgRejected('too_many_elements', `More than ${MAX_ELEMENTS} elements`);
    pos += 1 + match[0].length;

    // Attributes.
    let selfClosing = false;
    for (;;) {
      const space = /^\s*/.exec(text.slice(pos))![0];
      pos += space.length;
      if (text.startsWith('/>', pos)) {
        selfClosing = true;
        pos += 2;
        break;
      }
      if (text.startsWith('>', pos)) {
        pos += 1;
        break;
      }
      if (!space) throw new SvgRejected('malformed_xml', `Malformed attributes on <${element.name}>`);
      const attr = /^([A-Za-z_][\w.:-]*)\s*=\s*("([^"<]*)"|'([^'<]*)')/.exec(text.slice(pos));
      if (!attr) throw new SvgRejected('malformed_xml', `Malformed attribute on <${element.name}>`);
      const name = attr[1];
      if (element.attrs.has(name)) {
        throw new SvgRejected('duplicate_attribute', `Attribute ${name} repeated on <${element.name}>`);
      }
      if (element.attrs.size >= MAX_ATTRIBUTES) {
        throw new SvgRejected('too_many_attributes', `Too many attributes on <${element.name}>`);
      }
      element.attrs.set(name, decodeEntities(attr[3] ?? attr[4] ?? ''));
      pos += attr[0].length;
    }

    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(element);
    else if (root) throw new SvgRejected('malformed_xml', 'Only one root element is allowed');
    else root = element;
    if (!selfClosing) {
      stack.push(element);
      if (stack.length > MAX_DEPTH) throw new SvgRejected('too_deep', `Nesting deeper than ${MAX_DEPTH}`);
    }
  }

  if (stack.length) throw new SvgRejected('malformed_xml', `Unclosed element <${stack[stack.length - 1].name}>`);
  if (!root) throw new SvgRejected('malformed_xml', 'No root element');
  return root;
}

function decodeEntities(value: string): string {
  return value.replace(/&([^;\s&]{0,10});?/g, (whole, name: string) => {
    if (!whole.endsWith(';')) throw new SvgRejected('entity_not_allowed', 'Bare & in an attribute value');
    if (name in ENTITIES) return ENTITIES[name];
    const numeric = /^#(x[0-9a-f]{1,6}|[0-9]{1,7})$/i.exec(name);
    if (numeric) {
      const code = numeric[1][0].toLowerCase() === 'x' ? parseInt(numeric[1].slice(1), 16) : Number(numeric[1]);
      if (code < 0x20 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        throw new SvgRejected('entity_not_allowed', 'Invalid character reference');
      }
      return String.fromCodePoint(code);
    }
    throw new SvgRejected('entity_not_allowed', `Entity &${name}; is not allowed`);
  });
}
