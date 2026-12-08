import { useMessengerSession } from "@/session-context";
import { useEffect, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@messenger/shadcn/ui";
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
      {src && <AvatarImage src={src} alt="" />}
      <AvatarFallback className={avatarColor(room.id) + " text-xs"}>{initial}</AvatarFallback>
    </Avatar>
  );
}
