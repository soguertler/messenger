export function createRequestCache<T>(request: (key: string) => Promise<T>) {
  const entries = new Map<string, Promise<T>>();
  function load(key: string) {
    const cached = entries.get(key);
    if (cached) return cached;
    const result = request(key).catch((error: unknown) => {
      if (entries.get(key) === result) entries.delete(key);
      throw error;
    });
    entries.set(key, result);
    return result;
  }
  return { load, forget: (key: string) => entries.delete(key) };
}
