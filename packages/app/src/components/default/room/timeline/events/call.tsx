import { Phone, PhoneOff } from "lucide-react";
import type { ComponentType } from "react";
import type { EventRendererProps } from "@/components/default/room/timeline";
import {
  MessageHeader,
  type MessageHeaderProps,
} from "@/components/default/room/timeline/events/message/message-header";
import { DefaultEventType, type TimelineEvent } from "@/lib/types";

function isCallApplication(application: unknown) {
  return (
    application === "m.call" ||
    (typeof application === "object" &&
      application !== null &&
      "type" in application &&
      application.type === "m.call")
  );
}

function callActivity({ type, content, unsigned }: TimelineEvent) {
  if (unsigned?.["redacted_because"]) return;
  switch (type) {
    case DefaultEventType.CallInvite:
      return { label: "Started a call", Icon: Phone };
    case DefaultEventType.CallAnswer:
      return { label: "Answered the call", Icon: Phone };
    case DefaultEventType.CallReject:
      return { label: "Declined the call", Icon: PhoneOff };
    case DefaultEventType.CallHangup:
      return { label: "Hung up", Icon: PhoneOff };
    case DefaultEventType.CallMemberState:
      {
        const previous = unsigned?.["prev_content"];
        const wasJoined =
          previous &&
          typeof previous === "object" &&
          "application" in previous &&
          isCallApplication(previous.application);
        if (isCallApplication(content["application"]))
          return wasJoined ? undefined : { label: "Joined the call", Icon: Phone };
        if (wasJoined && Object.keys(content).length === 0)
          return { label: "Left the call", Icon: PhoneOff };
      }
      return;
  }
  const slot = content["slot_id"];
  if (typeof slot === "string" && !slot.startsWith("m.call#")) return;
  if (type === DefaultEventType.RtcMember || type === DefaultEventType.UnstableRtcMember) {
    const member = content["member"];
    if (
      typeof slot !== "string" ||
      !member ||
      typeof member !== "object" ||
      !("membership" in member)
    )
      return;
    if (member.membership === "join") return { label: "Joined the call", Icon: Phone };
    if (member.membership === "leave") return { label: "Left the call", Icon: PhoneOff };
    return;
  }
  if (content["application"] && !isCallApplication(content["application"])) return;
  if (
    typeof slot === "string" ||
    content["notification_type"] ||
    isCallApplication(content["application"])
  )
    return { label: "Sent a call invitation", Icon: Phone };
  return undefined;
}

export function isCallActivity(event: TimelineEvent) {
  return callActivity(event) !== undefined;
}

export function CallEvent({
  sender,
  event,
  components: { MessageHeader: Header = MessageHeader } = {},
}: EventRendererProps & {
  components?: { MessageHeader?: ComponentType<MessageHeaderProps> };
}) {
  const activity = callActivity(event);
  if (!activity) return null;
  const { label, Icon } = activity;
  return (
    <>
      <Header sender={sender} timestamp={event.origin_server_ts} />
      <p className="mt-1 flex items-center gap-2 ps-9 text-sm text-muted-foreground">
        <Icon aria-hidden size={14} />
        {label}
      </p>
    </>
  );
}
