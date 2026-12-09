import { useMessengerSession } from "@/session-context";
import { SearchIcon, UserRoundPlus } from "lucide-react";
import { MemberRow, type MemberRowProps } from "@/components/default/room/settings/people/member";
import { UserSearch, type UserSearchProps } from "@/components/shared/user-search";
import { useState, useEffect, type ComponentType, type SubmitEvent } from "react";
import type { RoomMember } from "@messenger/bindings/client";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";
import type { SettingsPanelProps } from "@/components/default/room/settings";

export interface PeopleSettingsProps extends Pick<SettingsPanelProps, "room" | "settings"> {
  components?: {
    Member?: ComponentType<MemberRowProps>;
    UserSearch?: ComponentType<UserSearchProps>;
  };
}
export function PeopleSettings({
  room,
  settings,
  components: { Member = MemberRow, UserSearch: Search = UserSearch } = {},
}: PeopleSettingsProps) {
  const { client } = useMessengerSession();
  const { Button, Input } = useMessengerComponents();
  const [members, setMembers] = useState<RoomMember[]>();
  const [query, setQuery] = useState("");
  const [inviting, setInviting] = useState(false);
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    client
      .roomMembers(room.id)
      .then((rows) => {
        if (active)
          setMembers(rows.sort((a, b) => b.power - a.power || a.name.localeCompare(b.name)));
      })
      .catch((e) => {
        if (active) setError(failure(e));
      });
    return () => {
      active = false;
    };
  }, [room.id, client, attempt]);
  const canInvite = /^@[^:\s]+:\S+$/.test(invite.trim());
  async function sendInvite(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !canInvite) return;
    setBusy(true);
    setStatus("");
    try {
      await client.inviteMember(room.id, invite.trim());
      setStatus("Invitation sent");
      setInvite("");
      setInviting(false);
      setAttempt((n) => n + 1);
    } catch (e) {
      setStatus(failure(e));
    } finally {
      setBusy(false);
    }
  }
  const search = query.trim().toLowerCase();
  const filtered = members?.filter(
    (m) => m.id.toLowerCase().includes(search) || m.name.toLowerCase().includes(search),
  );
  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <strong className="text-sm">
          {room.isSpace ? "Space members" : "Room members"}
          {members && <span className="ml-2 text-muted-foreground">{members.length}</span>}
        </strong>
        {settings.canInvite && (
          <Button
            variant="outline"
            size="sm"
            aria-expanded={inviting}
            onClick={() => setInviting(!inviting)}
          >
            <UserRoundPlus />
            {inviting ? "Cancel" : "Invite people"}
          </Button>
        )}
      </div>
      {settings.canInvite && inviting && (
        <form onSubmit={sendInvite} className="grid gap-2">
          <Search
            value={invite}
            onChange={setInvite}
            onSelect={(user) => setInvite(user.user_id)}
            disabled={busy}
          />
          <Button type="submit" className="justify-self-end" disabled={busy || !canInvite}>
            Invite
          </Button>
        </form>
      )}
      {status && <p role="status">{status}</p>}
      <label className="relative">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          aria-label="Find members"
          placeholder="Find members"
          className="pl-8"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <Button onClick={() => setAttempt((n) => n + 1)}>Retry</Button>
        </>
      ) : !members ? (
        <p role="status">Loading members…</p>
      ) : filtered?.length ? (
        <div>
          {["Joined", "Invited"].map((group) => {
            const rows = filtered.filter(
              (m) => (m.membership === "invite") === (group === "Invited"),
            );
            if (!rows.length) return null;
            return (
              <div key={group} className="mb-4">
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">{group}</h3>
                <ul aria-label={group + " members"} className="divide-y divide-border">
                  {rows.map((member) => (
                    <Member key={member.id} roomId={room.id} member={member} />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ) : (
        <p role="status">No members found.</p>
      )}
    </div>
  );
}
