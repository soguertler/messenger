import type { ComponentType } from "react";
import { Sender, type SenderProps } from "@/components/default/room/timeline/sender";

export interface ReadIndicatorProps {
  readers: readonly string[];
  components?: SenderProps["components"] & { Sender?: ComponentType<SenderProps> };
}

export function ReadIndicator({ readers, components = {} }: ReadIndicatorProps) {
  const { Sender: Avatar = Sender } = components;
  const extra = readers.length - 4;
  return (
    <div
      role="group"
      aria-label={`Read by ${readers.join(", ")}`}
      className="flex items-center justify-end gap-1 px-2 py-0.5"
    >
      {readers.slice(0, 4).map((user) => (
        <Avatar key={user} userId={user} avatarOnly components={components} />
      ))}
      {extra > 0 && (
        <span className="text-xs text-muted-foreground" title={readers.slice(4).join("\n")}>
          +{extra}
        </span>
      )}
    </div>
  );
}
