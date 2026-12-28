import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { convertTemplate, difficultyWarning, MAX_REGIONS, serializeModel, SVG_MAX_BYTES } from './convert-template';
import { isClosed, parsePathData, pathBounds, serializePath } from './path-data';
import { modelToSvg } from './render-preview';
import { SvgRejected } from './svg-error';

const TEMPLATES = path.resolve(__dirname, '../../../../coloring/templates');
const NS = 'xmlns="http://www.w3.org/2000/svg"';

const svg = (inner: string, rootAttrs = 'viewBox="0 0 800 1000"') =>
  Buffer.from(`<svg ${NS} ${rootAttrs}>${inner}</svg>`, 'utf8');
const regions = (shapes: string) => `<g id="regions">${shapes}</g>`;
const OK_REGION = '<path id="r-a" d="M10,10 L100,10 L100,100 Z"/>';

function rejection(file: Buffer): string {
  try {
    convertTemplate(file);
  } catch (error) {
    if (error instanceof SvgRejected) return error.code;
    throw error;
  }
  throw new Error('expected a rejection');
}

describe('convertTemplate', () => {
  const files = readdirSync(TEMPLATES, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.svg'))
    .map((f) => path.join(TEMPLATES, f));

  it('accepts every template of the repository and keeps all their regions', () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const result = convertTemplate(Buffer.from(source));
      const expected = (source.match(/<path id="r-/g) ?? []).length;
      expect(result.regionCount).toBe(expected);
      expect(result.hints.slug).toMatch(/^[a-z0-9-]+$/);
      expect(result.body.style).toEqual({ stroke: '#2b2238', regionWidth: 5, detailWidth: 3.5, highlight: '#ffffff' });
      for (const region of result.body.regions) {
        expect(region.d).toMatch(/^M[-\d., ACLMQZ]+Z$/);
        expect(region.suggested).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('easy templates have no small regions and fit their difficulty', () => {
    for (const name of ['animals/teddy-bear.svg', 'vehicles/happy-car.svg', 'nature/smiling-flower.svg']) {
      const result = convertTemplate(readFileSync(path.join(TEMPLATES, name)));
      expect(result.smallRegions).toEqual([]);
      expect(difficultyWarning('easy', result.regionCount)).toBeNull();
    }
  });

  it('produces a stable model and sha256', () => {
    const file = readFileSync(path.join(TEMPLATES, 'animals/fox-cub.svg'));
    const a = serializeModel(convertTemplate(file).body, 'fox-cub', 1);
    const b = serializeModel(convertTemplate(file).body, 'fox-cub', 1);
    expect(a.sha256).toBe(b.sha256);
    expect(a.sha256).toMatch(/^[a-f0-9]{64}$/);
    const model = JSON.parse(a.json.toString('utf8'));
    expect(Object.keys(model)).toEqual([
      'schema',
      'slug',
      'version',
      'viewBox',
      'regions',
      'highlights',
      'details',
      'style',
    ]);
    expect(serializeModel(convertTemplate(file).body, 'fox-cub', 2).sha256).not.toBe(a.sha256);
  });

  it('converts circles, ellipses, rects (also rounded) and polygons to closed paths', () => {
    const result = convertTemplate(
      svg(
        regions(
          '<circle id="r-c" cx="100" cy="100" r="50"/>' +
            '<ellipse id="r-e" cx="300" cy="300" rx="80" ry="40"/>' +
            '<rect id="r-r" x="10" y="500" width="200" height="100"/>' +
            '<rect id="r-rr" x="300" y="500" width="200" height="100" rx="20"/>' +
            '<polygon id="r-p" points="500,100 700,100 600,250"/>',
        ),
      ),
    );
    expect(result.regionCount).toBe(5);
    expect(result.body.regions[0].d).toBe('M50,100 A50,50 0 1 0 150,100 A50,50 0 1 0 50,100 Z');
    expect(result.body.regions[2].d).toBe('M10,500 L210,500 L210,600 L10,600 Z');
    expect(result.body.regions[3].d).toContain('A20,20 0 0 1');
    expect(result.body.regions[4].d).toBe('M500,100 L700,100 L600,250 Z');
    expect(result.body.regions.every((r) => r.suggested === undefined)).toBe(true);
  });

  it('reads defaults from data-* attributes and expands short colors', () => {
    const result = convertTemplate(
      svg(
        regions('<path id="r-a" data-suggested="#ABC" d="M10,10 L100,10 L100,100 Z"/>'),
        'viewBox="0 0 800 1000" data-id="my-cat" data-title-ar="قطة" data-category="animals" data-difficulty="easy"',
      ),
    );
    expect(result.hints).toMatchObject({ slug: 'my-cat', titleAr: 'قطة', category: 'animals', difficulty: 'easy' });
    expect(result.body.regions[0].suggested).toBe('#aabbcc');
  });

  it('warns about small regions and a difficulty mismatch (without refusing)', () => {
    const result = convertTemplate(svg(regions('<circle id="r-dot" cx="100" cy="100" r="5"/>' + OK_REGION)));
    expect(result.smallRegions).toEqual(['r-dot']);
    expect(result.warnings[0]).toMatch(/^small_regions/);
    expect(difficultyWarning('easy', 2)).toMatch(/^difficulty_mismatch/);
    expect(difficultyWarning('advanced', 60)).toBeNull();
  });

  describe('refuses unsafe or unsupported content', () => {
    const cases: [string, Buffer, string][] = [
      ['script element', svg(regions(OK_REGION) + '<script>alert(1)</script>'), 'text_not_allowed'],
      ['empty script element', svg(regions(OK_REGION) + '<script/>'), 'element_not_allowed'],
      ['foreignObject', svg(regions(OK_REGION + '<foreignObject/>')), 'element_not_allowed'],
      ['image', svg(regions('<image id="r-i" href="x.png"/>')), 'element_not_allowed'],
      ['use', svg(regions('<use href="#r-a"/>')), 'element_not_allowed'],
      ['style element', svg('<style/>' + regions(OK_REGION)), 'element_not_allowed'],
      ['animate', svg(regions('<path id="r-a" d="M0,0 L9,9 Z"><animate/></path>')), 'element_not_allowed'],
      [
        'event handler',
        svg(regions('<path id="r-a" onclick="x()" d="M10,10 L100,10 L100,100 Z"/>')),
        'attribute_not_allowed',
      ],
      ['onload on root', svg(regions(OK_REGION), 'viewBox="0 0 800 1000" onload="x()"'), 'attribute_not_allowed'],
      [
        'href',
        svg(regions('<path id="r-a" href="https://x" d="M10,10 L100,10 L100,100 Z"/>')),
        'attribute_not_allowed',
      ],
      [
        'xlink',
        svg(regions('<path id="r-a" xlink:href="#x" d="M10,10 L100,10 L100,100 Z"/>')),
        'attribute_not_allowed',
      ],
      [
        'style attribute',
        svg(regions('<path id="r-a" style="fill:red" d="M10,10 L100,10 L100,100 Z"/>')),
        'attribute_not_allowed',
      ],
      [
        'class attribute',
        svg(regions('<path id="r-a" class="x" d="M10,10 L100,10 L100,100 Z"/>')),
        'attribute_not_allowed',
      ],
      [
        'transform',
        svg(regions('<path id="r-a" transform="scale(2)" d="M10,10 L100,10 L100,100 Z"/>')),
        'attribute_not_allowed',
      ],
      [
        'url() fill',
        svg(regions('<path id="r-a" fill="url(#g)" d="M10,10 L100,10 L100,100 Z"/>')),
        'attribute_not_allowed',
      ],
      [
        'javascript in data',
        svg(regions('<path id="r-a" data-x="javascript:alert(1)" d="M10,10 L100,10 L100,100 Z"/>')),
        'attribute_not_allowed',
      ],
      [
        'DOCTYPE',
        Buffer.from(`<!DOCTYPE svg><svg ${NS} viewBox="0 0 8 8">${regions(OK_REGION)}</svg>`),
        'doctype_not_allowed',
      ],
      [
        'entity declaration',
        Buffer.from(`<!DOCTYPE svg [<!ENTITY x "y">]><svg ${NS} viewBox="0 0 8 8"></svg>`),
        'doctype_not_allowed',
      ],
      [
        'entity reference',
        svg(regions('<path id="r-a" data-x="&xxe;" d="M10,10 L100,10 L100,100 Z"/>')),
        'entity_not_allowed',
      ],
      ['CDATA', svg('<![CDATA[x]]>' + regions(OK_REGION)), 'cdata_not_allowed'],
      ['comment', svg('<!-- hi -->' + regions(OK_REGION)), 'comment_not_allowed'],
      [
        'processing instruction',
        svg('<?xml-stylesheet href="x.css"?>' + regions(OK_REGION)),
        'processing_instruction_not_allowed',
      ],
      ['text content', svg(regions(OK_REGION) + 'hello'), 'text_not_allowed'],
      ['open region', svg(regions('<path id="r-a" d="M10,10 L100,10 L100,100"/>')), 'open_region'],
      ['invalid path', svg(regions('<path id="r-a" d="M10,10 X100,10 Z"/>')), 'invalid_path'],
      ['out of bounds', svg(regions('<path id="r-a" d="M10,10 L5000,10 L100,100 Z"/>')), 'out_of_bounds'],
      ['missing region id', svg(regions('<path d="M10,10 L100,10 L100,100 Z"/>')), 'invalid_region_id'],
      ['duplicate region id', svg(regions(OK_REGION + OK_REGION)), 'duplicate_region_id'],
      ['no regions group', svg('<g id="details"><path d="M1,1 L5,5"/></g>'), 'no_regions'],
      ['unknown group', svg(regions(OK_REGION) + '<g id="extra"/>'), 'invalid_structure'],
      ['nested group', svg(regions('<g id="inner"/>')), 'invalid_structure'],
      [
        'bad color',
        svg(regions('<path id="r-a" data-suggested="red" d="M10,10 L100,10 L100,100 Z"/>')),
        'invalid_color',
      ],
      ['no viewBox', svg(regions(OK_REGION), ''), 'invalid_viewbox'],
      ['not svg root', Buffer.from(`<g ${NS}></g>`), 'invalid_structure'],
      ['unclosed tag', Buffer.from(`<svg ${NS} viewBox="0 0 8 8"><g id="regions">`), 'malformed_xml'],
      ['two roots', Buffer.from(`<svg ${NS} viewBox="0 0 8 8"/><svg/>`), 'malformed_xml'],
      ['wrong namespace', Buffer.from('<svg xmlns="http://evil" viewBox="0 0 8 8"></svg>'), 'attribute_not_allowed'],
      ['invalid UTF-8', Buffer.from([0x3c, 0x73, 0x76, 0x67, 0xff, 0xfe]), 'invalid_encoding'],
      ['empty file', Buffer.alloc(0), 'empty_file'],
      ['too large', Buffer.alloc(SVG_MAX_BYTES + 1, 0x20), 'file_too_large'],
    ];
    it.each(cases)('%s', (_name, file, code) => {
      expect(rejection(file)).toBe(code);
    });

    it('too many regions', () => {
      const many = Array.from({ length: MAX_REGIONS + 1 }, (_, i) => `<circle id="r-c${i}" cx="100" cy="100" r="50"/>`);
      expect(rejection(svg(regions(many.join(''))))).toBe('too_many_regions');
    });

    it('too many path commands', () => {
      const d = 'M10,10 ' + 'L20,20 '.repeat(20_001) + 'Z';
      expect(rejection(svg(regions(`<path id="r-a" d="${d}"/>`)))).toBe('too_complex');
    });

    it('deep nesting', () => {
      const deep = '<g>'.repeat(10) + '</g>'.repeat(10);
      expect(rejection(svg(deep))).toBe('too_deep');
    });
  });

  it('the preview SVG is written from the model only', () => {
    const result = convertTemplate(
      svg(regions('<path id="r-a" data-suggested="#ff0000" d="M10,10 L100,10 L100,100 Z"/>')),
    );
    const text = modelToSvg(result.body);
    expect(text).toContain('<path fill="#ff0000" d="M10,10 L100,10 L100,100 Z"/>');
    expect(text).not.toContain('r-a');
  });
});

describe('path data', () => {
  it('turns relative, H/V, S/T and arc commands into absolute M L C Q A Z', () => {
    const segments = parsePathData('m10 10 h20 v20 H5 V10 c1,1 2,2 3,3 s4,4 5,5 q1 1 2 2 t3 3 a5 5 0 1 1 10 0 z', 100);
    expect(serializePath(segments)).toBe(
      'M10,10 L30,10 L30,30 L5,30 L5,10 C6,11 7,12 8,13 C9,14 12,17 13,18 Q14,19 15,20 Q16,21 18,23 A5,5 0 1 1 28,23 Z',
    );
    expect(isClosed(segments)).toBe(true);
  });

  it('reads compact arc flags and implicit repeats after M', () => {
    expect(serializePath(parsePathData('M0,0 10,0 10,10a5,5 0 0110,0Z', 100))).toBe(
      'M0,0 L10,0 L10,10 A5,5 0 0 1 20,10 Z',
    );
  });

  it('rounds to 0.1 and treats zero-radius arcs as lines', () => {
    expect(serializePath(parsePathData('M0.04,1.26 A0,5 0 0 0 10.06,0', 10))).toBe('M0,1.3 L10.1,0');
  });

  it('detects open subpaths', () => {
    expect(isClosed(parsePathData('M0,0 L1,1 Z M5,5 L6,6', 10))).toBe(false);
    expect(isClosed(parsePathData('M0,0 L1,1 Z M5,5 L6,6 Z', 10))).toBe(true);
  });

  it('measures arcs, not only their end points', () => {
    const b = pathBounds(parsePathData('M50,100 A50,50 0 1 0 150,100 A50,50 0 1 0 50,100 Z', 10));
    expect(b.minY).toBeCloseTo(50, 0);
    expect(b.maxY).toBeCloseTo(150, 0);
  });

  it.each(['L1,1', 'M1', 'M1,1 A1,1 0 2 0 3,3', 'M1,1 L1e999,1', 'M1,1 Z 5,5', 'M1,1 L2,2 @'])('refuses %s', (d) => {
    expect(() => parsePathData(d, 10)).toThrow(SvgRejected);
  });
});
