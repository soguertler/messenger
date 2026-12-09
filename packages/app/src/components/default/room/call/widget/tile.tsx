import { WidgetIcon } from "@/components/shared/widget-icon";
import { useEffect, useId, useRef, useState } from "react";
import { Shield, X } from "lucide-react";
import type { RoomWidget } from "@messenger/bindings/client";
import { Switch } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { useMessengerSession } from "@/session-context";
import { connectWidget } from "@/lib/call/widget";
import { failure } from "@/lib/matrix";
import type { WidgetPermissions } from "@/lib/state/protocol";
import {
  requestedWidgetPermissions,
  type WidgetCapabilityReport,
} from "@/lib/call/widget-permissions";

const permissionOptions = [
  {
    key: "roomEvents",
    label: "Allow room widget events",
    title: "Widget events",
    description: "Read and post app data. See the room name and member profiles.",
  },
  {
    key: "roomMessages",
    label: "Allow room messages",
    title: "Room messages",
    description: "Read supported chat messages and post notice replies under your name.",
  },
  {
    key: "media",
    label: "Allow Matrix files",
    title: "Matrix files",
    description:
      "Upload and fetch up to 10 MiB per file. Known media links can include files outside this room. Messenger does not add encryption to uploads.",
  },
  {
    key: "deviceMessages",
    label: "Allow device messaging",
    title: "Device messaging",
    description:
      "Exchange supported connection signals with devices, including devices outside this room.",
  },
  {
    key: "roomPermissions",
    label: "Allow room permission changes",
    title: "Room permission changes",
    description:
      "Read and change who can post, edit settings, or moderate, using your Matrix privileges.",
  },
  {
    key: "identity",
    label: "Allow identity verification",
    title: "Identity verification",
    description:
      "Share a temporary Matrix identity token. The widget can use it to identify you to external services.",
  },
  {
    key: "rtc",
    label: "Allow real-time connections",
    title: "Real-time connections",
    description:
      "Use relay credentials and publish connection status for collaboration. Messenger limits status updates to supported apps in this room.",
  },
] as const;

const noPermissions: WidgetPermissions = {
  roomEvents: false,
  roomMessages: false,
  media: false,
  deviceMessages: false,
  roomPermissions: false,
  identity: false,
  rtc: false,
};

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
  const [grant, setGrant] = useState<WidgetPermissions>(noPermissions);
  const [loadingPermission, setLoadingPermission] = useState(true);
  const [capabilities, setCapabilities] = useState<WidgetCapabilityReport>();
  const [writerId] = useState(() => crypto.randomUUID());
  const revision = useRef(0);
  const [saving, setSaving] = useState(false);
  const discovering = useRef(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLIFrameElement>(null);
  const permissionId = useId();
  const { id, url, waitForLoad, name } = widget;
  const channelName = JSON.stringify(["messenger.widgetPermission", client.store, roomId, id, url]);
  const requested = requestedWidgetPermissions(capabilities?.requested ?? []);
  const options = permissionOptions.filter(({ key }) => requested.has(key));
  const capabilityList = capabilities
    ? [...capabilities.requested, ...capabilities.additional]
    : [];

  useEffect(() => {
    let active = true;
    const channel = new BroadcastChannel(channelName);
    channel.onmessage = (event) => {
      if (event.data === writerId) return;
      revision.current++;
      active = false;
      setAccess(undefined);
      setGrant(noPermissions);
      setLoadingPermission(false);
    };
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
      revision.current++;
      channel.close();
    };
  }, [client, roomId, id, url, channelName, writerId]);

  useEffect(() => {
    const frame = ref.current;
    if (!frame || access === undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    void connectWidget(
      client,
      roomId,
      { id, url, waitForLoad, name },
      frame,
      access,
      signal,
      (report) => {
        setCapabilities(report);
        if (discovering.current) {
          discovering.current = false;
          if (report.requested.length > 0) setAccess(undefined);
        }
      },
    ).catch((cause: unknown) => {
      if (!signal.aborted) setError(failure(cause));
    });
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
            title={
              capabilityList.some((capability) => !capabilities?.approved.includes(capability))
                ? "Review ungranted permissions"
                : "Widget permissions"
            }
            onClick={() => {
              discovering.current = false;
              setAccess(undefined);
            }}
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
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          allow="autoplay; clipboard-write; fullscreen"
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
                {options.length > 0 && (
                  <div
                    role="group"
                    aria-label="Widget permissions"
                    className="divide-y overflow-hidden rounded-lg border bg-muted/40"
                  >
                    {options.map(({ key, title, label, description }) => (
                      <div key={key} className="flex items-start gap-3 px-2.5 py-2">
                        <details className="min-w-0 flex-1 text-xs">
                          <summary className="cursor-pointer py-0.5 font-medium">{title}</summary>
                          <p id={`${permissionId}-${key}`} className="mt-1 text-muted-foreground">
                            {description}
                          </p>
                        </details>
                        <Switch
                          aria-label={label}
                          aria-describedby={`${permissionId}-${key}`}
                          checked={grant[key]}
                          onCheckedChange={(checked) =>
                            setGrant((previous) => ({ ...previous, [key]: checked }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
                {capabilities && capabilityList.length > 0 && (
                  <details className="rounded-lg border px-2.5 py-2 text-xs">
                    <summary className="cursor-pointer font-medium">
                      Requested permissions ({capabilityList.length})
                    </summary>
                    <ul className="mt-1.5 grid max-h-32 list-disc gap-1 overflow-y-auto pe-1 ps-4 text-muted-foreground">
                      {capabilityList.map((capability) => (
                        <li key={capability} className="wrap-anywhere">
                          <span className="block">{capability}</span>
                          <span className="block text-xs">
                            {capabilities.approved.includes(capability) ? "Granted" : "Not granted"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <div className="flex gap-2">
                  {options.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={options.every(({ key }) => grant[key])}
                      onClick={() => {
                        const next = { ...noPermissions };
                        for (const { key } of options) next[key] = true;
                        setGrant(next);
                      }}
                    >
                      Allow all
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    className="flex-1"
                    disabled={saving}
                    onClick={async () => {
                      const next = { ...noPermissions };
                      for (const { key } of options) next[key] = grant[key];
                      discovering.current = capabilities === undefined;
                      const version = revision.current;
                      setSaving(true);
                      try {
                        await client.widgetPermission(roomId, id, url, next);
                        const channel = new BroadcastChannel(channelName);
                        channel.postMessage(writerId);
                        channel.close();
                        if (revision.current !== version) return;
                        setGrant(next);
                        setAccess(next);
                      } catch (cause) {
                        setError("Could not save widget permissions. " + failure(cause));
                      } finally {
                        setSaving(false);
                      }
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
