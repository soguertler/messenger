import { useRef, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { useMessengerSession } from "@/session-context";
import { matrixRoomTargetFromClick, type MatrixRoomTarget } from "@/lib/matrix-room-link";
import { failure } from "@/lib/matrix";

type RoomLinkDialog = {
  label: string;
  target?: MatrixRoomTarget;
  joining?: boolean;
  error?: string;
};

export function RoomLinkNavigation({
  onOpen,
  children,
}: {
  onOpen: (roomId: string) => void;
  children: ReactNode;
}) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const [dialog, setDialog] = useState<RoomLinkDialog>();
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
            target: { id: resolved.id, via: [...new Set([...room.via, ...resolved.via])] },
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

  return (
    <>
      <div
        className="contents"
        onClick={(event) => {
          if (event.defaultPrevented) return;
          const room = matrixRoomTargetFromClick(event.target);
          if (!room) return;
          event.preventDefault();
          openRoom(room);
        }}
      >
        {children}
      </div>
      <Dialog open={!!dialog} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogTitle>{dialog?.target ? "Join Matrix room" : "Open Matrix room"}</DialogTitle>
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
                Looking up room…
              </p>
            )
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
