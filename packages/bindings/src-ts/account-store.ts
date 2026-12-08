const openingStores = new Map<string, number>();
let previousOpen: PropertyDescriptor | undefined;
const databaseSuffixes = [
  "",
  "::matrix-sdk-state",
  "::matrix-sdk-crypto",
  "::matrix-sdk-crypto-meta",
  "::event_cache",
  "::media",
];

function ownsDatabase(store: string, database: string) {
  return (
    databaseSuffixes.some((suffix) => database === store + suffix) ||
    database.startsWith(`backup-${store}-`)
  );
}

export async function openAccountStore<T>(store: string, open: () => Promise<T>): Promise<T> {
  const factory = indexedDB;
  if (!openingStores.size) {
    previousOpen = Object.getOwnPropertyDescriptor(factory, "open");
    factory.open = observeOpen(factory.open.bind(factory));
  }
  openingStores.set(store, (openingStores.get(store) ?? 0) + 1);
  try {
    return await open();
  } finally {
    const count = openingStores.get(store)! - 1;
    if (count) openingStores.set(store, count);
    else openingStores.delete(store);
    if (!openingStores.size) {
      if (previousOpen) Object.defineProperty(factory, "open", previousOpen);
      else Reflect.deleteProperty(factory, "open");
    }
  }
}

function observeOpen(open: IDBFactory["open"]): IDBFactory["open"] {
  return (name, version) => {
    const request = open(name, version);
    // The Matrix SDK owns the connections and does not expose a close method.
    if ([...openingStores.keys()].some((store) => ownsDatabase(store, name))) {
      request.addEventListener(
        "success",
        () => {
          const database = request.result;
          database.addEventListener("versionchange", (event) => {
            if (event.newVersion === null) database.close();
          });
        },
        { once: true },
      );
    }
    return request;
  };
}

export async function deleteAccountStore(store: string) {
  const names = new Set(databaseSuffixes.map((suffix) => store + suffix));
  const databases = await indexedDB.databases?.().catch(() => undefined);
  for (const { name } of databases ?? []) {
    if (name && ownsDatabase(store, name)) names.add(name);
  }
  await Promise.all(
    [...names].map(
      (name) =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.deleteDatabase(name);
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
        }),
    ),
  );
}
