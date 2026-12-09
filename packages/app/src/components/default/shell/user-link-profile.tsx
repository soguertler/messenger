import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@messenger/shadcn/ui";
import { CustomEmoji } from "@/components/shared/custom-emoji";
import { useMessengerComponents } from "@/globals";
import { failure, type MatrixClient } from "@/lib/matrix";
import { useMessengerSession } from "@/session-context";

export function UserLinkProfile({
  userId,
  onClose,
  onOpen,
}: {
  userId: string;
  onClose: () => void;
  onOpen: (roomId: string) => void;
}) {
  const { client } = useMessengerSession();
  const { Button, UserAvatar } = useMessengerComponents();
  const [profile, setProfile] = useState<Awaited<ReturnType<MatrixClient["userProfile"]>>>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    let current = true;
    void client.userProfile(userId).then(
      (value) => {
        if (current) setProfile(value);
      },
      () => {
        if (current) setProfile({});
      },
    );
    return () => {
      active.current = false;
      current = false;
    };
  }, [client, userId]);

  function message() {
    setPending(true);
    setError("");
    void client.startDirectMessage(userId).then(
      (roomId) => {
        if (!active.current) return;
        onClose();
        onOpen(roomId);
      },
      (cause: unknown) => {
        if (!active.current) return;
        setPending(false);
        setError(failure(cause));
      },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <div className="flex items-center gap-3">
          <CustomEmoji
            url={profile?.avatarUrl ?? ""}
            alt=""
            className="size-7 shrink-0 rounded-full object-cover"
            fallback={<UserAvatar userId={userId} name={profile?.name || userId} />}
          />
          <div className="min-w-0">
            <DialogTitle className="wrap-anywhere">{profile?.name || "Matrix profile"}</DialogTitle>
            <DialogDescription className="wrap-anywhere">{userId}</DialogDescription>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive wrap-anywhere">
            {error}
          </p>
        )}
        {userId !== client.userId && (
          <Button className="justify-self-end" disabled={pending} onClick={message}>
            {pending ? "Opening chat…" : "Message"}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
