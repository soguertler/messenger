import type { Database } from "@sqlite.org/sqlite-wasm";

export const roomRows = `
  SELECT ?, item.value ->> '$.id', CAST(item.key AS INTEGER),
         item.value ->> '$.name', item.value ->> '$.lastActivity',
         item.value ->> '$.avatarUrl', item.value ->> '$.replacementRoomId',
         item.value ->> '$.isDirect', item.value ->> '$.isSpace', item.value ->> '$.isVideo',
         json_remove(item.value, '$.id', '$.name', '$.lastActivity', '$.avatarUrl',
                     '$.replacementRoomId', '$.isDirect', '$.isSpace', '$.isVideo')
  FROM json_each(?) AS item WHERE true
`;

export const inviteRows = `
  SELECT ?, value ->> '$.id', CAST(key AS INTEGER), value ->> '$.name'
  FROM json_each(?) WHERE true
`;

export const eventRows = `
  SELECT ?, ?, value ->> '$.event_id', ? + CAST(key AS INTEGER),
         value ->> '$.type', value ->> '$.sender', value ->> '$.origin_server_ts',
         value -> '$.content',
         json_remove(value, '$.event_id', '$.type', '$.sender', '$.origin_server_ts', '$.content')
  FROM json_each(?) WHERE true
`;

export function migrateCache(database: Database) {
  database.exec(`
    CREATE TABLE room_lists (account TEXT PRIMARY KEY NOT NULL, revision TEXT NOT NULL);
    CREATE TABLE rooms (
      account TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL,
      name TEXT NOT NULL, last_activity INTEGER, avatar_url TEXT, replacement_id TEXT,
      is_direct INTEGER NOT NULL, is_space INTEGER NOT NULL, is_video INTEGER,
      details TEXT NOT NULL,
      PRIMARY KEY (account, id)
    );
    CREATE INDEX rooms_order ON rooms(account, position);
    CREATE TABLE room_invites (
      account TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, name TEXT NOT NULL,
      PRIMARY KEY (account, id)
    );
    CREATE INDEX room_invites_order ON room_invites(account, position);
    CREATE TABLE timeline_pages (
      account TEXT NOT NULL, room_id TEXT NOT NULL, older TEXT,
      PRIMARY KEY (account, room_id)
    );
    CREATE TABLE timeline_events (
      account TEXT NOT NULL, room_id TEXT NOT NULL, event_id TEXT NOT NULL, position INTEGER NOT NULL,
      type TEXT NOT NULL, sender TEXT NOT NULL, timestamp INTEGER NOT NULL,
      content TEXT NOT NULL, metadata TEXT NOT NULL,
      PRIMARY KEY (account, room_id, event_id)
    );
    CREATE INDEX timeline_order ON timeline_events(account, room_id, position);
  `);
  for (const row of database.selectObjects(
    "SELECT account, key, value FROM state WHERE account != 'preferences' AND (key = 'rooms' OR key LIKE 'history:%')",
  )) {
    const { account, key, value } = row;
    if (typeof account !== "string" || typeof key !== "string" || typeof value !== "string")
      continue;
    if (key === "rooms") {
      const snapshot = JSON.parse(value) as { joinedRooms: unknown[]; invites: unknown[] };
      database.exec({
        sql: "INSERT INTO room_lists VALUES (?, ?)",
        bind: [account, crypto.randomUUID()],
      });
      database.exec({
        sql: "INSERT INTO rooms " + roomRows,
        bind: [account, JSON.stringify(snapshot.joinedRooms)],
      });
      database.exec({
        sql: "INSERT INTO room_invites " + inviteRows,
        bind: [account, JSON.stringify(snapshot.invites)],
      });
    } else {
      const room = key.slice("history:".length);
      const page = JSON.parse(value) as { older: string | null; events: unknown[] };
      database.exec({
        sql: "INSERT INTO timeline_pages VALUES (?, ?, ?)",
        bind: [account, room, page.older],
      });
      database.exec({
        sql: "INSERT INTO timeline_events " + eventRows + " ON CONFLICT DO NOTHING",
        bind: [account, room, 0, JSON.stringify(page.events)],
      });
    }
  }
  database.exec(
    "DELETE FROM state WHERE account != 'preferences' AND (key = 'rooms' OR key LIKE 'history:%')",
  );
}
