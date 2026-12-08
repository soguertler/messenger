import { useRoomInvitation } from "@/hooks/use-room-invitation";
import type { RoomInvite } from "@messenger/bindings/client";
import { useMessengerComponents } from "@/globals";

export interface InviteEntryProps {
  invite: RoomInvite;
}

export function InviteEntry({ invite }: InviteEntryProps) {
  const { Button } = useMessengerComponents();
  const { accept, pending, error } = useRoomInvitation(invite.id);
  return (
    <div className="px-2 py-1">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate" title={invite.name}>
          {invite.name}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={accept}
          aria-label={`Accept invitation to ${invite.name}`}
        >
          {pending ? "Joining…" : "Accept"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
