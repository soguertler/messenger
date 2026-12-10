import { memo, useState } from "react";
import { failure } from "@/lib/matrix";
import { useMessengerComponents } from "@/globals";
import {
  Reactions,
  type ReactionsProps,
} from "@/components/default/room/timeline/events/message/reactions";
import {
  MessageActions,
  type MessageActionsProps,
} from "@/components/default/room/timeline/events/message/message-actions";
import {
  MessageHeader,
  type MessageHeaderProps,
} from "@/components/default/room/timeline/events/message/message-header";
import type { ComponentType } from "react";
import type { EventItemProps, EventRendererProps } from "@/components/default/room/timeline";
import {
  TextMessage,
  type TextMessageProps,
} from "@/components/default/room/timeline/events/message/text";
import {
  AttachmentMessage,
  type AttachmentMessageProps,
} from "@/components/default/room/timeline/events/message/attachment";

export interface MessageEventProps extends EventRendererProps {
  components?: {
    Reactions?: ComponentType<ReactionsProps>;
    MessageActions?: ComponentType<MessageActionsProps>;
    MessageHeader?: ComponentType<MessageHeaderProps>;
    TextMessage?: ComponentType<TextMessageProps>;
    AttachmentMessage?: ComponentType<AttachmentMessageProps>;
  };
}

const attachments = new Set(["m.image", "m.file", "m.audio", "m.video"]);
const defaultComponents = {};

export function MessageEvent({
  consecutive = [],
  components = defaultComponents,
  ...first
}: MessageEventProps) {
  const { MessageHeader: MessageHeaderView = MessageHeader } = components;
  return (
    <div className="grid gap-1">
      <MessageHeaderView sender={first.sender} timestamp={first.event.origin_server_ts} />
      {[first, ...consecutive].map((item) => (
        <MessageRow
          key={item.eventKey ?? item.event.event_id}
          event={item.event}
          reactions={item.reactions}
          toggleReaction={item.toggleReaction}
          outgoing={item.outgoing}
          readIndicator={item.readIndicator}
          searchTarget={item.searchTarget ?? false}
          components={components}
        />
      ))}
    </div>
  );
}

const MessageRow = memo(function MessageRow({
  event,
  reactions = [],
  toggleReaction,
  outgoing,
  readIndicator,
  searchTarget,
  components: {
    MessageActions: Actions = MessageActions,
    Reactions: ReactionsView = Reactions,
    TextMessage: Text = TextMessage,
    AttachmentMessage: Attachment = AttachmentMessage,
  } = {},
}: Pick<
  EventItemProps,
  "event" | "reactions" | "toggleReaction" | "outgoing" | "readIndicator" | "searchTarget"
> &
  Pick<MessageEventProps, "components">) {
  const { Button } = useMessengerComponents();
  const [reactionError, setReactionError] = useState("");
  const [showActions, setShowActions] = useState(
    () =>
      Actions !== MessageActions ||
      (typeof window !== "undefined" && !window.matchMedia("(hover: hover)").matches),
  );
  const onReact =
    toggleReaction &&
    ((key: string) => {
      setReactionError("");
      void toggleReaction(event.event_id, key).catch((error) => setReactionError(failure(error)));
    });
  const { msgtype } = event.content;
  const media = typeof msgtype === "string" && attachments.has(msgtype);
  return (
    <div
      tabIndex={showActions || outgoing ? undefined : 0}
      onFocus={() => setShowActions(true)}
      onPointerEnter={() => setShowActions(true)}
      data-message-id={event.event_id}
      data-search-target={searchTarget ? "" : undefined}
      className="message-row relative min-w-0 rounded-md ps-9"
    >
      {!outgoing && (showActions || Actions !== MessageActions) && (
        <Actions onReact={onReact} event={event} />
      )}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {media ? <Attachment event={event} /> : <Text content={event.content} />}
        </div>
        {readIndicator && <div className="h-0 shrink-0">{readIndicator}</div>}
      </div>
      {outgoing?.state === "failed" && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-destructive">
          <span role="alert" title={outgoing.error}>
            Message failed to send
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={outgoing.retry}>
            Retry
          </Button>
        </div>
      )}
      {typeof event["editedAt"] === "number" && (
        <small
          className="text-muted-foreground"
          title={new Date(event["editedAt"]).toLocaleString()}
        >
          (edited)
        </small>
      )}
      <ReactionsView reactions={reactions} onReact={onReact} />
      {reactionError && <p role="alert">{reactionError}</p>}
    </div>
  );
});
