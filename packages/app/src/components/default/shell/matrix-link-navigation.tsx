import { useRef, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { useMessengerSession } from "@/session-context";
import type { MatrixLinkTarget, MatrixRoomTarget } from "@/lib/matrix-link";
import { failure } from "@/lib/matrix";
import { UserLinkProfile } from "@/components/default/shell/user-link-profile";
import { DirectMessageContext } from "@/components/shared/user-menu";
import { MatrixLinkContext } from "@/components/shared/text/links";

type RoomLinkDialog = {
  label: string;
  target?: MatrixRoomTarget;
  joining?: boolean;
  error?: string;
  direct?: boolean;
};

export function MatrixLinkNavigation({
  onOpen,
  children,
}: {
  onOpen: (roomId: string) => void;
  children: ReactNode;
}) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const [dialog, setDialog] = useState<RoomLinkDialog>();
  const [userId, setUserId] = useState<string>();
  const request = useRef(0);

  function close() {
    request.current++;
    setDialog(undefined);
  }

  function openRoom(room: MatrixRoomTarget) {
    const sequence = ++request.current;
    const label = room.id;
    if (client.getRooms().joinedRooms.some(({ id }) => id === room.id)) {
      setDialog(undefined);
      onOpen(room.id);
      return;
    }
    if (!room.id.startsWith("#")) {
      setDialog({ label, target: room });
      return;
    }
    setDialog({ label });
    void client.resolveRoomAlias(room.id).then(
      (resolved) => {
        if (sequence !== request.current) return;
        if (client.getRooms().joinedRooms.some(({ id }) => id === resolved.id)) {
          setDialog(undefined);
          onOpen(resolved.id);
        } else {
          setDialog({
            label,
            target: { ...room, id: resolved.id, via: [...new Set([...room.via, ...resolved.via])] },
          });
        }
      },
      (error: unknown) => {
        if (sequence === request.current) setDialog({ label, error: failure(error) });
      },
    );
  }

  function join() {
    if (!dialog?.target || dialog.joining) return;
    const { target, label } = dialog;
    const sequence = ++request.current;
    setDialog({ label, target, joining: true });
    void client.joinRoom(target.id, target.via).then(
      (id) => {
        if (sequence !== request.current) return;
        setDialog(undefined);
        onOpen(id);
      },
      (error: unknown) => {
        if (sequence === request.current) setDialog({ label, target, error: failure(error) });
      },
    );
  }

  function openDirectMessage(id: string) {
    const sequence = ++request.current;
    setUserId(undefined);
    setDialog({ label: id, direct: true });
    void client.startDirectMessage(id).then(
      (roomId) => {
        if (sequence !== request.current) return;
        setDialog(undefined);
        onOpen(roomId);
      },
      (error: unknown) => {
        if (sequence === request.current)
          setDialog({ label: id, direct: true, error: failure(error) });
      },
    );
  }

  function openLink(target: MatrixLinkTarget) {
    if (target.kind === "room") {
      setUserId(undefined);
      openRoom(target);
    } else {
      close();
      setUserId(target.id);
    }
  }

  return (
    <MatrixLinkContext.Provider value={openLink}>
      <DirectMessageContext.Provider value={{ ownUserId: client.userId, open: openDirectMessage }}>
        {children}
      </DirectMessageContext.Provider>
      <Dialog open={!!dialog} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogTitle>
            {dialog?.direct
              ? "Open direct message"
              : dialog?.target
                ? "Join Matrix room"
                : "Open Matrix room"}
          </DialogTitle>
          <DialogDescription className="wrap-anywhere">{dialog?.label}</DialogDescription>
          {dialog?.error && (
            <p role="alert" className="text-sm break-words text-destructive">
              {dialog.error}
            </p>
          )}
          {dialog?.target ? (
            <Button className="justify-self-end" disabled={dialog.joining} onClick={join}>
              {dialog.joining ? "Joining…" : "Join room"}
            </Button>
          ) : (
            !dialog?.error && (
              <p role="status" className="text-sm">
                {dialog?.direct ? "Opening chat…" : "Looking up room…"}
              </p>
            )
          )}
        </DialogContent>
      </Dialog>
      {userId && (
        <UserLinkProfile
          key={userId}
          userId={userId}
          onClose={() => setUserId(undefined)}
          onOpen={onOpen}
        />
      )}
    </MatrixLinkContext.Provider>
  );
}
