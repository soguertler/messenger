import { WidgetIcon } from "@/components/shared/widget-icon";
import { useEffect, useRef, useState } from "react";
import { Check, Shield, X } from "lucide-react";
import type { RoomWidget } from "@messenger/bindings/client";
import { useMessengerComponents } from "@/globals";
import { useMessengerSession } from "@/session-context";
import { connectWidget } from "@/lib/call/widget";
import { failure } from "@/lib/matrix";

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
  const [access, setAccess] = useState<boolean>();
  const [grant, setGrant] = useState(false);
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
                <Button
                  type="button"
                  variant="outline"
                  role="switch"
                  aria-checked={grant}
                  aria-label="Allow room widget events"
                  onClick={() => setGrant(!grant)}
                  className="h-auto w-full justify-between gap-2 rounded-lg px-2.5 py-2 text-left whitespace-normal"
                >
                  <span className="grid min-w-0">
                    <span className="text-xs font-medium">Allow room widget events</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      This widget can read and send supported events in this room.
                    </span>
                  </span>
                  <span
                    className={`grid size-5 shrink-0 place-items-center rounded border-2 ${grant ? "border-primary bg-primary text-primary-foreground" : "border-foreground/55 bg-background"}`}
                  >
                    {grant && <Check aria-hidden className="size-3.5" />}
                  </span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    void client.widgetPermission(roomId, id, url, grant).catch(() => undefined);
                    setAccess(grant);
                  }}
                >
                  Load widget
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
