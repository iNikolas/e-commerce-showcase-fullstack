import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractErrorMessage, fetchWithError } from 'shared/utils';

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
    expect(
      extractErrorMessage({ error: { message: 'Nested failure' } }),
    ).toBe('Nested failure');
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
