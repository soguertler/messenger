import { ReadIndicator } from "@/components/default/room/timeline/read-indicator";
import type { EventGroup } from "@/components/default/room/timeline/group-events";
import { Sender } from "@/components/default/room/timeline/sender";
import type { EventItemProps, TimelineProps } from "@/components/default/room/timeline";
import type { TimelineEvent } from "@/lib/types";
interface EventRowProps extends Pick<
  TimelineProps,
  "components" | "reactions" | "toggleReaction" | "outgoing" | "eventKeys"
> {
  group: EventGroup;
  targetEvent?: string | undefined;
  readers?: ReadonlyMap<string, readonly string[]> | undefined;
}
export function EventRow({
  group: { first, consecutive, Renderer },
  components = {},
  reactions,
  toggleReaction,
  outgoing,
  eventKeys,
  readers,
  targetEvent,
}: EventRowProps) {
  const { Sender: SenderView = Sender, ReadIndicator: Indicator = ReadIndicator } = components;
  function itemProps(event: TimelineEvent): EventItemProps {
    const users = readers?.get(event.event_id);
    return {
      readIndicator: users?.length ? (
        <Indicator readers={users} components={components} />
      ) : undefined,
      event,
      searchTarget: event.event_id === targetEvent,
      eventKey: eventKeys?.get(event.event_id),
      avatarComponents: components,
      reactions: reactions?.get(event.event_id),
      outgoing: outgoing?.get(event.event_id),
      toggleReaction: outgoing?.has(event.event_id) ? undefined : toggleReaction,
      sender: <SenderView components={components} userId={event.sender} />,
    };
  }
  const item = itemProps(first);
  const content = (
    <Renderer {...item} {...(consecutive && { consecutive: consecutive.map(itemProps) })} />
  );
  return (
    <li
      data-event-id={first.event_id}
      data-search-target={first.type !== "m.room.message" && item.searchTarget ? "" : undefined}
      data-group-end={consecutive?.at(-1)?.event_id ?? first.event_id}
    >
      {first.type !== "m.room.message" && item.readIndicator ? (
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">{content}</div>
          <div className="h-0 shrink-0">{item.readIndicator}</div>
        </div>
      ) : (
        content
      )}
    </li>
  );
}
