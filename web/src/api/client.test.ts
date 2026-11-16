import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest, onUnauthorized } from './client';

function mockFetch(status: number, body: unknown) {
  return vi.fn().mockResolvedValue(
    new Response(body === undefined ? '' : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('apiRequest', () => {
  it('解析 { data }', async () => {
    vi.stubGlobal('fetch', mockFetch(200, { data: { ok: 1 } }));
    await expect(apiRequest('/x')).resolves.toEqual({ ok: 1 });
  });

  it('送出 JSON body 與 Content-Type', async () => {
    const fetchMock = mockFetch(200, { data: null });
    vi.stubGlobal('fetch', fetchMock);
    await apiRequest('/devices/a/control', { method: 'POST', body: { mode: 'MANUAL' } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/devices/a/control');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(init.body).toBe('{"mode":"MANUAL"}');
  });

  it('{ error } 轉成 ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(409, { error: { code: 'NOT_MANUAL', message: '請先切換到 MANUAL 模式' } }),
    );
    const error = await apiRequest('/x').catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'NOT_MANUAL', message: '請先切換到 MANUAL 模式' });
  });

  it('401 觸發導向登入', async () => {
    vi.stubGlobal('fetch', mockFetch(401, { error: { code: 'UNAUTHORIZED', message: '請先登入' } }));
    const listener = vi.fn();
    const off = onUnauthorized(listener);
    await apiRequest('/x').catch(() => undefined);
    expect(listener).toHaveBeenCalledTimes(1);
    await apiRequest('/auth/login', { skipUnauthorizedRedirect: true }).catch(() => undefined);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
  });

  it('網路錯誤轉成 NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(apiRequest('/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('非預期格式', async () => {
    vi.stubGlobal('fetch', mockFetch(200, { nope: true }));
    await expect(apiRequest('/x')).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });
});
