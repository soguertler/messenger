import { useEffect, useEffectEvent } from "react";
import { readMessengerPreference } from "@/lib/state/client";
import { useMessengerSession } from "@/session-context";

export const desktopNotificationPreference = "desktop-notifications";

export function useDesktopNotifications(selectedRoom: string, openRoom: (id: string) => void) {
  const { client } = useMessengerSession();
  const isReading = useEffectEvent(
    (id: string) =>
      selectedRoom === id &&
      document.visibilityState === "visible" &&
      document.hasFocus() &&
      [...document.querySelectorAll<HTMLElement>("[data-live-timeline]")].some(
        (timeline) => timeline.clientHeight > 0 && timeline.scrollTop > -4,
      ),
  );
  const open = useEffectEvent((id: string) => openRoom(id));

  useEffect(() => {
    if (typeof Notification === "undefined") return;
    let active = true;
    const visible = new Map<string, Notification>();
    const unsubscribe = client.subscribeNotifications((rooms) => {
      if (Notification.permission !== "granted") return;
      void readMessengerPreference(desktopNotificationPreference)
        .then((enabled) => {
          if (!active || enabled !== true || Notification.permission !== "granted") return;
          const { joinedRooms } = client.getRooms();
          for (const id of rooms) {
            const room = joinedRooms.find((entry) => entry.id === id);
            if (!room || isReading(id)) continue;
            visible.get(id)?.close();
            const notice = new Notification(room.name || "Messenger", {
              body: "New message",
              tag: JSON.stringify(["messenger", client.userId, id]),
            });
            visible.set(id, notice);
            notice.onclose = () => {
              if (visible.get(id) === notice) visible.delete(id);
            };
            notice.onclick = () => {
              if (active) {
                window.focus();
                open(id);
              }
              notice.close();
            };
          }
        })
        .catch((error: unknown) => console.warn("Could not show desktop notifications", error));
    });
    return () => {
      active = false;
      unsubscribe();
      for (const notice of visible.values()) notice.close();
    };
  }, [client]);
}
