import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const manifest: { name: string; version: string } = require('../package.json');
export const VERSION = manifest.version;

const MAX_METADATA_BYTES = 256 * 1024;
const HOUR_MS = 60 * 60 * 1000;
const release = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function isNewerRelease(latest: string, current: string): boolean {
  const installed = current.split('+')[0]!;
  const base = installed.split('-')[0]!;
  if (!release.test(latest) || !release.test(base)) return false;
  const order = latest.localeCompare(base, 'en', { numeric: true });
  return order > 0 || (order === 0 && installed.includes('-'));
}

// Source checkouts carry a placeholder version until the release workflow stamps it.
const installedPackage = existsSync(new URL('../.git', import.meta.url)) ? undefined : manifest;

async function readMetadata(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return;
  const bytes = Buffer.alloc(MAX_METADATA_BYTES);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > bytes.length) {
        await reader.cancel();
        return;
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(bytes.toString('utf8', 0, size)) as { name?: string; version?: string; deprecated?: string };
}

export function createUpdateCheck(signal: AbortSignal, pkg = installedPackage) {
  if (!pkg) return () => undefined;
  const { name, version } = pkg;
  let update: { packageName: string; version: string } | undefined;
  let nextCheck = 0;
  let failures = 0;
  async function refresh() {
    for (const registry of ['registry.npmjs.org', 'registry.npmmirror.com']) {
      if (signal.aborted) return;
      try {
        const url = `https://${registry}/${name.replace('/', '%2f')}/latest`;
        const response = await fetch(url, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          credentials: 'omit',
        });
        if (!response.ok) {
          await response.body?.cancel();
          continue;
        }
        const data = await readMetadata(response);
        if (data?.name !== name || typeof data.version !== 'string' || !release.test(data.version)) continue;
        update =
          !data.deprecated && isNewerRelease(data.version, version)
            ? { packageName: name, version: data.version }
            : undefined;
        failures = 0;
        nextCheck = Date.now() + HOUR_MS;
        return;
      } catch {
        // Update notices are optional. Try the mirror and keep the last successful result offline.
      }
    }
    failures++;
    nextCheck = Date.now() + (failures < 5 ? 30_000 : HOUR_MS);
    if (failures >= 5) failures = 0;
  }
  return () => {
    if (!signal.aborted && Date.now() >= nextCheck) {
      nextCheck = Infinity;
      void refresh();
    }
    return update;
  };
}
