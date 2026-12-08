import { useState, useSyncExternalStore } from "react";
import { Hash, Plus, Search, Trash2 } from "lucide-react";
import type { SettingsPanelProps } from "@/components/default/room/settings";
import { useMessengerComponents } from "@/globals";
import { useMessengerSession } from "@/session-context";
import { failure } from "@/lib/matrix";

export function SpaceRooms({ room: space }: SettingsPanelProps) {
  const { client } = useMessengerSession();
  const { Button, Input, RoomIcon } = useMessengerComponents();
  const { joinedRooms } = useSyncExternalStore(
    client.subscribeRooms,
    client.getRooms,
    client.getRooms,
  );
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [changes, setChanges] = useState<ReadonlyMap<string, boolean>>(new Map());
  const linked = new Set(space.children);
  for (const [id, included] of changes) {
    if (included) linked.add(id);
    else linked.delete(id);
  }

  async function setLinked(id: string, included: boolean) {
    if (pending) return;
    setPending(id);
    setError("");
    try {
      await client.setSpaceChild(space.id, id, included);
      setChanges((previous) => new Map(previous).set(id, included));
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending("");
    }
  }

  const byId = new Map(joinedRooms.map((room) => [room.id, room]));
  const ids = adding
    ? joinedRooms
        .filter((room) => !room.isSpace && !room.isDirect && !linked.has(room.id))
        .map((room) => room.id)
    : [...linked];
  const rows = ids
    .map((id) => ({ id, room: byId.get(id), name: byId.get(id)?.name ?? id }))
    .filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{adding ? "Available rooms" : "In this space"}</h3>
        <Button
          type="button"
          size="sm"
          variant={adding ? "ghost" : "outline"}
          onClick={() => {
            setAdding(!adding);
            setQuery("");
          }}
        >
          {adding ? (
            "Done"
          ) : (
            <>
              <Plus aria-hidden /> Add rooms
            </>
          )}
        </Button>
      </div>
      {(adding || ids.length > 0) && (
        <div className="relative min-w-0">
          <Search
            aria-hidden
            className="pointer-events-none absolute start-2.5 top-2 size-4 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Filter rooms"
            placeholder="Filter rooms"
            className="w-full min-w-0 ps-8"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm break-words text-destructive">
          {error}
        </p>
      )}
      {rows.length ? (
        <ul className="min-w-0 divide-y overflow-hidden rounded-lg border">
          {rows.map(({ id, room, name }) => (
            <li
              key={id}
              className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 p-2"
            >
              {room ? (
                <RoomIcon room={room} />
              ) : (
                <Hash aria-hidden className="mx-1 size-4 text-muted-foreground" />
              )}
              <span className="truncate text-sm" title={name}>
                {name}
              </span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className={adding ? "" : "text-destructive"}
                title={adding ? "Add room" : "Remove from space"}
                aria-label={adding ? `Add ${name}` : `Remove ${name} from space`}
                disabled={!!pending}
                onClick={() => void setLinked(id, adding)}
              >
                {adding ? <Plus aria-hidden /> : <Trash2 aria-hidden />}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border p-3 text-sm text-muted-foreground">
          {query.trim()
            ? "No rooms match your filter."
            : adding
              ? "No more joined rooms to add."
              : "This space has no rooms yet."}
        </p>
      )}
    </div>
  );
}
