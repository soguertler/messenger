import type { TimelineEvent } from "@/lib/types";
import type { CachedMessageMatch } from "@/lib/state/protocol";

export function messageSearchTerm(value: string) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[‐‑‒–−]/g, "-")
    .toLowerCase();
}

export function messageSnippet(
  roomId: string,
  event: TimelineEvent,
  needle: string,
  ranked = false,
): CachedMessageMatch | undefined {
  const { body } = event.content;
  if (
    (event.type !== "m.room.message" && event.type !== "m.sticker") ||
    event.unsigned?.["redacted_because"] ||
    typeof body !== "string"
  )
    return;
  const text = body.replace(/\s+/g, " ").trim();
  if (!text) return;
  const index = messageSearchTerm(text).indexOf(needle);
  if (index < 0 && !ranked) return;
  const start = Math.max(0, index - 48);
  const matchEnd = index < 0 ? 0 : index + needle.length;
  const end = matchEnd + (index < 0 ? 136 : 88);
  return {
    roomId,
    eventId: event.event_id,
    timestamp: event.origin_server_ts,
    before: (start ? "…" : "") + text.slice(start, Math.max(0, index)),
    match: index < 0 ? "" : text.slice(index, matchEnd),
    after: text.slice(matchEnd, end) + (text.length > end ? "…" : ""),
  };
}
