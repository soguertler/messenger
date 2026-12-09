import { parseSource } from "./playback.ts";

export const queueEvent = "io.github.soguertler.poryzwatch.queue";
export const presenceEvent = "io.github.soguertler.poryzwatch.presence";
export const heartbeatInterval = 30_000;
export const presenceLifetime = 90_000;

export interface Viewer {
  userId: string;
  name: string;
}

export interface QueueItem {
  id: string;
  url: string;
  addedBy: Viewer;
}

export type QueueUpdate =
  | { action: "add"; url: string; placement?: "top" }
  | { action: "remove"; itemId: string }
  | { action: "move"; itemId: string; before: string | null };

export type Activity =
  | { kind: "queue"; id: string; time: number; viewer: Viewer; update: QueueUpdate }
  | { kind: "presence"; session: string; time: number; viewer: Viewer; open: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function readActivity(
  event: unknown,
  roomId: string,
  widgetId: string,
): Activity | undefined {
  if (
    !isRecord(event) ||
    "state_key" in event ||
    (event["room_id"] !== undefined && event["room_id"] !== roomId) ||
    typeof event["event_id"] !== "string" ||
    typeof event["sender"] !== "string" ||
    !event["sender"].startsWith("@") ||
    typeof event["origin_server_ts"] !== "number" ||
    !Number.isSafeInteger(event["origin_server_ts"])
  )
    return;
  const content = event["content"];
  if (!isRecord(content) || content["version"] !== 1 || content["widgetId"] !== widgetId) return;

  const name = typeof content["name"] === "string" ? content["name"].trim().slice(0, 100) : "";
  const viewer = { userId: event["sender"], name: name || event["sender"] };
  const time = event["origin_server_ts"];

  if (event["type"] === presenceEvent) {
    const { session, open } = content;
    if (typeof session !== "string" || session.length > 64 || typeof open !== "boolean") return;
    return { kind: "presence", session, viewer, time, open };
  }

  if (event["type"] !== queueEvent) return;
  const { action, itemId, before, placement } = content;
  const base = { kind: "queue" as const, id: event["event_id"], time, viewer };
  if (action === "add" && typeof content["url"] === "string") {
    const url = parseSource(content["url"]);
    if (url) return { ...base, update: { action, url, ...(placement === "top" && { placement }) } };
  }
  if (typeof itemId !== "string") return;
  if (action === "remove") return { ...base, update: { action, itemId } };
  if (action === "move" && (before === null || typeof before === "string")) {
    return { ...base, update: { action, itemId, before } };
  }
  return undefined;
}

export function buildQueue(events: Iterable<Extract<Activity, { kind: "queue" }>>) {
  const order = [...events].sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : 1));
  const queue: QueueItem[] = [];
  for (const { id, viewer, update } of order) {
    if (update.action === "add") {
      const item = { id, url: update.url, addedBy: viewer };
      if (update.placement === "top") queue.unshift(item);
      else queue.push(item);
      continue;
    }
    const index = queue.findIndex((entry) => entry.id === update.itemId);
    if (index < 0 || (update.action === "move" && update.before === update.itemId)) continue;
    const [item] = queue.splice(index, 1);
    if (item && update.action === "move") {
      const before = queue.findIndex((entry) => entry.id === update.before);
      queue.splice(before < 0 ? queue.length : before, 0, item);
    }
  }
  return queue;
}
