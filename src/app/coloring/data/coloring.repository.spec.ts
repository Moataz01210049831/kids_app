import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { API_BASE_URL } from '../../core/api/api-config';
import { sampleModel, summary } from '../testing/coloring-fixtures';

import { RestColoringRepository } from './coloring.repository';
import { ColoringError } from './coloring.types';

const API = 'https://api.test/v1';

describe('RestColoringRepository', () => {
  let repo: RestColoringRepository;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: API_BASE_URL, useValue: API }],
    });
    repo = TestBed.inject(RestColoringRepository);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('lists with filters and cursor, dropping malformed entries', async () => {
    const page = repo.library({ category: 'animals', difficulty: 'easy' }, 'abc', 24);
    const req = backend.expectOne((r) => r.url === `${API}/coloring/templates`);
    expect(req.request.params.toString()).toBe('limit=24&category=animals&difficulty=easy&cursor=abc');
    req.flush({ items: [summary('teddy-bear'), { id: 'BAD' }], nextCursor: 'next_1' });
    expect(await page).toEqual({ items: [summary('teddy-bear')], nextCursor: 'next_1' });
  });

  it('downloads and validates a model; an invalid one is refused', async () => {
    const ok = repo.model('teddy-bear', 1);
    backend.expectOne(`${API}/coloring/templates/teddy-bear/versions/1/model`).flush(sampleModel());
    expect((await ok).regions).toHaveLength(3);

    const bad = repo.model('teddy-bear', 2);
    backend
      .expectOne(`${API}/coloring/templates/teddy-bear/versions/2/model`)
      .flush({ ...sampleModel(), version: 2, schema: 9 });
    await expect(bad).rejects.toEqual(new ColoringError('invalid-model'));

    const other = repo.model('teddy-bear', 3);
    backend.expectOne(`${API}/coloring/templates/teddy-bear/versions/3/model`).flush(sampleModel('happy-car', 3));
    await expect(other).rejects.toEqual(new ColoringError('invalid-model'));
  });

  it('maps errors', async () => {
    const missing = repo.model('teddy-bear', 1);
    backend
      .expectOne(() => true)
      .flush({ code: 'coloring_template_not_found' }, { status: 404, statusText: 'Not Found' });
    await expect(missing).rejects.toEqual(new ColoringError('not-found'));
    const offline = repo.library({ category: null, difficulty: null }, null, 10);
    backend.expectOne(() => true).error(new ProgressEvent('error'), { status: 0 });
    await expect(offline).rejects.toEqual(new ColoringError('network'));
  });
});
