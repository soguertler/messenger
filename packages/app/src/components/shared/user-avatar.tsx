import { Avatar, AvatarFallback, AvatarImage } from "@messenger/shadcn/ui";

import { avatarColor } from "@/lib/avatar-color";

export interface UserAvatarProps {
  userId: string;
  name?: string;
  src?: string | undefined;
  compact?: boolean;
}

export function UserAvatar({ userId, name = userId, src, compact }: UserAvatarProps) {
  const initial = Array.from(name.replace(/^@/, ""))[0]?.toUpperCase();
  return (
    <Avatar
      role="img"
      aria-label={name}
      title={userId}
      className={compact ? "size-4 ring-1 ring-background" : "size-7"}
    >
      {src && <AvatarImage src={src} alt="" />}
      <AvatarFallback className={`${avatarColor(userId)} ${compact ? "text-[9px]" : "text-xs"}`}>
        {initial}
      </AvatarFallback>
    </Avatar>
  );
}
