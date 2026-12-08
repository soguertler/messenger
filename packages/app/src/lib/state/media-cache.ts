const maxBytes = 24 * 1024 * 1024;
const maxItemBytes = 4 * 1024 * 1024;
const maxEntries = 128;

export function createMediaCache() {
  const entries = new Map<string, Blob>();
  let bytes = 0;
  return {
    read(key: string) {
      const value = entries.get(key);
      if (value) {
        entries.delete(key);
        entries.set(key, value);
      }
      return value;
    },
    store(key: string, value: Blob) {
      if (!value.size || value.size > maxItemBytes) return;
      bytes -= entries.get(key)?.size ?? 0;
      entries.delete(key);
      entries.set(key, value);
      bytes += value.size;
      for (const [oldest, blob] of entries) {
        if (bytes <= maxBytes && entries.size <= maxEntries) break;
        entries.delete(oldest);
        bytes -= blob.size;
      }
    },
  };
}
