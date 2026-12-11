import {
  useRef,
  useEffect,
  useLayoutEffect,
  Fragment,
  type ComponentType,
  type ReactNode,
} from "react";
import { useMessengerComponents } from "@/globals";
import { useMarkTimelineRead } from "@/hooks/use-mark-timeline-read";
import type { ReadIndicatorProps } from "@/components/default/room/timeline/read-indicator";
import { useTimelineScroll } from "@/hooks/use-timeline-scroll";
import type { OutgoingStatus } from "@/hooks/use-outgoing-messages";
import {
  DateSeparator,
  type DateSeparatorProps,
} from "@/components/default/room/timeline/date-separator";
import { CallEvent, isCallActivity } from "@/components/default/room/timeline/events/call";
import { DebugEvent } from "@/components/default/room/timeline/events/debug";
import { EventRow } from "@/components/default/room/timeline/event-row";
import {
  groupEvents,
  GroupBy,
  type EventGroup,
  type EventRenderer,
  type EventRenderers,
} from "@/components/default/room/timeline/group-events";
import { MessageEvent } from "@/components/default/room/timeline/events/message";
import { MemberEvent } from "@/components/default/room/timeline/events/member";
import { EncryptedEvent } from "@/components/default/room/timeline/events/encrypted";
import { StickerEvent } from "@/components/default/room/timeline/events/sticker";
import { DefaultEventType, type TimelineEvent } from "@/lib/types";
import type { Reaction } from "@/lib/reactions";
import type { UserAvatarProps } from "@/components/shared/user-avatar";
import type { SenderProps } from "@/components/default/room/timeline/sender";

export {
  GroupBy,
  type GroupedRenderer,
  type EventRenderers,
  type EventRenderer,
} from "@/components/default/room/timeline/group-events";

export interface EventItemProps {
  event: TimelineEvent;
  sender: ReactNode;
  reactions?: readonly Reaction[] | undefined;
  toggleReaction?: ((eventId: string, key: string) => Promise<void>) | undefined;
  outgoing?: OutgoingStatus | undefined;
  readIndicator?: ReactNode;
  searchTarget?: boolean;
  eventKey?: string | undefined;
  avatarComponents?: SenderProps["components"] & { Sender?: ComponentType<SenderProps> };
}

export interface EventRendererProps extends EventItemProps {
  consecutive?: readonly EventItemProps[];
}

export interface TimelineProps {
  events: readonly TimelineEvent[];
  rawEvents?: readonly TimelineEvent[];
  debugEvents?: boolean;
  reactions?: ReadonlyMap<string, readonly Reaction[]> | undefined;
  toggleReaction?: EventItemProps["toggleReaction"];
  outgoing?: ReadonlyMap<string, OutgoingStatus> | undefined;
  eventKeys?: ReadonlyMap<string, string> | undefined;
  readReceipts?: Readonly<Record<string, string>>;
  readEventId?: string | undefined;
  targetEvent?: string | undefined;
  targetRevision?: number | undefined;
  markRead?: (event: string) => Promise<void>;
  keepPositionAtBottom?: boolean;
  hasNewer?: boolean;
  loadingNewer?: boolean;
  newerError?: string | undefined;
  loadNewer?: () => void;
  hasOlder?: boolean;
  loadingOlder?: boolean;
  olderError?: string | undefined;
  loadOlder?: () => void;
  components?: {
    ReadIndicator?: ComponentType<ReadIndicatorProps>;
    DateSeparator?: ComponentType<DateSeparatorProps> | null;
    Sender?: ComponentType<SenderProps>;
    UserAvatar?: ComponentType<UserAvatarProps>;
    renderers?: EventRenderers;
    Fallback?: EventRenderer;
  };
}

const callRenderer = { render: CallEvent, groupBy: [], shouldRender: isCallActivity };

const defaultRenderers = {
  [DefaultEventType.CallInvite]: callRenderer,
  [DefaultEventType.CallAnswer]: callRenderer,
  [DefaultEventType.CallReject]: callRenderer,
  [DefaultEventType.CallHangup]: callRenderer,
  [DefaultEventType.CallMemberState]: callRenderer,
  [DefaultEventType.RtcInvite]: callRenderer,
  [DefaultEventType.RtcNotification]: callRenderer,
  [DefaultEventType.UnstableRtcNotification]: callRenderer,
  [DefaultEventType.RtcMember]: callRenderer,
  [DefaultEventType.UnstableRtcMember]: callRenderer,
  [DefaultEventType.RoomMessage]: {
    render: MessageEvent,
    groupBy: [GroupBy.EventType, GroupBy.Sender],
  },
  [DefaultEventType.RoomEncrypted]: EncryptedEvent,
  [DefaultEventType.Sticker]: StickerEvent,
  [DefaultEventType.RoomMember]: { render: MemberEvent, groupBy: [GroupBy.EventType] },
} satisfies Record<DefaultEventType, EventRenderers[string]>;

function useGroupKeys(groups: EventGroup[], eventKeys: TimelineProps["eventKeys"]) {
  // A prepended page can extend the first group. Keep its mounted messages and action state.
  const previousKeys = useRef(new Set<string>());
  const keyFor = (event: TimelineEvent) => eventKeys?.get(event.event_id) ?? event.event_id;
  const keys = groups.map(({ first, consecutive }) => {
    const firstKey = keyFor(first);
    if (previousKeys.current.has(firstKey)) return firstKey;
    const previous = consecutive?.find((event) => previousKeys.current.has(keyFor(event)));
    return previous ? keyFor(previous) : firstKey;
  });
  useLayoutEffect(() => {
    previousKeys.current = new Set(keys);
  });
  return keys;
}

const messageTypes = new Set<string>([
  DefaultEventType.RoomMessage,
  DefaultEventType.RoomEncrypted,
  DefaultEventType.Sticker,
]);

function groupReaders(
  groups: EventGroup[],
  events: readonly TimelineEvent[],
  receipts: Readonly<Record<string, string>>,
) {
  const readers = new Map<string, string[]>();
  const targets = new Map<string, string[]>();
  for (const [user, event] of Object.entries(receipts)) {
    const users = targets.get(event) ?? [];
    users.push(user);
    targets.set(event, users);
  }
  if (!targets.size) return readers;
  const messages = new Set(
    groups.flatMap(({ first, consecutive }) =>
      [first, ...(consecutive ?? [])]
        .filter(({ type }) => messageTypes.has(type))
        .map(({ event_id }) => event_id),
    ),
  );
  let message: string | undefined;
  for (const { event_id } of events) {
    if (messages.has(event_id)) message = event_id;
    const users = targets.get(event_id);
    if (!message || !users) continue;
    const group = readers.get(message) ?? [];
    group.push(...users);
    readers.set(message, group);
  }
  return readers;
}

export function Timeline(props: TimelineProps) {
  const {
    events,
    components = {},
    olderError,
    loadOlder,
    hasNewer,
    loadingNewer,
    newerError,
    loadNewer,
  } = props;
  const bottom = useRef<HTMLDivElement>(null);
  const { viewport, list, top, onScroll } = useTimelineScroll(props);
  useEffect(() => {
    const view = viewport.current;
    const sentinel = bottom.current;
    if (!view || !sentinel || !hasNewer || loadingNewer || newerError || !loadNewer) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (view.clientHeight && entries.some((entry) => entry.isIntersecting)) loadNewer();
      },
      { root: view, rootMargin: "0px 0px 80px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [viewport, hasNewer, loadingNewer, newerError, loadNewer]);
  const jumped = useRef<{ event: string; revision: number | undefined }>(undefined);
  useLayoutEffect(() => {
    const target = props.targetEvent;
    if (!target) {
      jumped.current = undefined;
      return;
    }
    const view = viewport.current;
    const revision = props.targetRevision;
    if (!view || (jumped.current?.event === target && jumped.current.revision === revision)) return;
    const id = CSS.escape(target);
    const message =
      view.querySelector<HTMLElement>(`[data-message-id="${id}"]`) ??
      view.querySelector<HTMLElement>(`[data-event-id="${id}"]`);
    if (!message) return;
    const center = () => {
      if (!view.clientHeight) return false;
      jumped.current = { event: target, revision };
      view.scrollTop +=
        message.getBoundingClientRect().top -
        view.getBoundingClientRect().top -
        (view.clientHeight - message.clientHeight) / 2;
      onScroll();
      return true;
    };
    if (center()) return;
    const resize = new ResizeObserver(() => {
      if (center()) resize.disconnect();
    });
    resize.observe(view);
    return () => resize.disconnect();
  }, [props.targetEvent, props.targetRevision, events, viewport, onScroll]);
  useMarkTimelineRead(viewport, props.readEventId, props.markRead);
  const { Button } = useMessengerComponents();
  const { DateSeparator: Separator = DateSeparator, Fallback } = components;
  const renderers: EventRenderers = { ...defaultRenderers, ...components.renderers };
  const visible =
    renderers["m.reaction"] || Fallback
      ? events
      : events.filter((event) => event.type !== "m.reaction");
  const groups = Array.from(
    props.debugEvents
      ? groupEvents(props.rawEvents ?? events, {}, Fallback ?? DebugEvent)
      : groupEvents(visible, renderers, Fallback),
  );
  const keys = useGroupKeys(groups, props.eventKeys);
  const readers =
    props.readReceipts && !props.debugEvents
      ? groupReaders(groups, props.rawEvents ?? events, props.readReceipts)
      : undefined;
  const today = new Date();
  return (
    <div
      className="timeline relative"
      data-live-timeline={props.readEventId ? "" : undefined}
      ref={viewport}
      onScroll={onScroll}
    >
      <div className="timeline-content">
        <div ref={top} aria-hidden="true" className="h-px" />
        {olderError && (
          <div role="status">
            {olderError}{" "}
            <Button variant="ghost" onClick={loadOlder}>
              Retry loading earlier messages
            </Button>
          </div>
        )}
        <ol ref={list}>
          {groups.map((group, index) => {
            const date = new Date(group.first.origin_server_ts);
            const previous = groups[index - 1];
            const startsDay =
              !previous ||
              date.toDateString() !== new Date(previous.first.origin_server_ts).toDateString();
            return (
              <Fragment key={keys[index]}>
                {Separator && startsDay && Number.isFinite(date.getTime()) && (
                  <li data-date-separator>
                    <Separator date={date} today={today} />
                  </li>
                )}
                <EventRow
                  group={group}
                  components={components}
                  reactions={props.reactions}
                  toggleReaction={props.toggleReaction}
                  outgoing={props.outgoing}
                  eventKeys={props.eventKeys}
                  readers={readers}
                  targetEvent={props.targetEvent}
                />
              </Fragment>
            );
          })}
        </ol>
        {hasNewer && (
          <div
            ref={bottom}
            className="flex items-center justify-center gap-2 p-2 text-sm text-muted-foreground"
          >
            {newerError && <span role="status">{newerError}</span>}
            <Button variant="ghost" disabled={loadingNewer} onClick={loadNewer}>
              {loadingNewer
                ? "Loading newer messages…"
                : newerError
                  ? "Retry"
                  : "Load newer messages"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
