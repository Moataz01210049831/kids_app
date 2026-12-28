import { sampleModel, summary } from '../testing/coloring-fixtures';

import { parseColoringModel, parseSummary } from './model-schema';

const raw = () => {
  const m = sampleModel() as unknown as Record<string, unknown> & { regions: Record<string, unknown>[] };
  // The server omits "suggested" when there is none.
  m.regions = m.regions.map((r) => ({
    id: r['id'],
    d: r['d'],
    ...(r['suggested'] ? { suggested: r['suggested'] } : {}),
  }));
  return JSON.parse(JSON.stringify(m)) as Record<string, unknown> & { regions: Record<string, unknown>[] };
};

describe('parseColoringModel', () => {
  it('accepts the normalized model and checks the expected slug and version', () => {
    const model = parseColoringModel(raw(), { slug: 'teddy-bear', version: 1 });
    expect(model?.regions).toHaveLength(3);
    expect(model?.regions[0]).toEqual({ id: 'r-bg', d: 'M0,0 L800,0 L800,1000 L0,1000 Z', suggested: '#e3f2fd' });
    expect(parseColoringModel(raw(), { slug: 'teddy-bear', version: 2 })).toBeNull();
    expect(parseColoringModel(raw(), { slug: 'other', version: 1 })).toBeNull();
  });

  it('accepts arcs in the server format', () => {
    const m = raw();
    m.regions[0]['d'] = 'M50,100 A50,50 0 1 0 150,100 A50,50 0 1 0 50,100 Z';
    expect(parseColoringModel(m)).not.toBeNull();
  });

  const broken: [string, (m: ReturnType<typeof raw>) => void][] = [
    ['another schema', (m) => (m['schema'] = 2)],
    ['markup in a path', (m) => (m.regions[0]['d'] = 'M0,0 L1,1 Z"/><script>')],
    ['relative commands', (m) => (m.regions[0]['d'] = 'M0,0 l10,10 Z')],
    ['url() color', (m) => (m.regions[0]['suggested'] = 'url(#x)')],
    ['named color', (m) => (m.regions[0]['suggested'] = 'red')],
    ['bad region id', (m) => (m.regions[0]['id'] = 'onload')],
    ['duplicate region id', (m) => (m.regions[1]['id'] = 'r-bg')],
    ['no regions', (m) => (m.regions = [])],
    ['bad viewBox', (m) => (m['viewBox'] = [0, 0, -1, 10])],
    ['bad stroke color', (m) => ((m['style'] as Record<string, unknown>)['stroke'] = 'javascript:x')],
    ['huge stroke width', (m) => ((m['style'] as Record<string, unknown>)['regionWidth'] = 500)],
    ['bad detail path', (m) => (m['details'] = ['<path>'])],
    ['bad slug', (m) => (m['slug'] = '../x')],
  ];
  it.each(broken)('refuses a model with %s', (_name, change) => {
    const m = raw();
    change(m);
    expect(parseColoringModel(m)).toBeNull();
  });

  it('refuses non-objects and stays fast on hostile input', () => {
    expect(parseColoringModel(null)).toBeNull();
    expect(parseColoringModel([])).toBeNull();
    const m = raw();
    m.regions[0]['d'] = 'M' + '1'.repeat(5000) + 'x';
    const start = Date.now();
    expect(parseColoringModel(m)).toBeNull();
    expect(Date.now() - start).toBeLessThan(200);
  });
});

describe('parseSummary', () => {
  it('keeps known fields and drops malformed entries', () => {
    expect(parseSummary({ ...summary('teddy-bear'), extra: 'x' })).toEqual(summary('teddy-bear'));
    expect(parseSummary({ ...summary('teddy-bear'), category: 'robots' })).toBeNull();
    expect(parseSummary({ ...summary('teddy-bear'), id: 'Bad Id' })).toBeNull();
    expect(parseSummary({ ...summary('teddy-bear'), version: 0 })).toBeNull();
  });
});
