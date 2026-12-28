/** A small storefront-only cache. No credentials, profile, drafts, or order data belong here. */
export function createPublicReadCache<T>(ttlMs = 20_000, maxEntries = 12, now = Date.now, first?: { key: string; data: T }) {
  const values = new Map<string, { data: T; readAt: number }>(first ? [[first.key, { data: first.data, readAt: now() }]] : []);
  const pending = new Map<string, Promise<T>>();
  return {
    peek(key: string) {
      return values.get(key)?.data;
    },
    read(key: string, load: () => Promise<T>, revalidate = false): Promise<T> {
      const ongoing = pending.get(key);
      if (ongoing) return ongoing;
      const cached = values.get(key);
      if (!revalidate && cached && now() - cached.readAt < ttlMs) return Promise.resolve(cached.data);
      const task = Promise.resolve().then(load).then((data) => {
        values.delete(key);
        values.set(key, { data, readAt: now() });
        while (values.size > maxEntries) {
          const oldest = values.keys().next().value;
          if (oldest !== undefined) values.delete(oldest);
        }
        return data;
      }).finally(() => {
        pending.delete(key);
      });
      pending.set(key, task);
      return task;
    },
  };
}
