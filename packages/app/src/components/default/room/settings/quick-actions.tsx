import { useMessengerSession } from "@/session-context";
import { useEffect, useId, useState } from "react";
import { Switch } from "@messenger/shadcn/ui";
import { Check, Globe, Link, Star } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";
import { roomPermalink } from "@/lib/matrix-room-link";
import type { SettingsEditorProps } from "@/components/default/room/settings";

export function QuickActions({ room, settings, updateSettings }: SettingsEditorProps) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const favourite = settings.priority === "favourite";

  async function toggleFavourite() {
    setSaving(true);
    setError("");
    const priority = favourite ? "normal" : "favourite";
    try {
      await client.setRoomPriority(room.id, priority);
      updateSettings({ priority });
    } catch (e) {
      setError(failure(e));
    } finally {
      setSaving(false);
    }
  }
  async function copyLink() {
    setError("");
    try {
      await navigator.clipboard.writeText(roomPermalink(settings.alias || room.id));
      setCopied(true);
    } catch (e) {
      setError(failure(e));
    }
  }
  return (
    <div className="grid gap-1 border-b border-border pb-3">
      <Button
        variant="ghost"
        className="h-10 justify-start"
        role="switch"
        aria-checked={favourite}
        disabled={saving}
        onClick={toggleFavourite}
      >
        <Star />
        Favourite
        <span
          aria-hidden
          className={`ml-auto flex w-8 rounded-full p-0.5 ${favourite ? "justify-end bg-primary" : "bg-muted-foreground"}`}
        >
          <span className="size-3 rounded-full bg-background" />
        </span>
      </Button>
      <Button variant="ghost" className="h-10 justify-start" onClick={copyLink}>
        {copied ? <Check /> : <Link />}
        {copied ? "Link copied" : "Copy link"}
      </Button>
      <RoomPacksSwitch key={room.id} roomId={room.id} />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function RoomPacksSwitch({ roomId }: { roomId: string }) {
  const { client } = useMessengerSession();
  const labelId = useId();
  const [sharing, setSharing] = useState<{ available: boolean; enabled: boolean }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void client.roomMediaPackSharing(roomId).then(
      (value) => {
        if (active) setSharing(value);
      },
      (cause: unknown) => {
        if (active) setError(failure(cause));
      },
    );
    return () => {
      active = false;
    };
  }, [client, roomId]);

  async function change(enabled: boolean) {
    setSaving(true);
    setError("");
    try {
      setSharing(await client.enableRoomMediaPacks(roomId, enabled));
    } catch (cause) {
      setError(failure(cause));
      const current = await client.roomMediaPackSharing(roomId).catch(() => undefined);
      if (current) setSharing(current);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="flex min-h-10 items-center gap-2 px-2.5 text-sm font-medium">
        <Globe className="size-4 shrink-0" aria-hidden />
        <span id={labelId} className="min-w-0 flex-1">
          Use room packs everywhere
        </span>
        <Switch
          aria-labelledby={labelId}
          className="shrink-0"
          checked={sharing?.enabled ?? false}
          disabled={!sharing?.available || saving}
          onCheckedChange={change}
        />
      </div>
      {error && (
        <p role="alert" className="px-2.5 text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
