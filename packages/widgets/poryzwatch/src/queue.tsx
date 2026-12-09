import { ArrowDown, ArrowUp, Check, Copy, ExternalLink, ListVideo, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { previewFor, type VideoPreview } from "./previews";
import type { RoomConnection, RoomState } from "./matrix";
import type { QueueItem, QueueUpdate } from "./room-activity";
import { ViewerIcon } from "./viewer-icon";

interface QueueProps {
  items: QueueItem[];
  open: boolean;
  previews: ReadonlyMap<string, VideoPreview>;
  currentId: string | undefined;
  disabled: boolean;
  queuePending: boolean;
  playbackPending: boolean;
  search: string;
  children: ReactNode;
  avatarUrls: RoomState["avatarUrls"];
  loadAvatar: RoomConnection["memberAvatar"];
  onSelect: (item: QueueItem) => void;
  onUpdate: (update: QueueUpdate) => void;
}

function copySelectedText(value: string) {
  const active = document.activeElement;
  const field = document.createElement("textarea");
  field.value = value;
  field.readOnly = true;
  field.tabIndex = -1;
  field.className = "visually-hidden";
  document.body.append(field);
  try {
    field.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (active instanceof HTMLElement) active.focus({ preventScroll: true });
  }
}

export function Queue({
  items,
  open,
  previews,
  currentId,
  disabled,
  queuePending,
  playbackPending,
  search,
  children,
  avatarUrls,
  loadAvatar,
  onSelect,
  onUpdate,
}: QueueProps) {
  const [copyResult, setCopyResult] = useState<{ itemId: string; success: boolean }>();

  async function copyLink(item: QueueItem) {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopyResult({ itemId: item.id, success: true });
    } catch {
      setCopyResult({ itemId: item.id, success: copySelectedText(item.url) });
    }
  }

  function move(itemId: string, before: string | null) {
    onUpdate({ action: "move", itemId, before });
  }

  const visible = items
    .map((item, index) => ({ item, index, preview: previewFor(previews, item.url) }))
    .filter(({ item, preview }) =>
      `${preview?.title ?? ""} ${item.url} ${item.addedBy.name}`
        .toLocaleLowerCase()
        .includes(search),
    );

  return (
    <section
      id="media-queue"
      className="queue"
      hidden={!open}
      aria-label="Queue"
      aria-busy={queuePending || undefined}
    >
      <div className="queue-heading">
        <h2>
          Queue <span>{items.length}</span>
        </h2>
      </div>
      <div className="queue-content">
        {children}
        {items.length === 0 ? (
          <div className="queue-empty">
            <strong>The queue is empty</strong>
            <p>Paste a media URL to add it.</p>
          </div>
        ) : visible.length === 0 ? (
          <p className="queue-empty">No matching media.</p>
        ) : (
          <ol>
            {visible.map(({ item, index, preview }) => (
              <li key={item.id} className={currentId === item.id ? "queue-current" : undefined}>
                <button
                  className="queue-item"
                  disabled={disabled}
                  aria-disabled={playbackPending || undefined}
                  aria-current={currentId === item.id ? "true" : undefined}
                  onClick={() => onSelect(item)}
                >
                  <span className="queue-thumbnail">
                    <ListVideo aria-hidden="true" />
                    {preview?.thumbnail && (
                      <img
                        src={preview.thumbnail}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={(event) => {
                          event.currentTarget.hidden = true;
                        }}
                      />
                    )}
                  </span>
                  <span className="queue-description">
                    <span className="queue-url" title={item.url}>
                      {preview?.title ?? item.url}
                    </span>
                    <small>
                      <ViewerIcon
                        viewer={item.addedBy}
                        avatarUrl={avatarUrls.get(item.addedBy.userId)}
                        loadAvatar={loadAvatar}
                      />
                      <span>{item.addedBy.name}</span>
                    </small>
                  </span>
                </button>
                <div className="queue-actions">
                  <button
                    aria-label={`Move ${item.url} up`}
                    disabled={disabled || index === 0}
                    aria-disabled={queuePending || undefined}
                    onClick={() => move(item.id, items[index - 1]?.id ?? null)}
                  >
                    <ArrowUp aria-hidden="true" />
                  </button>
                  <button
                    aria-label={`Move ${item.url} down`}
                    disabled={disabled || index === items.length - 1}
                    aria-disabled={queuePending || undefined}
                    onClick={() => move(item.id, items[index + 2]?.id ?? null)}
                  >
                    <ArrowDown aria-hidden="true" />
                  </button>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open link for ${preview?.title ?? item.url}`}
                    title="Open link in a new tab"
                  >
                    <ExternalLink aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    aria-label={`Copy link for ${preview?.title ?? item.url}`}
                    title="Copy link"
                    onClick={() => void copyLink(item)}
                  >
                    {copyResult?.itemId === item.id && copyResult.success ? (
                      <Check aria-hidden="true" />
                    ) : (
                      <Copy aria-hidden="true" />
                    )}
                  </button>
                  <button
                    aria-label={`Remove ${item.url}`}
                    disabled={disabled}
                    aria-disabled={queuePending || undefined}
                    onClick={() => onUpdate({ action: "remove", itemId: item.id })}
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
        {copyResult && (
          <p role="status" className={copyResult.success ? "visually-hidden" : "queue-copy-error"}>
            {copyResult.success ? "Link copied." : "The link could not be copied."}
          </p>
        )}
      </div>
    </section>
  );
}
