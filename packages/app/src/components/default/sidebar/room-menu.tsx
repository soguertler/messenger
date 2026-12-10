import { useState, type ReactNode } from "react";
import { Link, LogOut, MessageSquare, Settings } from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogTitle,
} from "@messenger/shadcn/ui";
import { LeaveRoom } from "@/components/default/room/settings/leave-room";
import { failure } from "@/lib/matrix";
import type { Room } from "@/lib/types";

export interface RoomMenuActions {
  openSettings: (room: Room) => void;
  openChat: (room: Room) => void;
}

export function SidebarRoomMenu({
  room,
  actions,
  children,
}: {
  room: Room;
  actions?: RoomMenuActions | undefined;
  children: ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const [copyError, setCopyError] = useState("");
  if (!actions) return children;
  const leaveLabel = room.isSpace ? "Leave space" : "Leave room";
  async function copyUri() {
    setCopyError("");
    try {
      await navigator.clipboard.writeText("matrix:roomid/" + encodeURIComponent(room.id.slice(1)));
    } catch (error) {
      setCopyError(failure(error));
    }
  }

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger className="grid min-w-0">{children}</ContextMenuTrigger>
        <ContextMenuContent>
          {room.isVideo && !room.isSpace && (
            <>
              <ContextMenuItem onClick={() => actions.openChat(room)}>
                <MessageSquare aria-hidden /> Open chat
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          <ContextMenuItem onClick={() => actions.openSettings(room)}>
            <Settings aria-hidden /> Settings
          </ContextMenuItem>
          <ContextMenuItem variant="destructive" onClick={() => setLeaving(true)}>
            <LogOut aria-hidden /> {leaveLabel}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={() => void copyUri()}>
            <Link aria-hidden /> Copy URI
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <Dialog open={leaving} onOpenChange={setLeaving}>
        <DialogContent>
          <DialogTitle>{leaveLabel}</DialogTitle>
          <LeaveRoom
            room={room}
            onCancel={() => setLeaving(false)}
            onLeft={() => setLeaving(false)}
          />
        </DialogContent>
      </Dialog>
      {copyError && (
        <p role="status" className="text-xs text-destructive">
          Couldn’t copy URI. {copyError}
        </p>
      )}
    </>
  );
}
