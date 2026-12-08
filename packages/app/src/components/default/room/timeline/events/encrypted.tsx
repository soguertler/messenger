import { LockKeyhole } from "lucide-react";
import type { ComponentType } from "react";
import {
  MessageHeader,
  type MessageHeaderProps,
} from "@/components/default/room/timeline/events/message/message-header";
import type { EventRendererProps } from "@/components/default/room/timeline";

export interface EncryptedEventProps extends EventRendererProps {
  components?: { MessageHeader?: ComponentType<MessageHeaderProps> };
}

export function EncryptedEvent({
  sender,
  event,
  components: { MessageHeader: MessageHeaderView = MessageHeader } = {},
}: EncryptedEventProps) {
  return (
    <>
      <MessageHeaderView sender={sender} timestamp={event.origin_server_ts} />
      <p className="mt-1 flex items-baseline gap-2 ps-9 text-sm text-muted-foreground">
        <LockKeyhole aria-hidden size={14} className="shrink-0 self-center" />
        This device can’t decrypt this message yet.
      </p>
    </>
  );
}
