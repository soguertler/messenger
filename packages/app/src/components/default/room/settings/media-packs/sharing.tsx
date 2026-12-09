import { useMessengerSession } from "@/session-context";
import { useEffect, useId, useState } from "react";
import { Switch } from "@messenger/shadcn/ui";
import { Globe } from "lucide-react";
import { failure } from "@/lib/matrix";

export function RoomPacksSwitch({ roomId, label }: { roomId: string; label: string }) {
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
    <div className="grid gap-2 rounded-xl border p-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Globe className="size-4 shrink-0" aria-hidden />
        <span id={labelId} className="min-w-0 flex-1">
          {label}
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
    </div>
  );
}
