import type { ComponentType } from "react";
import type { EventRendererProps } from "@/components/default/room/timeline";
import type { TimelineEvent } from "@/lib/types";

export type EventRenderer = ComponentType<EventRendererProps>;

export enum GroupBy {
  EventType = "type",
  Sender = "sender",
}

export interface GroupedRenderer {
  render: EventRenderer;
  groupBy: readonly GroupBy[];
  shouldRender?: (event: TimelineEvent) => boolean;
  canGroup?: (previous: TimelineEvent, next: TimelineEvent) => boolean;
}

export type EventRenderers = Readonly<Record<string, EventRenderer | GroupedRenderer>>;

export interface EventGroup {
  first: TimelineEvent;
  Renderer: EventRenderer;
  consecutive: TimelineEvent[] | undefined;
}

function matchesGroup(
  renderer: GroupedRenderer,
  first: TimelineEvent,
  previous: TimelineEvent,
  next: TimelineEvent,
  day: string,
) {
  return (
    new Date(next.origin_server_ts).toDateString() === day &&
    renderer.groupBy.every((field) => first[field] === next[field]) &&
    (renderer.canGroup?.(previous, next) ?? true)
  );
}

export function* groupEvents(
  events: readonly TimelineEvent[],
  renderers: EventRenderers,
  fallback?: EventRenderer,
): Generator<EventGroup> {
  function rendererFor(event: TimelineEvent) {
    const renderer = Object.hasOwn(renderers, event.type) ? renderers[event.type] : fallback;
    if (renderer && "groupBy" in renderer && renderer.shouldRender?.(event) === false)
      return undefined;
    return renderer;
  }

  let index = 0;
  while (index < events.length) {
    const first = events[index++]!;
    const renderer = rendererFor(first);
    if (!renderer) continue;
    if (!("groupBy" in renderer)) {
      yield { first, Renderer: renderer, consecutive: undefined };
      continue;
    }
    if (renderer.groupBy.length === 0) {
      yield { first, Renderer: renderer.render, consecutive: undefined };
      continue;
    }

    const start = index;
    const day = new Date(first.origin_server_ts).toDateString();
    let previous = first;
    while (index < events.length) {
      const next = events[index]!;
      if (rendererFor(next) !== renderer || !matchesGroup(renderer, first, previous, next, day))
        break;
      previous = next;
      index++;
    }
    yield { first, Renderer: renderer.render, consecutive: events.slice(start, index) };
  }
}
