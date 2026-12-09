import { useEffect, useState } from "react";
import type { RoomConnection } from "./matrix";
import type { Viewer } from "./room-activity";

interface ViewerIconProps {
  viewer: Viewer;
  avatarUrl: string | null | undefined;
  loadAvatar: RoomConnection["memberAvatar"];
}

export function ViewerIcon({ viewer, avatarUrl, loadAvatar }: ViewerIconProps) {
  const name = viewer.name === viewer.userId ? viewer.userId.slice(1).split(":")[0] : viewer.name;
  const [avatar, setAvatar] = useState<{ userId: string; source: typeof avatarUrl; url: string }>();
  const userId = viewer.userId;

  useEffect(() => {
    let active = true;
    let url: string | undefined;
    void loadAvatar(userId, avatarUrl).then((file) => {
      if (!active || !file) return;
      url = URL.createObjectURL(file);
      setAvatar({ userId, source: avatarUrl, url });
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [loadAvatar, userId, avatarUrl]);

  return (
    <span className="viewer-icon" title={userId} aria-hidden="true">
      {avatar?.userId === userId && avatar.source === avatarUrl ? (
        <img src={avatar.url} alt="" onError={() => setAvatar(undefined)} />
      ) : (
        name?.slice(0, 2).toUpperCase() || "?"
      )}
    </span>
  );
}
