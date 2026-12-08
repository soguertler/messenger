import { useMessengerSession } from "@/session-context";
import { UserDirectoryContext } from "@/user-directory";
import { useContext, useEffect, useState, type ComponentType } from "react";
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
  components?: { Result?: ComponentType<UserSearchResultProps> };
}

export function UserSearch({
  value,
  onChange,
  onSelect = (user) => onChange(user.user_id),
  disabled,
  components: { Result = UserSearchResult } = {},
}: UserSearchProps) {
  const { client } = useMessengerSession();
  const search = useContext(UserDirectoryContext);
  const { Input } = useMessengerComponents();
  const [open, setOpen] = useState(false);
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
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
          }}
        />
      </label>
      {open && query && !disabled && (
        <div className="mt-1 max-h-56 overflow-auto rounded-md border border-border p-1">
          {current?.data ? (
            <>
              {current.data.results.length ? (
                <ul aria-label="Matching users">
                  {current.data.results.map((user) => (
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
                <p role="status">No users found.</p>
              )}
              {current.data.limited && (
                <p className="px-2 text-xs text-muted-foreground">
                  Type more to narrow the results.
                </p>
              )}
            </>
          ) : (
            <p role="status">{current?.error ?? "Searching…"}</p>
          )}
        </div>
      )}
    </div>
  );
}
