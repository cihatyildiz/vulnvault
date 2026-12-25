import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { BUNDLE_LIMITS, readBundle } from '@/lib/backup/service';

/** A zip bomb is small on the wire, so the upload limit does not stop it. */
describe('backup decompression limits', () => {
  const zeros = new Uint8Array(1024 * 1024);
  const zip = zipSync({ 'a.bin': zeros, 'b.bin': zeros });
  const refused = /expands to more data/;

  it.each([
    ['entry count', { ...BUNDLE_LIMITS, entries: 1 }],
    ['entry size', { ...BUNDLE_LIMITS, entryBytes: 1024 }],
    ['total size', { ...BUNDLE_LIMITS, totalBytes: 1.5 * 1024 * 1024 }],
  ])('refuses an archive over the %s limit', (_name, limits) => {
    expect(zip.byteLength).toBeLessThan(10_000);
    expect(() => readBundle(zip, limits)).toThrow(refused);
  });

  it('reads on to the usual checks when within limits', () => {
    expect(() => readBundle(zip)).toThrow(/not a VulnVault backup/);
  });
});
