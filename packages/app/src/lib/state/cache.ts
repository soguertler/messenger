import { applyMessageEdits } from "@/lib/message-edits";
import { messageSearchTerm, messageSnippet } from "@/lib/message-search";
import type { CachedMessageMatch } from "./protocol";
import type { HistoryPage, Room, RoomInvite, TimelineEvent } from "@messenger/bindings/client";
import type { Database } from "@sqlite.org/sqlite-wasm";
import { eventRows, inviteRows, roomRows } from "./cache-schema";
import { requireSession, withDatabase } from "./database";

type RoomList = { joinedRooms: Room[]; invites: RoomInvite[] };
type SavedRoomList = { revision: string; rooms: string; invites: string };
const cursorLifetime = 7 * 24 * 60 * 60 * 1000;
const cachedCursorPages = 256;
const cursorPageBytes = 512 * 1024;
const restorePageLimit = 12;
const restoreEventLimit = 400;

function diffRows(next: string, previous: string) {
  const before = new Map(
    (JSON.parse(previous) as RoomInvite[]).map((row, position) => [
      row.id,
      { position, value: JSON.stringify(row) },
    ]),
  );
  const changed: Record<number, RoomInvite> = {};
  (JSON.parse(next) as RoomInvite[]).forEach((row, position) => {
    const old = before.get(row.id);
    if (old?.position !== position || old.value !== JSON.stringify(row)) changed[position] = row;
    before.delete(row.id);
  });
  return { changed: JSON.stringify(changed), removed: JSON.stringify([...before.keys()]) };
}

export function readRooms(account: string): Promise<(RoomList & { revision: string }) | undefined> {
  return withDatabase((database) => {
    const revision = database.selectValue("SELECT revision FROM room_lists WHERE account = ?", [
      account,
    ]);
    if (typeof revision !== "string") return;
    const joinedRooms = database
      .selectObjects(
        `
      SELECT id, name, last_activity AS lastActivity, avatar_url AS avatarUrl,
             replacement_id AS replacementRoomId, is_direct AS isDirect,
             is_space AS isSpace, is_video AS isVideo, details
      FROM rooms WHERE account = ? ORDER BY position
    `,
        [account],
      )
      .map(
        ({ details, isDirect, isSpace, isVideo, ...room }) =>
          ({
            ...(JSON.parse(details as string) as object),
            ...room,
            isDirect: Boolean(isDirect),
            isSpace: Boolean(isSpace),
            ...(isVideo !== null && { isVideo: Boolean(isVideo) }),
          }) as Room,
      );
    const invites = database.selectObjects(
      "SELECT id, name FROM room_invites WHERE account = ? ORDER BY position",
      [account],
    ) as RoomInvite[];
    return { joinedRooms, invites, revision };
  });
}

export function saveRooms(
  account: string,
  rooms: string,
  invites: string,
  previous?: SavedRoomList,
) {
  const roomChanges = previous && diffRows(rooms, previous.rooms);
  const inviteChanges = previous && diffRows(invites, previous.invites);
  return withDatabase((database) =>
    database.transaction(() => {
      requireSession(database, account);
      const current = database.selectValue("SELECT revision FROM room_lists WHERE account = ?", [
        account,
      ]);
      const useDelta = previous && current === previous.revision;
      const revision = crypto.randomUUID();
      database.exec({ sql: "REPLACE INTO room_lists VALUES (?, ?)", bind: [account, revision] });
      database.exec({
        sql: `INSERT INTO rooms ${roomRows}
        ON CONFLICT(account, id) DO UPDATE SET
          position = excluded.position, name = excluded.name,
          last_activity = excluded.last_activity, avatar_url = excluded.avatar_url,
          replacement_id = excluded.replacement_id, is_direct = excluded.is_direct,
          is_space = excluded.is_space, is_video = excluded.is_video, details = excluded.details
        WHERE (rooms.position, rooms.name, rooms.last_activity, rooms.avatar_url,
               rooms.replacement_id, rooms.is_direct, rooms.is_space, rooms.is_video, rooms.details)
          IS NOT (excluded.position, excluded.name, excluded.last_activity, excluded.avatar_url,
                  excluded.replacement_id, excluded.is_direct, excluded.is_space, excluded.is_video,
                  excluded.details)`,
        bind: [account, useDelta && roomChanges ? roomChanges.changed : rooms],
      });
      database.exec({
        sql: `INSERT INTO room_invites ${inviteRows}
        ON CONFLICT(account, id) DO UPDATE SET position = excluded.position, name = excluded.name
        WHERE (room_invites.position, room_invites.name) IS NOT (excluded.position, excluded.name)`,
        bind: [account, useDelta && inviteChanges ? inviteChanges.changed : invites],
      });
      if (useDelta && roomChanges && inviteChanges) {
        database.exec({
          sql: "DELETE FROM rooms WHERE account = ? AND id IN (SELECT value FROM json_each(?))",
          bind: [account, roomChanges.removed],
        });
        database.exec({
          sql: "DELETE FROM room_invites WHERE account = ? AND id IN (SELECT value FROM json_each(?))",
          bind: [account, inviteChanges.removed],
        });
      } else {
        database.exec({
          sql: "DELETE FROM rooms WHERE account = ? AND id NOT IN (SELECT value ->> '$.id' FROM json_each(?))",
          bind: [account, rooms],
        });
        database.exec({
          sql: "DELETE FROM room_invites WHERE account = ? AND id NOT IN (SELECT value ->> '$.id' FROM json_each(?))",
          bind: [account, invites],
        });
      }
      return { revision, rooms, invites };
    }),
  );
}

function cursorPage(database: Database, account: string, room: string, cursor: string) {
  const json = database.selectValue(
    "SELECT page FROM timeline_cursor_pages WHERE account = ? AND room_id = ? AND cursor = ? AND fetched >= ?",
    [account, room, cursor, Date.now() - cursorLifetime],
  );
  return typeof json === "string" ? (JSON.parse(json) as HistoryPage) : undefined;
}

export function readOlderHistory(account: string, room: string, cursor: string) {
  return withDatabase((database) => {
    const page = cursorPage(database, account, room, cursor);
    if (!page) return;
    return extendHistory(database, account, room, page, new Set([cursor]));
  });
}

export function saveOlderHistory(account: string, room: string, cursor: string, page: HistoryPage) {
  const json = JSON.stringify(page);
  if (new TextEncoder().encode(json).byteLength > cursorPageBytes) return Promise.resolve();
  return withDatabase((database) =>
    database.transaction(() => {
      requireSession(database, account);
      const now = Date.now();
      database.exec({
        sql: "REPLACE INTO timeline_cursor_pages VALUES (?, ?, ?, ?, ?)",
        bind: [account, room, cursor, json, now],
      });
      database.exec({
        sql: `DELETE FROM timeline_cursor_pages WHERE account = ? AND
          (fetched < ? OR rowid IN (SELECT rowid FROM timeline_cursor_pages
            WHERE account = ? ORDER BY fetched DESC, rowid DESC LIMIT -1 OFFSET ?))`,
        bind: [account, now - cursorLifetime, account, cachedCursorPages],
      });
    }),
  );
}

function latestHistory(database: Database, account: string, room: string): HistoryPage | undefined {
  const page = database.selectObject(
    "SELECT older FROM timeline_pages WHERE account = ? AND room_id = ?",
    [account, room],
  );
  if (!page) return;
  const events = database
    .selectObjects(
      `
      SELECT event_id, type, sender, timestamp AS origin_server_ts, content, metadata
      FROM timeline_events WHERE account = ? AND room_id = ? ORDER BY position
    `,
      [account, room],
    )
    .map(
      ({ metadata, content, ...event }) =>
        ({
          ...(JSON.parse(metadata as string) as object),
          ...event,
          content: JSON.parse(content as string) as TimelineEvent["content"],
        }) as TimelineEvent,
    );
  return { older: page["older"] as string | null, events };
}

function extendHistory(
  database: Database,
  account: string,
  room: string,
  page: HistoryPage,
  seen = new Set<string>(),
): HistoryPage {
  let { older } = page;
  const chunks = [page.events];
  const ids = new Set(page.events.map((event) => event.event_id));
  while (
    older &&
    !seen.has(older) &&
    ids.size < restoreEventLimit &&
    chunks.length < restorePageLimit
  ) {
    const previous = cursorPage(database, account, room, older);
    if (!previous || ids.size + previous.events.length > restoreEventLimit) break;
    seen.add(older);
    chunks.push(
      previous.events.filter((event) => {
        if (ids.has(event.event_id)) return false;
        ids.add(event.event_id);
        return true;
      }),
    );
    older = previous.older;
  }
  return { older: older && seen.has(older) ? null : older, events: chunks.reverse().flat() };
}

export function readHistory(account: string, room: string): Promise<HistoryPage | undefined> {
  return withDatabase((database) => {
    const page = latestHistory(database, account, room);
    return page ? extendHistory(database, account, room, page) : undefined;
  });
}

function cachedMessagePages(database: Database, account: string, room: string) {
  const pages = database
    .selectObjects(
      `SELECT page FROM timeline_cursor_pages WHERE account = ? AND room_id = ? AND fetched >= ?
     ORDER BY fetched, rowid`,
      [account, room, Date.now() - cursorLifetime],
    )
    .map((row) => JSON.parse(row["page"] as string) as HistoryPage);
  const latest = latestHistory(database, account, room);
  if (latest) pages.push(latest);
  return pages;
}

function editedCachedEvents(pages: HistoryPage[]) {
  const byId = new Map<string, TimelineEvent>();
  for (const page of pages) for (const event of page.events) byId.set(event.event_id, event);
  return applyMessageEdits([...byId.values()]);
}

export function searchCachedMessages(account: string, query: string) {
  const needle = messageSearchTerm(query).slice(0, 120);
  if (needle.length < 2) return Promise.resolve([]);
  return withDatabase((database) => {
    requireSession(database, account);
    const matches: CachedMessageMatch[] = [];
    const rooms = database.selectObjects(
      `SELECT DISTINCT pages.room_id FROM (
         SELECT room_id FROM timeline_pages WHERE account = ?
         UNION ALL SELECT room_id FROM timeline_cursor_pages WHERE account = ? AND fetched >= ?
       ) pages JOIN rooms r ON r.account = ? AND r.id = pages.room_id`,
      [account, account, Date.now() - cursorLifetime, account],
    );
    for (const row of rooms) {
      const roomId = row["room_id"] as string;
      for (const event of editedCachedEvents(cachedMessagePages(database, account, roomId))) {
        const match = messageSnippet(roomId, event, needle);
        if (match) matches.push(match);
      }
    }
    return matches.sort((a, b) => b.timestamp - a.timestamp).slice(0, 20);
  });
}

export function readCachedMessageContext(account: string, room: string, target: string) {
  return withDatabase((database) => {
    requireSession(database, account);
    if (!database.selectValue("SELECT 1 FROM rooms WHERE account = ? AND id = ?", [account, room]))
      return;
    const pages = cachedMessagePages(database, account, room);
    const page = pages.findLast((page) => page.events.some((event) => event.event_id === target));
    if (!page) return;
    const edited = new Map(editedCachedEvents(pages).map((event) => [event.event_id, event]));
    const events = page.events.flatMap((event) => edited.get(event.event_id) ?? []);
    return events.some((event) => event.event_id === target)
      ? { events, older: page.older, newer: null }
      : undefined;
  });
}

export function saveHistory(account: string, room: string, page: HistoryPage) {
  return withDatabase((database) =>
    database.transaction(() => {
      requireSession(database, account);
      const previous = latestHistory(database, account, room);
      const overlap =
        previous?.events.findIndex((event) => event.event_id === page.events[0]?.event_id) ?? -1;
      // Preserve the cached prefix and its cursor only when the new page joins it.
      if (previous && overlap >= 0 && overlap + page.events.length <= restoreEventLimit) {
        const ids = new Set(page.events.map((event) => event.event_id));
        page = {
          older: previous.older,
          events: [
            ...previous.events.slice(0, overlap).filter((event) => !ids.has(event.event_id)),
            ...page.events,
          ],
        };
      }
      database.exec({
        sql: `INSERT INTO timeline_pages VALUES (?, ?, ?)
          ON CONFLICT(account, room_id) DO UPDATE SET older = excluded.older
          WHERE timeline_pages.older IS NOT excluded.older`,
        bind: [account, room, page.older],
      });
      const events = JSON.stringify(page.events);
      database.exec({
        sql: `INSERT INTO timeline_events ${eventRows}
          ON CONFLICT(account, room_id, event_id) DO UPDATE SET
            position = excluded.position, type = excluded.type, sender = excluded.sender,
            timestamp = excluded.timestamp, content = excluded.content, metadata = excluded.metadata
          WHERE (timeline_events.position, timeline_events.type, timeline_events.sender,
                 timeline_events.timestamp, timeline_events.content, timeline_events.metadata)
            IS NOT (excluded.position, excluded.type, excluded.sender,
                    excluded.timestamp, excluded.content, excluded.metadata)`,
        bind: [account, room, 0, events],
      });
      database.exec({
        sql: `DELETE FROM timeline_events WHERE account = ? AND room_id = ?
          AND event_id NOT IN (SELECT value ->> '$.event_id' FROM json_each(?))`,
        bind: [account, room, events],
      });
    }),
  );
}

export function appendHistory(account: string, room: string, events: TimelineEvent[]) {
  return withDatabase((database) =>
    database.transaction(() => {
      if (
        !database.selectValue("SELECT 1 FROM timeline_pages WHERE account = ? AND room_id = ?", [
          account,
          room,
        ])
      )
        return;
      const ids = JSON.stringify(events.map((event) => event.event_id));
      const size = database.selectValue(
        `
      SELECT COUNT(*) FROM (
        SELECT event_id FROM timeline_events WHERE account = ? AND room_id = ?
        UNION SELECT value FROM json_each(?)
      )
    `,
        [account, room, ids],
      );
      if (typeof size !== "number" || size > restoreEventLimit) return;
      const start = database.selectValue(
        "SELECT COALESCE(MAX(position) + 1, 0) FROM timeline_events WHERE account = ? AND room_id = ?",
        [account, room],
      );
      database.exec({
        sql: `INSERT INTO timeline_events ${eventRows}
        ON CONFLICT(account, room_id, event_id) DO UPDATE SET
          type = excluded.type, sender = excluded.sender, timestamp = excluded.timestamp,
          content = excluded.content, metadata = excluded.metadata`,
        bind: [account, room, start ?? 0, JSON.stringify(events)],
      });
    }),
  );
}

export function deleteAccountState(account: string) {
  return withDatabase((database) =>
    database.transaction(() => {
      for (const table of [
        "state",
        "actions",
        "room_lists",
        "rooms",
        "room_invites",
        "timeline_pages",
        "timeline_events",
        "timeline_cursor_pages",
      ]) {
        database.exec({ sql: `DELETE FROM ${table} WHERE account = ?`, bind: [account] });
      }
    }),
  );
}
