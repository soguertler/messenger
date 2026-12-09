import { messageSearchTerm, messageSnippet } from "@/lib/message-search";
import { applyMessageEdits } from "@/lib/message-edits";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { useMessengerSession } from "@/session-context";
import type { Room } from "@/lib/types";
import type { CachedMessageMatch } from "@/lib/state/protocol";

export interface GlobalSearchProps {
  rooms: readonly Room[];
  openRoom: (room: Room, eventId?: string) => void;
}

export function GlobalSearch({ rooms, openRoom }: GlobalSearchProps) {
  const { client } = useMessengerSession();
  const { Button, Input, RoomIcon } = useMessengerComponents();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [result, setResult] = useState<{
    query: string;
    messages: CachedMessageMatch[];
    failed?: boolean;
  }>();
  const [remote, setRemote] = useState<typeof result>();
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const term = messageSearchTerm(query);
  const ordered = [...rooms].sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0));
  const destinations = term
    ? ordered
        .map((room) => {
          const name = room.name.toLowerCase();
          return {
            room,
            score:
              name === term
                ? 3
                : name.startsWith(term)
                  ? 2
                  : name.includes(term) || room.id.toLowerCase().includes(term)
                    ? 1
                    : 0,
          };
        })
        .filter(({ score }) => score)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map(({ room }) => room)
    : ordered.filter((room) => !room.isSpace).slice(0, 5);
  const roomsById = new Map(rooms.map((room) => [room.id, room]));
  const searching = term.length >= 2 && (result?.query !== term || remote?.query !== term);
  const localMatches = result?.query === term ? result.messages : [];
  const serverMatches = remote?.query === term ? remote.messages : [];
  const byId = new Map(
    [...serverMatches, ...localMatches].map((hit) => [
      JSON.stringify([hit.roomId, hit.eventId]),
      hit,
    ]),
  );
  const messages = [...byId.values()]
    .filter((hit) => roomsById.has(hit.roomId))
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 30);
  const count = destinations.length + messages.length;
  const selected = Math.min(active, Math.max(0, count - 1));
  const selectedMessage = messages[selected - destinations.length];
  const selectionLabel =
    destinations[selected]?.name ??
    (selectedMessage
      ? `${roomsById.get(selectedMessage.roomId)?.name}: ${selectedMessage.before}${selectedMessage.match}${selectedMessage.after}`
      : "");

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "k" ||
        event.defaultPrevented ||
        document.querySelector('[role="dialog"][data-open]')
      )
        return;
      event.preventDefault();
      previousFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, []);

  useEffect(() => {
    if (!open || term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void client.searchMessages(term, controller.signal).then(
        (messages) => {
          if (!controller.signal.aborted) setResult({ query: term, messages });
        },
        () => {
          if (!controller.signal.aborted) setResult({ query: term, messages: [], failed: true });
        },
      );
    }, 180);
    const serverTimer = setTimeout(() => {
      void client.searchHomeserverMessages(term, controller.signal).then(
        (events) => {
          if (controller.signal.aborted) return;
          const roomIds = new Map(events.map((event) => [event.event_id, event.room_id]));
          const matches = applyMessageEdits(events).flatMap((event) => {
            const roomId = roomIds.get(event.event_id);
            const snippet = roomId && messageSnippet(roomId, event, term, true);
            return snippet ? [snippet] : [];
          });
          setRemote({ query: term, messages: matches });
        },
        () => {
          if (!controller.signal.aborted) setRemote({ query: term, messages: [], failed: true });
        },
      );
    }, 350);
    return () => {
      clearTimeout(timer);
      clearTimeout(serverTimer);
      controller.abort();
    };
  }, [client, open, term]);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) {
      setQuery("");
      setActive(0);
      setResult(undefined);
      setRemote(undefined);
    }
  }

  function choose(index: number) {
    const destination = destinations[index];
    const message = messages[index - destinations.length];
    const room = destination ?? (message && roomsById.get(message.roomId));
    if (!room) return;
    changeOpen(false);
    openRoom(room, message?.eventId);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        render={
          <Button
            ref={trigger}
            type="button"
            variant="outline"
            className="w-full shrink-0 justify-start gap-2"
            onClick={() => {
              previousFocus.current = trigger.current;
            }}
          />
        }
      >
        <Search aria-hidden /> Search
        <kbd aria-hidden className="ms-auto text-xs text-muted-foreground">
          ⌘/Ctrl K
        </kbd>
      </DialogTrigger>
      <DialogContent
        className="gap-3 sm:max-w-lg"
        initialFocus={input}
        finalFocus={() =>
          previousFocus.current?.isConnected ? previousFocus.current : trigger.current
        }
      >
        <DialogTitle>Search</DialogTitle>
        <Input
          ref={input}
          aria-label="Search rooms and messages"
          placeholder="Search rooms and messages"
          value={query}
          maxLength={120}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            results.current?.scrollTo(0, 0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !count) return;
            if (event.key === "Enter") {
              event.preventDefault();
              choose(selected);
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const index = (selected + (event.key === "ArrowDown" ? 1 : count - 1)) % count;
              setActive(index);
              results.current
                ?.querySelector(`[data-search-index="${index}"]`)
                ?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
        <span role="status" className="sr-only">
          {selectionLabel}
        </span>
        <div
          ref={results}
          className="max-h-[min(60dvh,26rem)] min-w-0 space-y-3 overflow-y-auto overscroll-contain"
        >
          {destinations.length > 0 && (
            <section aria-label={term ? "Rooms and spaces" : "Recent rooms"}>
              <h3 className="mb-1 px-2 text-xs font-medium text-muted-foreground">
                {term ? "Rooms and spaces" : "Recent rooms"}
              </h3>
              {destinations.map((room, index) => (
                <button
                  type="button"
                  key={room.id}
                  data-search-index={index}
                  data-active={index === selected}
                  className="flex w-full min-w-0 items-center gap-2 rounded-md p-2 text-start hover:bg-accent focus-visible:outline-ring data-[active=true]:bg-accent"
                  onClick={() => choose(index)}
                >
                  <RoomIcon room={room} />
                  <span className="truncate">{room.name}</span>
                </button>
              ))}
            </section>
          )}
          {term.length >= 2 && (
            <section aria-label="Messages">
              <h3 className="mb-1 px-2 text-xs font-medium text-muted-foreground">Messages</h3>
              {messages.map((message, offset) => {
                const index = destinations.length + offset;
                return (
                  <button
                    type="button"
                    key={JSON.stringify([message.roomId, message.eventId])}
                    data-search-index={index}
                    data-active={index === selected}
                    className="grid w-full min-w-0 gap-1 rounded-md p-2 text-start hover:bg-accent focus-visible:outline-ring data-[active=true]:bg-accent"
                    onClick={() => choose(index)}
                  >
                    <span className="flex min-w-0 items-baseline justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate font-medium">
                        {roomsById.get(message.roomId)?.name}
                      </span>
                      <span className="shrink-0">
                        {new Date(message.timestamp).toLocaleDateString()}
                      </span>
                    </span>
                    <span className="line-clamp-2 wrap-anywhere">
                      {message.before}
                      <mark className="rounded-sm bg-primary/15 text-foreground">
                        {message.match}
                      </mark>
                      {message.after}
                    </span>
                  </button>
                );
              })}
              <div
                role="status"
                className={
                  messages.length && !remote?.failed
                    ? "sr-only"
                    : "px-2 py-2 text-sm text-muted-foreground"
                }
              >
                {searching
                  ? "Searching messages…"
                  : remote?.query === term && remote.failed
                    ? messages.length
                      ? "Showing cached messages. Homeserver search unavailable."
                      : "No cached matches. Homeserver search unavailable."
                    : messages.length
                      ? `${messages.length} message results`
                      : "No matching messages."}
              </div>
            </section>
          )}
          {!count && term.length < 2 && (
            <p role="status" className="px-2 py-2 text-sm text-muted-foreground">
              {term ? "No matching rooms." : "No recent rooms."}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
