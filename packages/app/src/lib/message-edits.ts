import type { TimelineEvent } from "@/lib/types";

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function replacementTarget(event: TimelineEvent) {
  const relation = event.content["m.relates_to"];
  if (
    event.type === "m.room.message" &&
    object(relation) &&
    relation["rel_type"] === "m.replace" &&
    typeof relation["event_id"] === "string"
  )
    return relation["event_id"];
  return undefined;
}

interface Revision {
  id: string;
  timestamp: number;
  content: TimelineEvent["content"];
}

export function applyMessageEdits(events: TimelineEvent[], start = 0) {
  const originals = new Map(events.map((event) => [event.event_id, event]));
  const redacted = new Set(
    events
      .filter((event) => event.type === "m.room.redaction")
      .map((event) => event.content["redacts"] ?? event["redacts"]),
  );
  const latest = new Map<string, Revision>();

  function consider(original: TimelineEvent, edit: unknown) {
    if (
      !object(edit) ||
      edit["type"] !== original.type ||
      edit["sender"] !== original.sender ||
      "state_key" in edit ||
      original.state_key !== undefined
    )
      return;
    const id = edit["event_id"];
    const timestamp = edit["origin_server_ts"];
    const content = edit["content"];
    if (
      typeof id !== "string" ||
      typeof timestamp !== "number" ||
      !object(content) ||
      redacted.has(id) ||
      originals.get(id)?.unsigned?.["redacted_because"]
    )
      return;
    const relation = content["m.relates_to"];
    const replacement = content["m.new_content"];
    if (
      !object(relation) ||
      relation["rel_type"] !== "m.replace" ||
      relation["event_id"] !== original.event_id ||
      !object(replacement) ||
      typeof replacement["msgtype"] !== "string" ||
      typeof replacement["body"] !== "string"
    )
      return;
    const prior = latest.get(original.event_id);
    if (!prior || timestamp > prior.timestamp || (timestamp === prior.timestamp && id > prior.id))
      latest.set(original.event_id, { id, timestamp, content: replacement });
  }

  for (const event of events) {
    const target = replacementTarget(event);
    if (target) {
      const original = originals.get(target);
      if (original) consider(original, event);
    } else if (event.type === "m.room.message") {
      const bundle = event.unsigned?.["m.relations"];
      if (object(bundle)) consider(event, bundle["m.replace"]);
    }
  }

  return events.slice(start).flatMap((event) => {
    if (replacementTarget(event)) return [];
    if (event.type !== "m.room.message") return [event];
    if (event.unsigned?.["redacted_because"] || redacted.has(event.event_id)) return [];
    const edit = latest.get(event.event_id);
    if (!edit) return [event];
    const content = { ...edit.content };
    delete content["m.relates_to"];
    if (event.content["m.relates_to"]) content["m.relates_to"] = event.content["m.relates_to"];
    return [{ ...event, content, editedAt: edit.timestamp }];
  });
}
