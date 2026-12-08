import { useEffect, useState } from "react";
import { useMessengerSession } from "@/session-context";

export function useMemberPreview(roomId: string, userId: string, withAvatar = true) {
  const { client } = useMessengerSession();
  const [profile, setProfile] = useState<{ name?: string; src?: string }>();
  useEffect(() => {
    let active = true;
    let src: string | undefined;
    void client
      .memberProfile(roomId, userId, withAvatar)
      .then(({ name, avatar }) => {
        if (!active) return;
        src = avatar && URL.createObjectURL(avatar);
        setProfile({ ...(name && { name }), ...(src && { src }) });
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [client, roomId, userId, withAvatar]);
  return profile;
}
