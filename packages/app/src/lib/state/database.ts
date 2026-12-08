import sqlite3InitModule, { type Database, type SAHPoolUtil } from "@sqlite.org/sqlite-wasm";

import { migrateCache } from "./cache-schema";

const sqlite = sqlite3InitModule();
let pool: SAHPoolUtil | undefined;
let initialized = false;

type DatabaseOperation = {
  run: (database: Database) => () => void;
  reject: (error: unknown) => void;
};

const operations: DatabaseOperation[] = [];
let flushing = false;

export function withDatabase<T>(operation: (database: Database) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    operations.push({
      run(database) {
        try {
          const value = operation(database);
          return () => resolve(value);
        } catch (error) {
          return () => reject(error);
        }
      },
      reject,
    });
    if (!flushing) void flushOperations();
  });
}

async function flushOperations() {
  flushing = true;
  while (operations.length) {
    let batch: DatabaseOperation[] | undefined;
    try {
      const completed = await accessDatabase((database) => {
        batch = operations.splice(0, 64);
        return batch.map((operation) => operation.run(database));
      });
      for (const complete of completed) complete();
    } catch (error) {
      for (const operation of batch ?? operations.splice(0, 64)) operation.reject(error);
    }
  }
  flushing = false;
}

function accessDatabase<T>(operation: (database: Database) => T): Promise<T> {
  return navigator.locks.request("messenger.sqlite", async () => {
    const api = await sqlite;
    if (pool) await pool.unpauseVfs();
    else pool = await api.installOpfsSAHPoolVfs({ directory: ".messenger-state" });
    try {
      const database = new pool.OpfsSAHPoolDb("/messenger.sqlite3");
      try {
        database.exec("PRAGMA secure_delete = ON");
        if (!initialized) {
          database.transaction(() => {
            const version = database.selectValue("PRAGMA user_version");
            if (version === 2) return;
            if (version === 0) {
              database.exec(`
          CREATE TABLE IF NOT EXISTS state (
            account TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
            PRIMARY KEY (account, key)
          );
          CREATE TABLE IF NOT EXISTS actions (
            sequence INTEGER PRIMARY KEY,
            account TEXT NOT NULL, id TEXT NOT NULL UNIQUE,
            method TEXT NOT NULL, args TEXT NOT NULL, file BLOB,
            status TEXT NOT NULL DEFAULT 'pending', error TEXT, result TEXT,
            updated INTEGER NOT NULL
          );
          CREATE INDEX IF NOT EXISTS pending_actions ON actions(account, status, sequence);
            `);
              migrateCache(database);
            }
            database.exec(`
              CREATE TABLE IF NOT EXISTS timeline_cursor_pages (
                account TEXT NOT NULL, room_id TEXT NOT NULL, cursor TEXT NOT NULL,
                page TEXT NOT NULL, fetched INTEGER NOT NULL,
                PRIMARY KEY (account, room_id, cursor)
              );
              PRAGMA user_version = 2;
            `);
          });
          initialized = true;
        }
        return operation(database);
      } finally {
        database.close();
      }
    } finally {
      pool.pauseVfs();
    }
  });
}

export function readState<T>(account: string, key: string): Promise<T | undefined> {
  return withDatabase((database) => {
    const value = database.selectValue("SELECT value FROM state WHERE account = ? AND key = ?", [
      account,
      key,
    ]);
    return typeof value === "string" ? (JSON.parse(value) as T) : undefined;
  });
}

export function requireSession(database: Database, account: string) {
  if (!database.selectValue("SELECT 1 FROM state WHERE account = ? AND key = 'session'", [account]))
    throw new Error("The Matrix session is closed.");
}

export function writeState(account: string, key: string, value: unknown) {
  return withDatabase((database) => {
    if (account !== "preferences" && key !== "session") requireSession(database, account);
    database.exec({
      sql: "REPLACE INTO state (account, key, value) VALUES (?, ?, ?)",
      bind: [account, key, JSON.stringify(value)],
    });
  });
}
