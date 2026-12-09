import { useEffect, useId, useState } from "react";
import { Switch } from "@messenger/shadcn/ui";
import { desktopNotificationPreference } from "@/hooks/use-desktop-notifications";
import { readMessengerPreference, writeMessengerPreference } from "@/lib/state/client";
import { failure } from "@/lib/matrix";

export function DesktopNotificationSettings() {
  const id = useId();
  const supported = typeof Notification !== "undefined" && window.isSecureContext;
  const [enabled, setEnabled] = useState(false);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supported) return;
    let active = true;
    void readMessengerPreference(desktopNotificationPreference)
      .then(
        (value) => {
          if (active) setEnabled(value === true && Notification.permission === "granted");
        },
        (cause: unknown) => {
          if (active) setError(failure(cause));
        },
      )
      .finally(() => {
        if (active) setPending(false);
      });
    return () => {
      active = false;
    };
  }, [supported]);

  async function change(checked: boolean) {
    setPending(true);
    setError("");
    try {
      if (checked && Notification.permission !== "granted") {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setError(
            permission === "denied"
              ? "Allow notifications in your browser’s site settings."
              : "Browser permission is needed to show notifications.",
          );
          return;
        }
      }
      await writeMessengerPreference(desktopNotificationPreference, checked);
      setEnabled(checked);
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-3">
        <span id={id} className="text-sm font-medium">
          Desktop notifications
        </span>
        <Switch
          aria-labelledby={id}
          checked={enabled}
          disabled={!supported || pending}
          onCheckedChange={(checked) => void change(checked)}
        />
      </div>
      {!supported && <p className="text-xs text-muted-foreground">Unavailable in this browser.</p>}
      {error && (
        <p role="status" className="text-xs text-muted-foreground">
          {error}
        </p>
      )}
    </div>
  );
}
