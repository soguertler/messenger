import { MatrixClient, type SavedSession } from "@messenger/bindings/client";
import { deleteAccountState } from "./cache";
import { withDatabase } from "./database";
import {
  emojiRecentsKey,
  sessionChannel,
  widgetPermissionKey,
  type LegacyBrowserState,
  type SessionChange,
} from "./protocol";
import type { Database } from "@sqlite.org/sqlite-wasm";

const registry = "session-registry";
const deletionPrefix = "messenger.matrix.deleteStore.";

function read<T>(database: Database, account: string, key: string): T | undefined {
  const value = database.selectValue("SELECT value FROM state WHERE account = ? AND key = ?", [
    account,
    key,
  ]);
  return typeof value === "string" ? (JSON.parse(value) as T) : undefined;
}

function remove(database: Database, account: string, key: string) {
  database.exec({ sql: "DELETE FROM state WHERE account = ? AND key = ?", bind: [account, key] });
}

function insert(database: Database, account: string, key: string, value: unknown, replace = false) {
  database.exec({
    sql: `INSERT OR ${replace ? "REPLACE" : "IGNORE"} INTO state VALUES (?, ?, ?)`,
    bind: [account, key, JSON.stringify(value)],
  });
}

function notify(store: SessionChange) {
  const channel = new BroadcastChannel(sessionChannel);
  channel.postMessage(store);
  channel.close();
}

export function registerSession(session: SavedSession, activate: boolean) {
  return withDatabase((database) =>
    database.transaction(() => {
      insert(database, session.store, "session", session, true);
      if (activate) insert(database, registry, "active", session.store, true);
    }),
  ).then(() => {
    if (activate) notify(session.store);
  });
}

export function resolveSession(browser?: LegacyBrowserState) {
  return withDatabase((database) =>
    database.transaction(() => {
      if (browser && !read(database, registry, "imported")) {
        importBrowser(database, browser);
        insert(database, registry, "imported", true);
      }
      const store = read<string>(database, registry, "active");
      if (!store || read(database, registry, "delete:" + store)) return;
      return read<SavedSession>(database, store, "session");
    }),
  );
}

function importBrowser(database: Database, browser: LegacyBrowserState) {
  for (const [key] of browser.entries) {
    if (key.startsWith(deletionPrefix))
      insert(database, registry, "delete:" + key.slice(deletionPrefix.length), true);
  }
  if (!browser.pointer) return;
  let legacy: SavedSession | undefined;
  if (!browser.pointer.startsWith("store:")) {
    try {
      legacy = MatrixClient.parseSession(browser.pointer);
    } catch {
      return;
    }
  }
  const store = legacy?.store ?? browser.pointer.slice("store:".length);
  if (!store || read(database, registry, "delete:" + store)) return;
  if (legacy) insert(database, store, "session", legacy);
  if (!read(database, store, "session")) return;
  insert(database, registry, "active", store);
  if (browser.selection.room || browser.selection.space)
    insert(database, store, "selection", browser.selection);
  const permissionPrefix = `messenger.widgetPermission.${encodeURIComponent(store)}:`;
  for (const [key, value] of browser.entries) {
    try {
      if (key === "messenger.emojiRecents." + store) {
        const items: unknown = JSON.parse(value);
        if (Array.isArray(items))
          insert(
            database,
            store,
            emojiRecentsKey,
            items.filter((id) => typeof id === "string").slice(0, 24),
          );
      } else if (key.startsWith(permissionPrefix)) {
        const ids: unknown = JSON.parse(key.slice(permissionPrefix.length));
        if (!Array.isArray(ids) || typeof ids[0] !== "string" || typeof ids[1] !== "string")
          continue;
        const permission: unknown = value.startsWith("https:") ? [value, true] : JSON.parse(value);
        if (
          Array.isArray(permission) &&
          typeof permission[0] === "string" &&
          typeof permission[1] === "boolean"
        )
          insert(database, store, widgetPermissionKey(ids[0], ids[1]), permission);
      }
    } catch {
      // Ignore malformed legacy preferences.
    }
  }
}

export function endSession(store: string, revoked = false) {
  return withDatabase((database) =>
    database.transaction(() => {
      insert(database, registry, "delete:" + store, true);
      if (read(database, registry, "active") !== store) return false;
      remove(database, registry, "active");
      return true;
    }),
  ).then((ended) => {
    if (ended) notify(revoked ? { revoked: store } : null);
  });
}

export function purgeSession(store: string) {
  return navigator.locks.request("messenger.delete." + store, async () => {
    if (!(await withDatabase((database) => read(database, registry, "delete:" + store)))) return;
    await deleteAccountState(store);
    const iconCache = `messenger-widget-icons:${encodeURIComponent(store)}`;
    await Promise.all([
      MatrixClient.deleteStore(store),
      navigator.locks.request(iconCache, () => globalThis.caches?.delete(iconCache)),
    ]);
    await withDatabase((database) => remove(database, registry, "delete:" + store));
  });
}

export async function purgePending() {
  const stores = await withDatabase((database) =>
    database
      .selectValues("SELECT substr(key, 8) FROM state WHERE account = ? AND key LIKE 'delete:%'", [
        registry,
      ])
      .filter((store): store is string => typeof store === "string"),
  );
  await Promise.all(stores.map(purgeSession));
}
