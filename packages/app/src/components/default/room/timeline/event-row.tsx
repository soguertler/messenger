import type { EventGroup } from "@/components/default/room/timeline/group-events";
import { Sender } from "@/components/default/room/timeline/sender";
import type { EventItemProps, TimelineProps } from "@/components/default/room/timeline";
import type { TimelineEvent } from "@/lib/types";
interface EventRowProps extends Pick<
  TimelineProps,
  "components" | "reactions" | "toggleReaction" | "outgoing" | "eventKeys"
> {
  group: EventGroup;
}
export function EventRow({
  group: { first, consecutive, Renderer },
  components = {},
  reactions,
  toggleReaction,
  outgoing,
  eventKeys,
}: EventRowProps) {
  const { Sender: SenderView = Sender } = components;
  function itemProps(event: TimelineEvent): EventItemProps {
    return {
      event,
      eventKey: eventKeys?.get(event.event_id),
      avatarComponents: components,
      reactions: reactions?.get(event.event_id),
      outgoing: outgoing?.get(event.event_id),
      toggleReaction: outgoing?.has(event.event_id) ? undefined : toggleReaction,
      sender: <SenderView components={components} userId={event.sender} />,
    };
  }
  return (
    <li
      data-event-id={first.event_id}
      data-group-end={consecutive?.at(-1)?.event_id ?? first.event_id}
    >
      <Renderer
        {...itemProps(first)}
        {...(consecutive && { consecutive: consecutive.map(itemProps) })}
      />
    </li>
  );
}
