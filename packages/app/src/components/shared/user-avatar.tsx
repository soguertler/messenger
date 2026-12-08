import { useState } from "react";
import { Avatar, AvatarFallback } from "@messenger/shadcn/ui";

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
      <AvatarFace
        key={src}
        src={src}
        initial={initial}
        fallbackClass={`${avatarColor(userId)} ${compact ? "text-[9px]" : "text-xs"}`}
      />
    </Avatar>
  );
}

function AvatarFace({
  src,
  initial,
  fallbackClass,
}: {
  src: string | undefined;
  initial: string | undefined;
  fallbackClass: string;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      {!loaded && <AvatarFallback className={fallbackClass}>{initial}</AvatarFallback>}
      {src && (
        <img
          data-slot="avatar-image"
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          className={`absolute inset-0 size-full rounded-full object-cover ${loaded ? "" : "invisible"}`}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(false)}
        />
      )}
    </>
  );
}
