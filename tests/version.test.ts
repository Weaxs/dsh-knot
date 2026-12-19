import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUpdateCheck, isNewerRelease } from '../src/version.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Knot update notices', () => {
  it.each([
    ['0.2.10', '0.2.9', true],
    ['0.2.9', '0.2.10', false],
    ['0.2.3', '0.2.3', false],
    ['0.2.3', '0.2.3+build.1', false],
    ['0.2.3', '0.2.3-rc.1', true],
    ['0.2.4-rc.1', '0.2.3', false],
    ['invalid', '0.2.3', false],
  ] as const)('compares %s against %s', (latest, current, newer) => {
    expect(isNewerRelease(latest, current)).toBe(newer);
  });

  it('cancels oversized chunked metadata and uses the mirror without waiting for EOF', async () => {
    const name = 'dsh-knot';
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(256 * 1024));
        controller.enqueue(new Uint8Array(1));
      },
      cancel,
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(body))
      .mockResolvedValueOnce(Response.json({ name, version: '0.2.3' }));
    vi.stubGlobal('fetch', fetch);
    const read = createUpdateCheck(new AbortController().signal, { name, version: '0.2.1' });
    expect(read()).toBeUndefined();
    await vi.waitFor(() => expect(read()?.version).toBe('0.2.3'));
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(['dsh-knot', '@weaxs/dsh-knot'])(
    'shares background checks for %s, retries and expires cached updates',
    async (name) => {
      vi.useFakeTimers();
      const controller = new AbortController();
      const read = createUpdateCheck(controller.signal, { name, version: '0.2.1' });
      const fetch = vi
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(Response.json({ name, version: '0.2.3' }));
      vi.stubGlobal('fetch', fetch);
      expect(read()).toBeUndefined();
      expect(read()).toBeUndefined();
      expect(fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(fetch.mock.calls.map(([url]) => url)).toEqual(
        ['registry.npmjs.org', 'registry.npmmirror.com'].map(
          (registry) => `https://${registry}/${name.replace('/', '%2f')}/latest`,
        ),
      );
      expect(read()).toEqual({ packageName: name, version: '0.2.3' });
      expect(fetch).toHaveBeenCalledTimes(2);
      fetch.mockRejectedValue(new Error('offline'));
      await vi.advanceTimersByTimeAsync(3600000);
      read();
      await vi.advanceTimersByTimeAsync(29999);
      expect(read()?.version).toBe('0.2.3');
      expect(fetch).toHaveBeenCalledTimes(4);
      await vi.advanceTimersByTimeAsync(1);
      fetch.mockResolvedValueOnce(Response.json({ name, version: '0.2.1' }));
      read();
      await vi.advanceTimersByTimeAsync(0);
      expect(read()).toBeUndefined();
      expect(fetch).toHaveBeenCalledTimes(5);
      controller.abort();
      await vi.advanceTimersByTimeAsync(3600000);
      read();
      expect(fetch).toHaveBeenCalledTimes(5);
    },
  );
});
