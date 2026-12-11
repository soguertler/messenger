import { useEffect, useRef, useState, type ComponentType, type SubmitEvent } from "react";
import type { RoomMember } from "@messenger/bindings/client";
import { DialogContent, DialogDescription, DialogTitle } from "@messenger/shadcn/ui";
import { UserSearch, type UserSearchProps } from "@/components/shared/user-search";
import { useMessengerComponents } from "@/globals";
import { useRoomSettings } from "@/hooks/use-room-settings";
import { failure } from "@/lib/matrix";
import type { Room } from "@/lib/types";
import { useMessengerSession } from "@/session-context";

export function InvitePeople({
  roomId,
  members,
  onInvited,
  Search = UserSearch,
}: {
  roomId: string;
  members: readonly RoomMember[];
  onInvited?: (userId: string) => void;
  Search?: ComponentType<UserSearchProps>;
}) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [invited, setInvited] = useState<string[]>([]);
  const pending = useRef(false);
  const excluded = new Set([client.userId, ...members.map(({ id }) => id), ...invited]);
  const userId = query.trim();
  const canInvite = /^@[^:\s]+:\S+$/.test(userId) && !excluded.has(userId);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canInvite || pending.current) return;
    pending.current = true;
    setBusy(true);
    setStatus("");
    try {
      await client.inviteMember(roomId, userId);
      setStatus("Invitation sent");
      setInvited((previous) => [...previous, userId]);
      setQuery("");
      onInvited?.(userId);
    } catch (error) {
      setStatus(failure(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-2">
      <Search value={query} onChange={setQuery} disabled={busy} excludedUserIds={excluded} />
      {excluded.has(userId) && <p role="status">This person is already a member or invited.</p>}
      {status && <p role="status">{status}</p>}
      <Button type="submit" className="justify-self-end" disabled={busy || !canInvite}>
        Invite
      </Button>
    </form>
  );
}

export function InvitePeopleDialog({ room }: { room: Room }) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const { settings, error: settingsError, retry } = useRoomSettings(client, room.id);
  const [members, setMembers] = useState<RoomMember[]>();
  const [memberError, setMemberError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const canInvite = settings?.canInvite;
  useEffect(() => {
    if (!canInvite) return;
    let active = true;
    setMemberError("");
    void client.roomMembers(room.id).then(
      (members) => {
        if (active) setMembers(members);
      },
      (error: unknown) => {
        if (active) setMemberError(failure(error));
      },
    );
    return () => {
      active = false;
    };
  }, [client, room.id, canInvite, attempt]);

  const error = settingsError || memberError;
  return (
    <DialogContent>
      <DialogTitle>Invite people</DialogTitle>
      <DialogDescription className="wrap-anywhere">{room.name}</DialogDescription>
      {error ? (
        <div className="grid gap-2">
          <p role="alert">{error}</p>
          <Button
            className="justify-self-end"
            onClick={
              settingsError
                ? retry
                : () => {
                    setAttempt((previous) => previous + 1);
                  }
            }
          >
            Retry
          </Button>
        </div>
      ) : canInvite === false ? (
        <p role="status">You don’t have permission to invite people here.</p>
      ) : members ? (
        <InvitePeople roomId={room.id} members={members} />
      ) : (
        <p role="status">Loading members…</p>
      )}
    </DialogContent>
  );
}
