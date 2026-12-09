import { useContext, useEffect, useState } from "react";
import { Compass, Layers, Search, Users } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { useMessengerSession } from "@/session-context";
import { CustomEmoji } from "@/components/shared/custom-emoji";
import { failure, type MatrixClient } from "@/lib/matrix";
import { RoomTopic } from "@/components/shared/room-topic";
import { MatrixLinkContext } from "@/components/shared/text/links";

export interface ExploreSpacesProps {
  joinedSpaceIds: readonly string[];
  onSelect: (id: string) => void;
}

type Directory = Awaited<ReturnType<MatrixClient["publicSpaces"]>>;

export function ExploreSpaces(props: ExploreSpacesProps) {
  const { Button } = useMessengerComponents();
  const openLink = useContext(MatrixLinkContext);
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            size="icon-lg"
            variant="ghost"
            title="Explore spaces"
            aria-label="Explore spaces"
          >
            <Compass className="size-5" />
          </Button>
        }
      />
      <DialogContent className="max-h-[90dvh] grid-rows-[auto_auto_minmax(0,1fr)] sm:max-w-2xl">
        <DialogTitle>Explore spaces</DialogTitle>
        <DialogDescription>
          Find public Matrix spaces on your homeserver or another server.
        </DialogDescription>
        {open && (
          <MatrixLinkContext.Provider
            value={
              openLink &&
              ((target) => {
                setOpen(false);
                openLink(target);
              })
            }
          >
            <DirectoryResults
              {...props}
              onSelect={(id) => {
                props.onSelect(id);
                setOpen(false);
              }}
            />
          </MatrixLinkContext.Provider>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DirectoryResults({ joinedSpaceIds, onSelect }: ExploreSpacesProps) {
  const { Button, Input } = useMessengerComponents();
  const { client } = useMessengerSession();
  const [request, setRequest] = useState<{ server: string; query: string; cursor?: string }>({
    server: "",
    query: "",
  });
  const [directory, setDirectory] = useState<Directory>();
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void client
      .publicSpaces(request.server, request.query, request.cursor)
      .then((page) => {
        if (!active) return;
        setDirectory((previous) => ({
          spaces:
            request.cursor && previous
              ? [
                  ...new Map(
                    [...previous.spaces, ...page.spaces].map((space) => [space.room_id, space]),
                  ).values(),
                ]
              : page.spaces,
          next: page.next === request.cursor ? null : page.next,
        }));
      })
      .catch((cause) => {
        if (active) setError(failure(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, request]);

  async function join(id: string) {
    if (joinedSpaceIds.includes(id)) {
      onSelect(id);
      return;
    }
    setJoining(id);
    setError("");
    try {
      onSelect(await client.joinSpace(id, request.server));
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setJoining("");
    }
  }

  return (
    <div className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-4">
      <form
        className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const server = fields.get("server");
          const query = fields.get("query");
          if (typeof server !== "string" || typeof query !== "string") return;
          setDirectory(undefined);
          setRequest({
            server: server.trim(),
            query: query.trim(),
          });
        }}
      >
        <label className="col-span-2 sm:col-span-1">
          Search spaces
          <Input type="search" name="query" placeholder="Name, topic or address" />
        </label>
        <label>
          Server
          <Input name="server" placeholder="Your homeserver" />
        </label>
        <Button type="submit" disabled={!!joining}>
          <Search /> Search
        </Button>
      </form>
      <div className="grid max-h-[55dvh] content-start gap-2 overflow-y-auto pe-1">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {loading && (
          <p role="status" className="py-2 text-muted-foreground">
            Searching spaces…
          </p>
        )}
        {!loading && !error && !directory?.spaces.length && (
          <p className="py-6 text-center text-muted-foreground">No public spaces found.</p>
        )}
        {directory?.spaces.map((space) => {
          const title = space.name || space.canonical_alias || space.room_id;
          return (
            <article key={space.room_id} className="flex items-start gap-3 rounded-lg border p-3">
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-muted"
              >
                <CustomEmoji
                  url={space.avatar_url ?? ""}
                  alt=""
                  fallback={<Layers className="size-4" />}
                />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-medium wrap-anywhere">{title}</h3>
                {space.canonical_alias && space.canonical_alias !== title && (
                  <p className="truncate text-xs text-muted-foreground">{space.canonical_alias}</p>
                )}
                {space.topic && (
                  <RoomTopic
                    topic={space.topic}
                    className="mt-1 line-clamp-2 text-muted-foreground"
                  />
                )}
                <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                  <Users className="size-3" aria-hidden />
                  {space.num_joined_members.toLocaleString()} members
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`${joinedSpaceIds.includes(space.room_id) ? "Open" : "Join"} ${title}`}
                disabled={!!joining}
                onClick={() => void join(space.room_id)}
              >
                {joining === space.room_id
                  ? "Joining…"
                  : joinedSpaceIds.includes(space.room_id)
                    ? "Open"
                    : "Join"}
              </Button>
            </article>
          );
        })}
        {directory?.next && (
          <Button
            type="button"
            variant="ghost"
            disabled={loading || !!joining}
            onClick={() => {
              if (directory.next) setRequest({ ...request, cursor: directory.next });
            }}
          >
            Load more
          </Button>
        )}
      </div>
    </div>
  );
}
