import { RoomLayout, type RoomLayoutProps } from "@/components/default/room/layout";
import { SpaceSettings, type SpaceSettingsProps } from "@/components/default/space/settings";
import {
  CreateRoom,
  type CreateRoomProps,
} from "@/components/default/sidebar/room-list/create-room";
import { CreateSpace, type CreateSpaceProps } from "@/components/default/sidebar/rail/create-space";
import { useEffect, useState, type ComponentType } from "react";
import { Hash, Layers, Search, SettingsIcon, Users } from "lucide-react";
import { CustomEmoji } from "@/components/shared/custom-emoji";
import { RoomTopic } from "@/components/shared/room-topic";
import { useMessengerComponents } from "@/globals";
import { useRoomSettings } from "@/hooks/use-room-settings";
import { failure, type MatrixClient } from "@/lib/matrix";
import type { Room } from "@/lib/types";
import { useMessengerSession } from "@/session-context";

export interface SpaceHomeProps {
  space: Room;
  settingsOpen?: boolean;
  onSettingsChange?: (open: boolean) => void;
  joined: readonly Room[];
  invitedIds: readonly string[];
  onOpen: (id: string, isSpace: boolean) => void;
  onJoined: (id: string) => void;
  onCreated?: (id: string) => void;
  components?: {
    Settings?: ComponentType<SpaceSettingsProps>;
    Layout?: ComponentType<RoomLayoutProps>;
    CreateRoom?: ComponentType<CreateRoomProps>;
    CreateSpace?: ComponentType<CreateSpaceProps>;
  };
}

type Hierarchy = Awaited<ReturnType<MatrixClient["spaceHierarchy"]>>;
type Entry = Hierarchy["rooms"][number] & { joined?: Room };

export function SpaceHome({
  space,
  settingsOpen: controlledSettings,
  onSettingsChange,
  joined,
  invitedIds,
  onOpen,
  onJoined,
  onCreated = onJoined,
  components: {
    Settings = SpaceSettings,
    Layout = RoomLayout,
    CreateRoom: RoomCreation = CreateRoom,
    CreateSpace: SpaceCreation = CreateSpace,
  } = {},
}: SpaceHomeProps) {
  const { client } = useMessengerSession();
  const { Button, Input, RoomIcon } = useMessengerComponents();
  const { settings } = useRoomSettings(client, space.id);
  const [localSettings, setLocalSettings] = useState(false);
  const settingsOpen = controlledSettings ?? localSettings;
  function setSettingsOpen(open: boolean) {
    if (controlledSettings === undefined) setLocalSettings(open);
    onSettingsChange?.(open);
  }
  const [request, setRequest] = useState<{ from?: string }>({});
  const [page, setPage] = useState<Hierarchy>();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState("");
  const [directoryFailed, setDirectoryFailed] = useState(false);
  const [joinError, setJoinError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setDirectoryFailed(false);
    void client
      .spaceHierarchy(space.id, request.from)
      .then((result) => {
        if (!active) return;
        setPage((previous) => ({
          rooms:
            request.from && previous
              ? [
                  ...new Map(
                    [...previous.rooms, ...result.rooms].map((room) => [room.room_id, room]),
                  ).values(),
                ]
              : result.rooms,
          next: result.next === request.from ? null : result.next,
        }));
      })
      .catch((error) => {
        if (!active) return;
        console.warn("Could not load the space directory", error);
        setDirectoryFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, space.id, request]);

  const entries = new Map<string, Entry>();
  const joinedById = new Map(joined.map((room) => [room.id, room]));
  const directChildren = new Set(space.children);
  directChildren.delete(space.id);
  for (const room of page?.rooms ?? []) {
    if (!directChildren.has(room.room_id)) continue;
    const membership = joinedById.get(room.room_id);
    entries.set(room.room_id, { ...room, ...(membership && { joined: membership }) });
  }
  for (const id of directChildren) {
    const room = joinedById.get(id);
    if (room && !entries.has(id))
      entries.set(id, { room_id: id, name: room.name, num_joined_members: 0, joined: room });
  }
  const visible = [...entries.values()].filter((room) =>
    [room.name || room.joined?.name, room.canonical_alias, room.topic, room.room_id].some((value) =>
      value?.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );

  async function join(room: Entry) {
    setJoining(room.room_id);
    setJoinError("");
    try {
      onJoined(await client.joinSpaceChild(space.id, room.room_id));
    } catch (error) {
      setJoinError(failure(error));
    } finally {
      setJoining("");
    }
  }

  return (
    <Layout
      settingsLabel="Resize space settings"
      settings={settingsOpen && <Settings space={space} onClose={() => setSettingsOpen(false)} />}
    >
      <section aria-label="Space home" className="h-full min-w-0 overflow-y-auto bg-background">
        <div className="mx-auto grid max-w-3xl gap-5 p-4 sm:p-8">
          <header className="flex items-center gap-3">
            <span className="shrink-0 [&_[data-slot=avatar]]:size-12">
              <RoomIcon room={space} />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="m-0 text-xl font-semibold wrap-anywhere">{space.name}</h1>
              <p className="text-sm text-muted-foreground">Rooms and subspaces</p>
            </div>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              title="Space settings"
              aria-label="Space settings"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen(!settingsOpen)}
            >
              <SettingsIcon />
            </Button>
          </header>
          {settings?.canEditChildren && (
            <div className="flex flex-wrap gap-2">
              <RoomCreation direct={false} parentSpaceId={space.id} onCreated={onCreated} />
              <SpaceCreation parentSpaceId={space.id} onCreated={onCreated} />
            </div>
          )}
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label="Filter rooms and subspaces"
              placeholder="Find a room or subspace"
              className="ps-9"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {directoryFailed && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 text-sm text-destructive"
            >
              Couldn’t load the full room list. Try again in a moment.
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setRequest({ ...request })}
              >
                Retry
              </Button>
            </div>
          )}
          {joinError && (
            <p role="alert" className="text-sm text-destructive">
              {joinError}
            </p>
          )}
          {visible.length > 0 && (
            <ul className="divide-y overflow-hidden rounded-xl border">
              {visible.map((room) => {
                const title =
                  room.joined?.name || room.name || room.canonical_alias || room.room_id;
                const isSpace = room.joined?.isSpace ?? room.room_type === "m.space";
                const Icon = isSpace ? Layers : Hash;
                const invited = invitedIds.includes(room.room_id);
                const unavailable =
                  !room.joined &&
                  !invited &&
                  (room.join_rule === "invite" || room.join_rule === "knock");
                return (
                  <li key={room.room_id} className="flex items-start gap-3 p-3 sm:p-4">
                    <span
                      aria-hidden
                      className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted"
                    >
                      {room.joined ? (
                        <RoomIcon room={room.joined} />
                      ) : (
                        <CustomEmoji
                          url={room.avatar_url ?? ""}
                          alt=""
                          fallback={<Icon className="size-4" />}
                        />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="font-medium wrap-anywhere">{title}</h2>
                      {room.topic && (
                        <RoomTopic
                          topic={room.topic}
                          className="line-clamp-2 text-muted-foreground"
                        />
                      )}
                      <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                        {isSpace ? "Subspace" : "Room"}
                        {room.num_joined_members > 0 && (
                          <>
                            <Users aria-hidden className="size-3" />
                            {room.num_joined_members.toLocaleString()} members
                          </>
                        )}
                      </p>
                    </div>
                    {unavailable ? (
                      <span className="self-center text-xs text-muted-foreground">
                        {room.join_rule === "knock" ? "Knock required" : "Invite only"}
                      </span>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`${room.joined ? "Open" : "Join"} ${title}`}
                        disabled={!!joining}
                        onClick={() => {
                          if (room.joined) onOpen(room.room_id, isSpace);
                          else void join(room);
                        }}
                      >
                        {joining === room.room_id ? "Joining…" : room.joined ? "Open" : "Join"}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {loading && (
            <p role="status" className="text-sm text-muted-foreground">
              Loading rooms…
            </p>
          )}
          {!loading && !directoryFailed && !visible.length && (
            <p className="text-sm text-muted-foreground">
              {query.trim()
                ? "No rooms match your search."
                : "No rooms are available in this space yet."}
            </p>
          )}
          {page?.next && !directoryFailed && (
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              disabled={loading}
              onClick={() => {
                if (page.next) setRequest({ from: page.next });
              }}
            >
              Load more rooms
            </Button>
          )}
        </div>
      </section>
    </Layout>
  );
}
