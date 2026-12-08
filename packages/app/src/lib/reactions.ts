import type { TimelineEvent } from "@/lib/types";

export interface Reaction {
  key: string;
  count: number;
  ownEventIds: string[];
}

export function indexReactions(events: TimelineEvent[], userId: string) {
  const redacted = new Set(
    events
      .filter((event) => event.type === "m.room.redaction")
      .map((event) => event.content["redacts"] ?? event["redacts"]),
  );
  const targets = new Map<string, Map<string, Map<string, string[]>>>();
  for (const event of events) {
    if (
      event.type !== "m.reaction" ||
      redacted.has(event.event_id) ||
      event.unsigned?.["redacted_because"]
    )
      continue;
    const relation = event.content["m.relates_to"];
    if (
      !relation ||
      typeof relation !== "object" ||
      !("rel_type" in relation) ||
      relation.rel_type !== "m.annotation" ||
      !("event_id" in relation) ||
      typeof relation.event_id !== "string" ||
      !("key" in relation) ||
      typeof relation.key !== "string"
    )
      continue;
    const keys = targets.get(relation.event_id) ?? new Map<string, Map<string, string[]>>();
    targets.set(relation.event_id, keys);
    const senders = keys.get(relation.key) ?? new Map<string, string[]>();
    keys.set(relation.key, senders);
    const ids = senders.get(event.sender) ?? [];
    ids.push(event.event_id);
    senders.set(event.sender, ids);
  }
  const result = new Map<string, Reaction[]>();
  for (const [target, keys] of targets)
    result.set(
      target,
      Array.from(keys, ([key, senders]) => ({
        key,
        count: senders.size,
        ownEventIds: senders.get(userId) ?? [],
      })),
    );
  return result;
}
