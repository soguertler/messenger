import type { TimelineEvent } from "@/lib/types";
export function mergeEvents(earlier: TimelineEvent[], later: TimelineEvent[]) {
  const events = new Map<string, TimelineEvent>();
  for (const event of [...earlier, ...later]) events.set(event.event_id, event);
  return Array.from(events.values());
}
