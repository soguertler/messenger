import { CircleAlert, ListVideo, LoaderCircle, Play, Plus, Users, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { connectRoom, type RoomConnection, type RoomState } from "./matrix";
import { MediaPlayer } from "./player";
import { parseSource } from "./playback";
import { previewFor, useVideoPreviews } from "./previews";
import { Queue } from "./queue";
import { ViewerIcon } from "./viewer-icon";
import type { QueueUpdate } from "./room-activity";
import "./style.css";

type Action = "queue" | "playback";

function WatchTogether({ room }: { room: RoomConnection }) {
  const [roomState, setRoomState] = useState<RoomState>({
    playback: undefined,
    queue: [],
    viewers: [],
    avatarUrls: new Map(),
  });
  const { playback: snapshot, queue, viewers, avatarUrls } = roomState;
  const [connection, setConnection] = useState<"connecting" | "slow" | "ready" | "failed">(
    "connecting",
  );
  const endedPlayback = useRef<string>(undefined);
  const [input, setInput] = useState("");
  const [queueOpen, setQueueOpen] = useState(true);
  const [volume, setVolume] = useState(0.75);
  const [muted, setMuted] = useState(false);
  const activeActions = useRef(new Set<Action>());
  const [pending, setPending] = useState<ReadonlySet<Action>>(() => new Set());
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const unsubscribe = room.subscribe(setRoomState);
    const timeout = window.setTimeout(() => {
      setConnection("slow");
    }, 15_000);
    void room.loaded.then(
      () => {
        if (!active) return;
        window.clearTimeout(timeout);
        setError("");
        setConnection("ready");
      },
      (cause: unknown) => {
        if (!active) return;
        window.clearTimeout(timeout);
        setConnection("failed");
        setError(cause instanceof Error ? cause.message : "The Matrix connection failed.");
      },
    );
    return () => {
      active = false;
      window.clearTimeout(timeout);
      unsubscribe();
    };
  }, [room]);

  async function change(kind: Action, action: () => Promise<unknown>, message: string) {
    if (activeActions.current.has(kind)) return false;
    activeActions.current.add(kind);
    setPending(new Set(activeActions.current));
    setError("");
    try {
      await action();
      return true;
    } catch {
      setError(message);
      return false;
    } finally {
      activeActions.current.delete(kind);
      setPending(new Set(activeActions.current));
    }
  }

  function send(
    source: string,
    playing: boolean,
    position: number,
    itemId?: string,
    rate?: number,
  ) {
    return change(
      "playback",
      () =>
        room.send({ source, playing, position, ...(itemId && { itemId }), ...(rate && { rate }) }),
      "Playback could not be shared. Check your room permissions and try again.",
    );
  }

  async function select(source: string, itemId: string) {
    const current = snapshot?.itemId === itemId ? snapshot : undefined;
    const finished = current?.eventId === endedPlayback.current;
    if (current?.playing && !finished) return;
    await send(source, true, finished ? 0 : (current?.position ?? 0), itemId, current?.rate);
  }

  function updateQueue(update: QueueUpdate) {
    return change("queue", () => room.updateQueue(update), "The queue could not be updated.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const source = parseSource(input.trim());
    if (!source) {
      setError("Enter a YouTube link or a direct HTTPS media URL.");
      return;
    }
    const idleAt = endedPlayback.current ?? null;
    await change(
      "queue",
      async () => {
        const itemId = await room.updateQueue({ action: "add", url: source, placement: "top" });
        setInput((value) => (value === input ? "" : value));
        await change(
          "playback",
          async () => {
            await room.send({ source, itemId, playing: true, position: 0 }, idleAt);
          },
          "The media was added, but playback could not start.",
        );
      },
      "The media could not be added to the queue.",
    );
  }

  const source = snapshot?.source;
  const previews = useVideoPreviews([
    ...queue.map((item) => item.url),
    ...(source ? [source] : []),
  ]);
  const currentPreview = source ? previewFor(previews, source) : undefined;
  const enteredUrl = parseSource(input.trim());
  const search = enteredUrl ? "" : input.trim().toLocaleLowerCase();
  const disabled = connection !== "ready";
  const showQueue = queueOpen && !disabled;
  const queuePending = pending.has("queue");
  const playbackPending = pending.has("playback");

  return (
    <main aria-label="PoryZwatch">
      {!disabled && error && <p role="alert">{error}</p>}
      <div className={showQueue ? "watch-layout" : "watch-layout queue-collapsed"}>
        <div className="playback-column">
          <section className="now-playing" aria-label="Room playback">
            {disabled ? (
              <div className="connection-state" role={connection === "failed" ? "alert" : "status"}>
                <span className="connection-icon">
                  {connection === "failed" ? (
                    <CircleAlert aria-hidden="true" />
                  ) : (
                    <LoaderCircle aria-hidden="true" className="connection-spinner" />
                  )}
                </span>
                <h2>
                  {connection === "failed" ? "Couldn’t connect to Matrix" : "Connecting to Matrix"}
                </h2>
                {connection === "failed" && <p>{error}</p>}
                {connection === "slow" && (
                  <p>
                    Still waiting for the room. If this continues, check widget access or reopen
                    PoryZwatch.
                  </p>
                )}
              </div>
            ) : source && snapshot ? (
              <>
                <h2 className="source" title={source}>
                  {currentPreview?.title ?? source}
                </h2>
                <MediaPlayer
                  key={source}
                  state={snapshot}
                  pending={disabled || playbackPending}
                  volume={volume}
                  setVolume={setVolume}
                  muted={muted}
                  setMuted={setMuted}
                  onEnded={() => {
                    endedPlayback.current = snapshot.eventId;
                  }}
                  onPlayback={(playing, position, rate = snapshot.rate) =>
                    send(source, playing, position, snapshot.itemId, rate)
                  }
                />
              </>
            ) : (
              <div className="empty">
                <Play aria-hidden="true" />
                <h2>Nothing playing yet</h2>
                <p>Add a link to the queue to watch together.</p>
              </div>
            )}
          </section>
          <footer className="viewer-row" hidden={disabled}>
            {connection === "ready" && (
              <>
                <Users aria-hidden="true" />
                <ul className="viewers" aria-label="In the widget">
                  {viewers.map((viewer) => (
                    <li key={viewer.userId} aria-label={viewer.name} title={viewer.name}>
                      <ViewerIcon
                        viewer={viewer}
                        avatarUrl={avatarUrls.get(viewer.userId)}
                        loadAvatar={room.memberAvatar}
                      />
                    </li>
                  ))}
                </ul>
                <span>{viewers.length} watching</span>
              </>
            )}
            <button
              type="button"
              className="secondary icon-button queue-toggle"
              aria-label={queueOpen ? "Hide queue" : "Show queue"}
              title={queueOpen ? "Hide queue" : "Show queue"}
              aria-expanded={queueOpen}
              aria-controls="media-queue"
              onClick={() => setQueueOpen((open) => !open)}
            >
              <ListVideo aria-hidden="true" />
            </button>
          </footer>
        </div>
        <Queue
          open={showQueue}
          items={queue}
          previews={previews}
          search={search}
          avatarUrls={avatarUrls}
          loadAvatar={room.memberAvatar}
          currentId={snapshot?.itemId}
          disabled={disabled}
          queuePending={queuePending}
          playbackPending={playbackPending}
          onSelect={(item) => void select(item.url, item.id)}
          onUpdate={(update) => void updateQueue(update)}
        >
          <form className="share" onSubmit={(event) => void submit(event)}>
            <input
              type="text"
              inputMode="url"
              aria-label="Media URL or queue search"
              placeholder="Paste a URL or search"
              required
              maxLength={4096}
              value={input}
              onChange={(event) => setInput(event.currentTarget.value)}
            />
            {search ? (
              <button
                type="button"
                className="icon-button secondary"
                aria-label="Clear search"
                title="Clear search"
                onClick={() => setInput("")}
              >
                <X aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                className="icon-button add-button"
                disabled={disabled || !enteredUrl}
                aria-disabled={queuePending || undefined}
                aria-label="Add to queue"
                title="Add to queue"
              >
                <Plus aria-hidden="true" />
              </button>
            )}
          </form>
        </Queue>
      </div>
    </main>
  );
}

const room = connectRoom();
const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    room ? (
      <WatchTogether room={room} />
    ) : (
      <main>
        <h1>PoryZwatch</h1>
        <p>Open this widget in a Matrix room to share playback.</p>
      </main>
    ),
  );
}
