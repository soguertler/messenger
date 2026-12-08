import { useMessengerSession } from "@/session-context";
import { useEffect, useState } from "react";
import { Avatar } from "@messenger/shadcn/ui";
import { AvatarFace } from "@/components/shared/avatar-face";
import { avatarColor } from "@/lib/avatar-color";
import type { Room } from "@/lib/types";

export interface RoomIconProps {
  room: Room;
}

export function RoomIcon({ room }: RoomIconProps) {
  const { client } = useMessengerSession();
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    setSrc(undefined);
    if (!room.avatarUrl) return;
    let active = true;
    let url: string | undefined;
    client
      .roomAvatar(room.id)
      .then((blob) => {
        if (active && blob) {
          url = URL.createObjectURL(blob);
          setSrc(url);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, room.id, room.avatarUrl]);
  const initial = Array.from(room.name.trim())[0]?.toUpperCase() || "#";
  return (
    <Avatar aria-hidden className={room.isSpace ? "size-6 rounded-md" : "size-6"}>
      <AvatarFace
        key={src}
        src={src}
        initial={initial}
        fallbackClass={avatarColor(room.id) + " text-xs"}
      />
    </Avatar>
  );
}
