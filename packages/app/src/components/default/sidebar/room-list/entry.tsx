import {
  UnreadMarker,
  unreadDescription,
  type UnreadState,
} from "@/components/default/sidebar/unread-marker";
import { Volume2 } from "lucide-react";
import type { ComponentType } from "react";
import type { RoomIconProps } from "@/components/shared/room-icon";
import { useMessengerComponents } from "@/globals";
import { useMemberPreview } from "@/hooks/use-member-preview";

export interface CallPreviewProps {
  roomId: string;
  members: readonly string[];
}

export function CallPreview({ roomId, members }: CallPreviewProps) {
  const count = members.length;
  if (!count) return null;
  return (
    <span
      className="ml-auto flex shrink-0 items-center -space-x-1"
      role="group"
      aria-label={`${count} ${count === 1 ? "person" : "people"} in call`}
    >
      {members.slice(0, 4).map((id) => (
        <CallAvatar key={id} roomId={roomId} userId={id} />
      ))}
      {count > 4 && (
        <span className="relative rounded-full bg-muted px-1 text-[10px] ring-1 ring-background">
          +{count - 4}
        </span>
      )}
    </span>
  );
}

function CallAvatar({ roomId, userId }: { roomId: string; userId: string }) {
  const { UserAvatar } = useMessengerComponents();
  const profile = useMemberPreview(roomId, userId);
  return <UserAvatar userId={userId} {...profile} compact />;
}

export interface RoomListEntryProps extends RoomIconProps {
  selected: boolean;
  unread?: UnreadState | undefined;
  onSelect: () => void;
  components?: { CallPreview?: ComponentType<CallPreviewProps> };
}

export function RoomListEntry({
  room,
  selected,
  unread = room,
  onSelect,
  components: { CallPreview: Preview = CallPreview } = {},
}: RoomListEntryProps) {
  const { Button, RoomIcon } = useMessengerComponents();
  const unreadLabel = unreadDescription(unread);
  return (
    <Button
      variant="ghost"
      className="h-10 gap-2.5 px-2.5 text-[0.9375rem] aria-pressed:font-semibold"
      aria-pressed={selected}
      aria-description={
        [room.isVideo ? "Video room" : undefined, unreadLabel].filter(Boolean).join(". ") ||
        undefined
      }
      onClick={onSelect}
    >
      <span className="relative inline-flex shrink-0 [&_[data-slot=avatar]]:size-7">
        <RoomIcon room={room} />
        {room.isVideo && (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full bg-primary text-primary-foreground ring-1 ring-sidebar"
          >
            <Volume2 className="size-2.5" />
          </span>
        )}
      </span>
      <span className="truncate">{room.name}</span>
      {room.isVideo && <Preview roomId={room.id} members={room.callMembers ?? []} />}
      {unreadLabel && (
        <span className="ms-auto flex shrink-0">
          <UnreadMarker {...unread} />
        </span>
      )}
    </Button>
  );
}
