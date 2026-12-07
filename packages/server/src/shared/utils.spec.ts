import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractErrorMessage, fetchWithError, ApiError } from 'shared/utils';

describe('ApiError.isTransient', () => {
  it.each([
    ['network error (null status)', null, false],
    ['timeout', null, true],
    ['HTTP 429 rate limit', 429, false],
    ['HTTP 500', 500, false],
    ['HTTP 502', 502, false],
    ['HTTP 503', 503, false],
    ['HTTP 504', 504, false],
  ])('returns true for %s', (_label, status, isTimeout) => {
    expect(new ApiError('err', status, isTimeout).isTransient).toBe(true);
  });

  it.each([400, 401, 403, 404, 409, 422])(
    'returns false for client error HTTP %i',
    (status) => {
      expect(new ApiError('err', status, false).isTransient).toBe(false);
    },
  );
});

describe('fetchWithError — ApiError & header merging', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws non-transient ApiError for JSON 409 responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Order already paid' }), {
        status: 409,
        statusText: 'Conflict',
        headers: { 'content-type': 'application/json' },
      }),
    );

    const err = await fetchWithError('http://localhost/orders/1/pay').catch(
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      message: 'Order already paid',
      status: 409,
      isTimeout: false,
      isTransient: false,
    });
  });

  it('throws transient ApiError with fallback text for non-JSON 502 responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<html>Bad Gateway</html>', {
        status: 502,
        statusText: 'Bad Gateway',
        headers: { 'content-type': 'text/html' },
      }),
    );

    const err = await fetchWithError('http://localhost/products').catch(
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      message: 'HTTP 502: Bad Gateway',
      status: 502,
      isTimeout: false,
      isTransient: true,
    });
  });

  it('throws transient timeout ApiError when the request exceeds timeout', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }),
    );

    const err = await fetchWithError('http://localhost/slow', {
      timeout: 20,
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: null,
      isTimeout: true,
      isTransient: true,
    });
    expect((err as ApiError).message).toContain('timed out after 20ms');
  });

  it('throws transient ApiError on network rejections', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    );

    const err = await fetchWithError('http://localhost/products').catch(
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: null,
      isTimeout: false,
      isTransient: true,
    });
  });

  it('preserves custom headers alongside default Content-Type', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await fetchWithError('http://localhost/orders', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'idem-abc-123' },
      body: JSON.stringify({}),
    });

    const passedHeaders = new Headers(fetchSpy.mock.calls[0][1]?.headers);
    expect(passedHeaders.get('content-type')).toBe('application/json');
    expect(passedHeaders.get('idempotency-key')).toBe('idem-abc-123');
  });
});

describe('extractErrorMessage', () => {
  it('handles Error instances, strings, arrays, Zod errors, and nested error objects', () => {
    expect(extractErrorMessage(new Error('Boom'))).toBe('Boom');
    expect(extractErrorMessage('  Plain message  ')).toBe('Plain message');
    expect(extractErrorMessage('   ', 'Fallback')).toBe('Fallback');
    expect(extractErrorMessage({ message: ['First', 'Second'] })).toBe(
      'First, Second',
    );
    expect(
      extractErrorMessage({
        errors: [{ path: ['items', 0, 'quantity'], message: 'Too small' }],
      }),
    ).toBe('items.0.quantity: Too small');
    expect(extractErrorMessage({ error: { message: 'Nested failure' } })).toBe(
      'Nested failure',
    );
    expect(extractErrorMessage(null, 'Default')).toBe('Default');
  });
});

describe('fetchWithError', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('returns parsed JSON on 2xx responses', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const data = await fetchWithError<{ ok: boolean }>('http://api/test');
    expect(data).toEqual({ ok: true });
  });

  it('throws extracted server error message on non-2xx JSON responses', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ message: ['email is invalid', 'items is empty'] }),
        {
          status: 400,
          statusText: 'Bad Request',
          headers: { 'content-type': 'application/json' },
        },
      ),
    );

    await expect(fetchWithError('http://api/orders')).rejects.toThrow(
      'email is invalid, items is empty',
    );
  });

  it('throws descriptive error on non-JSON or empty error responses', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('Bad Gateway', {
        status: 502,
        statusText: 'Bad Gateway',
        headers: { 'content-type': 'text/plain' },
      }),
    );

    await expect(fetchWithError('http://api/orders')).rejects.toThrow(
      'HTTP 502: Bad Gateway',
    );
  });

  it('formats AbortError as a timeout error', async () => {
    const abortError = new Error('Aborted');
    abortError.name = 'AbortError';
    globalThis.fetch = vi.fn().mockRejectedValue(abortError);

    await expect(
      fetchWithError('http://api/slow', { timeout: 50 }),
    ).rejects.toThrow('Request timeout: The request to http://api/slow');
  });
});
