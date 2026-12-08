import { WidgetIcon } from "@/components/shared/widget-icon";
import { useEffect, useRef, useState } from "react";
import { Shield, X } from "lucide-react";
import type { RoomWidget } from "@messenger/bindings/client";
import { Switch } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { useMessengerSession } from "@/session-context";
import { connectWidget } from "@/lib/call/widget";
import { failure } from "@/lib/matrix";
import type { WidgetPermissions } from "@/lib/state/protocol";

const permissionOptions = [
  {
    key: "roomEvents",
    label: "Allow room widget events",
    description: "Read and send supported widget events in this room.",
  },
  {
    key: "roomMessages",
    label: "Allow room messages",
    description: "Read messages in this room and post notice replies as you.",
  },
] as const;

export interface WidgetTileProps {
  roomId: string;
  widget: RoomWidget;
  compact?: boolean;
  featured?: boolean;
  onFocus: () => void;
  onRemove?: (() => void) | undefined;
}

export function WidgetTile(props: WidgetTileProps) {
  const { client } = useMessengerSession();
  const { roomId, widget } = props;
  return (
    <WidgetTileContent
      key={JSON.stringify([client.store, roomId, widget.id, widget.url])}
      {...props}
    />
  );
}

function WidgetTileContent({
  roomId,
  widget,
  compact,
  featured,
  onFocus,
  onRemove,
}: WidgetTileProps) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const [access, setAccess] = useState<WidgetPermissions>();
  const [grant, setGrant] = useState<WidgetPermissions>({ roomEvents: false, roomMessages: false });
  const [loadingPermission, setLoadingPermission] = useState(true);
  const [error, setError] = useState("");
  const ref = useRef<HTMLIFrameElement>(null);
  const { id, url, waitForLoad, name } = widget;

  useEffect(() => {
    let active = true;
    void client
      .widgetPermission(roomId, id, url)
      .then((permission) => {
        if (active && permission !== undefined) {
          setAccess(permission);
          setGrant(permission);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoadingPermission(false);
      });
    return () => {
      active = false;
    };
  }, [client, roomId, id, url]);

  useEffect(() => {
    const frame = ref.current;
    if (!frame || access === undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    void connectWidget(client, roomId, { id, url, waitForLoad, name }, frame, access, signal).catch(
      (cause: unknown) => {
        if (!signal.aborted) setError(failure(cause));
      },
    );
    return () => controller.abort();
  }, [access, client, roomId, id, url, waitForLoad, name]);

  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-background">
      <div
        className={`flex min-w-0 items-center gap-1 bg-muted/50 pe-1 ${compact ? "flex-1" : "shrink-0 border-b"}`}
      >
        <Button
          type="button"
          variant="ghost"
          aria-label={
            featured ? `Return to grid from ${name || "widget"}` : `Focus ${name || "widget"}`
          }
          className={`min-w-0 flex-1 justify-start gap-1.5 rounded-none px-2 py-1 ${compact ? "h-full" : "h-auto"} ${featured ? "hover:bg-transparent dark:hover:bg-transparent" : ""}`}
          onClick={onFocus}
        >
          <WidgetIcon
            key={id + url + (widget.avatarUrl ?? "")}
            widget={widget}
            className="size-6"
            allowFavicon={access !== undefined}
          />
          <span className="truncate text-sm font-medium">{name || "Widget"}</span>
        </Button>
        {access !== undefined && !compact && !error && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Widget permissions"
            title="Widget permissions"
            onClick={() => setAccess(undefined)}
          >
            <Shield />
          </Button>
        )}
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${name || "widget"} from call`}
            onClick={onRemove}
          >
            <X />
          </Button>
        )}
      </div>
      {access !== undefined && (
        <iframe
          ref={ref}
          title={name || "Room widget"}
          className={`min-h-0 w-full flex-1 border-0 ${compact || error ? "hidden" : ""}`}
          sandbox="allow-scripts allow-same-origin allow-forms"
          allow="autoplay"
          referrerPolicy="no-referrer"
        />
      )}
      {!compact && !loadingPermission && (access === undefined || error) && (
        <div className="grid min-h-0 flex-1 place-items-center overflow-auto bg-muted/40 p-3">
          <div className="grid w-full max-w-sm gap-3 rounded-xl border bg-background p-3 shadow-sm">
            <div className="flex min-w-0 items-center gap-2.5">
              <WidgetIcon
                key={id + url + (widget.avatarUrl ?? "")}
                widget={widget}
                className="size-10"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{name || "Widget"}</p>
                <p className="truncate text-xs text-muted-foreground" title={url}>
                  {new URL(url).hostname}
                </p>
              </div>
            </div>
            {error ? (
              <>
                <span role="alert" className="text-xs text-destructive">
                  {error}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setError("");
                    setAccess(undefined);
                  }}
                >
                  Back
                </Button>
              </>
            ) : (
              <>
                <div className="divide-y overflow-hidden rounded-lg border bg-muted/40">
                  {permissionOptions.map(({ key, label, description }) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-3 px-2.5 py-2"
                    >
                      <span className="grid gap-0.5 text-xs">
                        <span className="font-medium">{label}</span>
                        <span className="text-muted-foreground">{description}</span>
                      </span>
                      <Switch
                        aria-label={label}
                        checked={grant[key]}
                        onCheckedChange={(checked) =>
                          setGrant((previous) => ({ ...previous, [key]: checked }))
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={grant.roomEvents && grant.roomMessages}
                    onClick={() => setGrant({ roomEvents: true, roomMessages: true })}
                  >
                    Allow all
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="flex-1"
                    onClick={() => {
                      void client.widgetPermission(roomId, id, url, grant).catch(() => undefined);
                      setAccess(grant);
                    }}
                  >
                    Load widget
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
