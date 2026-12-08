import type { TimelineEvent } from "@/lib/types";

function describe(event: TimelineEvent) {
  const current = event.content;
  const prev = event.unsigned?.["prev_content"];
  const previous = prev && typeof prev === "object" ? (prev as Record<string, unknown>) : {};
  const id = event.state_key ?? event.sender;
  const name = current["displayname"] || previous["displayname"];
  const actions: string[] = [];
  switch (current["membership"]) {
    case "join":
      if (previous["membership"] !== "join") actions.push("joined");
      else {
        if (current["avatar_url"] !== previous["avatar_url"])
          actions.push("changed their profile picture");
        if (current["displayname"] !== previous["displayname"])
          actions.push("changed their display name");
      }
      break;
    case "leave":
      if (previous["membership"] === "ban") actions.push("was unbanned");
      else if (previous["membership"] === "invite")
        actions.push(
          id === event.sender ? "declined an invitation" : "had their invitation withdrawn",
        );
      else actions.push(id === event.sender ? "left" : "was removed");
      break;
    case "invite":
      actions.push("was invited");
      break;
    case "ban":
      actions.push("was banned");
      break;
    case "knock":
      actions.push("asked to join");
      break;
  }
  if (!actions.length) actions.push("updated their membership");
  return {
    id,
    name: typeof name === "string" ? name : id,
    actions,
  };
}

export function membershipSummary(events: readonly TimelineEvent[]) {
  const people = new Map<string, string>();
  const counts = new Map<string, Map<string, number>>();
  for (const event of events) {
    const { id, name, actions } = describe(event);
    people.set(id, name);
    for (const action of actions) {
      const group = counts.get(action) ?? new Map<string, number>();
      group.set(id, (group.get(id) ?? 0) + 1);
      counts.set(action, group);
    }
  }
  const phrases: string[] = [];
  for (const [action, group] of counts) {
    const byCount = new Map<number, string[]>();
    for (const [id, count] of group) {
      const names = byCount.get(count) ?? [];
      names.push(people.get(id) ?? id);
      byCount.set(count, names);
    }
    for (const [count, names] of byCount) {
      const who =
        names.length === 1
          ? names[0]
          : names[0] + " and " + (names.length === 2 ? "one other" : names.length - 1 + " others");
      const verb = names.length > 1 ? action.replace(/^was /, "were ") : action;
      phrases.push(who + " " + verb + (count > 1 ? " " + count + " times" : ""));
    }
  }
  return { people, text: phrases.join(", ") };
}
