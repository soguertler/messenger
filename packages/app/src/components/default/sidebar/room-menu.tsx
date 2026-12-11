import { useRef, useState, type ReactNode } from "react";
import { Link, LogOut, MessageSquare, Settings, Star, UserRoundPlus } from "lucide-react";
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
import { InvitePeopleDialog } from "@/components/default/room/settings/people/invite";
import { isFavourite } from "@/lib/workspace-rooms";
import { failure } from "@/lib/matrix";
import type { Room } from "@/lib/types";

export interface RoomMenuActions {
  openSettings: (room: Room) => void;
  openChat: (room: Room) => void;
  setFavourite?: (room: Room, value: boolean) => Promise<void>;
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
  const [inviting, setInviting] = useState(false);
  const [favouriteError, setFavouriteError] = useState("");
  const saving = useRef(false);
  const favourite = isFavourite(room);
  const [leaving, setLeaving] = useState(false);
  const [copyError, setCopyError] = useState("");
  if (!actions) return children;
  const leaveLabel = room.isSpace ? "Leave space" : "Leave room";
  async function toggleFavourite() {
    if (!actions?.setFavourite || saving.current) return;
    saving.current = true;
    setFavouriteError("");
    try {
      await actions.setFavourite(room, !favourite);
    } catch (error) {
      setFavouriteError(failure(error));
    } finally {
      saving.current = false;
    }
  }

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
          {actions.setFavourite && (
            <ContextMenuItem onClick={() => void toggleFavourite()}>
              <Star aria-hidden className={favourite ? "fill-current" : undefined} />
              {favourite ? "Remove from favourites" : "Add to favourites"}
            </ContextMenuItem>
          )}
          {!room.isDirect && (
            <ContextMenuItem onClick={() => setInviting(true)}>
              <UserRoundPlus aria-hidden /> Invite people
            </ContextMenuItem>
          )}
          {(actions.setFavourite || !room.isDirect) && <ContextMenuSeparator />}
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
      <Dialog open={inviting} onOpenChange={setInviting}>
        {inviting && <InvitePeopleDialog room={room} />}
      </Dialog>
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
      {favouriteError && (
        <p role="status" className="text-xs text-destructive">
          {favouriteError}
        </p>
      )}
      {copyError && (
        <p role="status" className="text-xs text-destructive">
          Couldn’t copy URI. {copyError}
        </p>
      )}
    </>
  );
}
