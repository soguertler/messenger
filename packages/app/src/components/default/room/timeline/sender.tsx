import { UserMenu } from "@/components/shared/user-menu";
import { useContext, useEffect, useState, type ComponentType } from "react";

import { useMessengerComponents } from "@/globals";
import type { UserAvatarProps } from "@/components/shared/user-avatar";

import { RoomProfilesContext } from "@/hooks/use-room-profiles";
export type { MemberProfile as SenderProfile } from "@messenger/bindings/client";

export interface SenderProps {
  userId: string;
  components?: { UserAvatar?: ComponentType<UserAvatarProps> };
  avatarOnly?: boolean;
  fallbackName?: string;
}

export function Sender({
  userId,
  avatarOnly = false,
  components = {},
  fallbackName = userId,
}: SenderProps) {
  const loadProfile = useContext(RoomProfilesContext);
  const [profile, setProfile] = useState<{ name: string; avatar?: string }>({ name: fallbackName });
  useEffect(() => {
    let active = true;
    let avatar: string | undefined;
    setProfile({ name: fallbackName });
    loadProfile?.(userId)
      .then((result) => {
        if (!active) return;
        avatar = result.avatar && URL.createObjectURL(result.avatar);
        setProfile({ name: result.name || fallbackName, ...(avatar && { avatar }) });
      })
      .catch(() => {});
    return () => {
      active = false;
      if (avatar) URL.revokeObjectURL(avatar);
    };
  }, [userId, loadProfile, fallbackName]);
  const globals = useMessengerComponents();
  const UserAvatar = components.UserAvatar ?? globals.UserAvatar;
  return (
    <UserMenu userId={userId}>
      <span title={userId} className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold">
        <UserAvatar userId={userId} name={profile.name} src={profile.avatar} compact={avatarOnly} />
        {!avatarOnly && <bdi>{profile.name}</bdi>}
      </span>
    </UserMenu>
  );
}
