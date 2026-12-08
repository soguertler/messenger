import { Sender } from "@/components/default/room/timeline/sender";
import type { EventRendererProps } from "@/components/default/room/timeline";
import { membershipSummary } from "@/components/default/room/timeline/events/membership-summary";

export function MemberEvent({
  event,
  consecutive = [],
  avatarComponents = {},
}: EventRendererProps) {
  const { Sender: SenderView = Sender } = avatarComponents;
  const { people, text } = membershipSummary([event, ...consecutive.map((item) => item.event)]);
  return (
    <div className="flex items-center gap-2 text-xs leading-relaxed text-muted-foreground">
      <span className="flex shrink-0 -space-x-1">
        {Array.from(people)
          .slice(0, 5)
          .map(([id, name]) => (
            <SenderView
              components={avatarComponents}
              key={id}
              userId={id}
              fallbackName={name}
              avatarOnly
            />
          ))}
      </span>
      <span>{text}</span>
    </div>
  );
}
