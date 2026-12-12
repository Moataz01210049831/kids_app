import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';

import { toErrorBody } from './all-exceptions.filter';

const request = { id: 'req-12345678', originalUrl: '/creativity-api/v1/x?token=abc' };

describe('toErrorBody', () => {
  it('keeps the status and message of HTTP exceptions', () => {
    expect(toErrorBody(new NotFoundException('Artwork not found'), request)).toMatchObject({
      statusCode: 404,
      error: 'Not Found',
      message: 'Artwork not found',
      requestId: 'req-12345678',
      path: '/creativity-api/v1/x',
    });
  });

  it('never includes the query string', () => {
    expect(JSON.stringify(toErrorBody(new NotFoundException(), request))).not.toContain('token');
  });

  it('drops the query string from Nest route-not-found messages only', () => {
    expect(toErrorBody(new NotFoundException('Cannot GET /v1/x?token=abc'), request).message).toBe('Cannot GET /v1/x');
    expect(toErrorBody(new NotFoundException('Is this right?'), request).message).toBe('Is this right?');
  });

  it('keeps the list of validation messages', () => {
    const body = toErrorBody(new BadRequestException(['name must be a string', 'age must be an integer']), request);
    expect(body.statusCode).toBe(400);
    expect(body.message).toEqual(['name must be a string', 'age must be an integer']);
  });

  it('handles exceptions created with a plain string response', () => {
    expect(toErrorBody(new ServiceUnavailableException('Database not reachable'), request)).toMatchObject({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Database not reachable',
    });
  });

  it('hides internal error details', () => {
    const body = toErrorBody(new Error('E11000 duplicate key mongodb+srv://user:pass@host'), request);
    expect(body).toMatchObject({ statusCode: 500, error: 'Internal Server Error' });
    expect(JSON.stringify(body)).not.toContain('mongodb');
  });
});
