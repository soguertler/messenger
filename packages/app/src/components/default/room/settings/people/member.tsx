import { UserMenu } from "@/components/shared/user-menu";
import { useMessengerSession } from "@/session-context";
import { useEffect, useState } from "react";
import type { RoomMember } from "@messenger/bindings/client";
import { useMessengerComponents } from "@/globals";

export interface MemberRowProps {
  member: RoomMember;
  roomId: string;
}
export function MemberRow({ member, roomId }: MemberRowProps) {
  const { client } = useMessengerSession();
  const { UserAvatar } = useMessengerComponents();
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    setSrc(undefined);
    if (!member.avatarUrl) return;
    let active = true;
    let url: string | undefined;
    client
      .memberAvatar(roomId, member.id)
      .then((avatar) => {
        if (active && avatar) {
          url = URL.createObjectURL(avatar);
          setSrc(url);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, roomId, member.id, member.avatarUrl]);
  const role = member.power >= 100 ? "Admin" : member.power >= 50 ? "Moderator" : undefined;
  return (
    <UserMenu userId={member.id}>
      <li className="flex min-w-0 items-center gap-3 py-2.5">
        <UserAvatar name={member.name} userId={member.id} src={src} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold" title={member.name}>
            {member.name}
          </div>
          <div className="truncate text-xs text-muted-foreground" title={member.id}>
            {member.id}
          </div>
        </div>
        {role && (
          <span
            className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"
            title={`Power level ${member.power}`}
          >
            {role}
          </span>
        )}
      </li>
    </UserMenu>
  );
}
