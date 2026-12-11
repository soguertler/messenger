import { useMessengerSession } from "@/session-context";
import { UserDirectoryContext } from "@/user-directory";
import { useContext, useEffect, useState, useSyncExternalStore, type ComponentType } from "react";
import type { DirectorySearch } from "@messenger/bindings/client";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";

import {
  UserSearchResult,
  type UserSearchResultProps,
} from "@/components/shared/user-search/result";
export interface UserSearchProps {
  value: string;
  onChange: (value: string) => void;
  onSelect?: (user: DirectorySearch["results"][number]) => void;
  disabled?: boolean;
  excludedUserIds?: ReadonlySet<string>;
  components?: { Result?: ComponentType<UserSearchResultProps> };
}

export function UserSearch({
  value,
  onChange,
  onSelect = (user) => onChange(user.user_id),
  disabled,
  excludedUserIds,
  components: { Result = UserSearchResult } = {},
}: UserSearchProps) {
  const { client } = useMessengerSession();
  const { joinedRooms } = useSyncExternalStore(
    client.subscribeRooms,
    client.getRooms,
    client.getRooms,
  );
  const search = useContext(UserDirectoryContext);
  const { Input } = useMessengerComponents();
  const [open, setOpen] = useState(true);
  const [response, setResponse] = useState<{
    query: string;
    data?: DirectorySearch;
    error?: string;
  }>();
  const query = value.trim();
  useEffect(() => {
    if (!open || !query || disabled) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await (search ? search(query, controller.signal) : client.searchUsers(query));
        if (!controller.signal.aborted) setResponse({ query, data });
      } catch (error) {
        if (!controller.signal.aborted) setResponse({ query, error: failure(error) });
      }
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, search, open, query, disabled]);
  const current = response?.query === query ? response : undefined;
  const friends = new Map<string, DirectorySearch["results"][number]>();
  if (open && !query && !disabled) {
    for (const room of joinedRooms) {
      if (!room.isDirect || room.isSpace || room.replacementRoomId) continue;
      for (const id of room.directTargets ?? []) {
        const name = room.directTargets?.length === 1 ? room.name : undefined;
        if (!friends.get(id)?.display_name) {
          friends.set(id, { user_id: id, ...(name && name !== id && { display_name: name }) });
        }
      }
    }
  }
  const results = (
    query
      ? current?.data?.results
      : [...friends.values()].sort((a, b) =>
          (a.display_name ?? a.user_id).localeCompare(b.display_name ?? b.user_id),
        )
  )?.filter((user) => user.user_id !== client.userId && !excludedUserIds?.has(user.user_id));
  return (
    <div
      className="min-w-0 flex-1"
      onBlur={(event) => {
        // Keep results in place while a pointer moves from the input to its form's submit button.
        const boundary = event.currentTarget.closest("form") ?? event.currentTarget;
        if (!boundary.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <label>
        Search users
        <Input
          type="search"
          placeholder="Name or @user:server"
          value={value}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
          }}
        />
      </label>
      {open && !disabled && (
        <div className="mt-1 max-h-56 overflow-auto rounded-md border border-border p-1.5">
          {!query && (
            <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">Friends</h3>
          )}
          {results?.length ? (
            <ul aria-label={query ? "Matching users" : "Friends"}>
              {results.map((user) => (
                <li key={user.user_id}>
                  <Result
                    user={user}
                    onSelect={(selected) => {
                      onSelect(selected);
                      setOpen(false);
                    }}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="px-2 py-1 text-sm text-muted-foreground">
              {current?.error ??
                (query
                  ? current?.data
                    ? "No available users found."
                    : "Searching…"
                  : "No available friends. Search by name or Matrix ID.")}
            </p>
          )}
          {query && current?.data?.limited && (
            <p className="px-2 text-xs text-muted-foreground">Type more to narrow the results.</p>
          )}
        </div>
      )}
    </div>
  );
}
