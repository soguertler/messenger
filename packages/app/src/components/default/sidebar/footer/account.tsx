import { DesktopNotificationSettings } from "@/components/default/sidebar/footer/desktop-notifications";
import { useEffect, useState } from "react";
import { Headphones, HeadphoneOff, LogOut, Mic, MicOff, Settings } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@messenger/shadcn/ui";
import type { AccountPresence } from "@messenger/bindings/client";
import { useMessengerSession } from "@/session-context";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";
import type { SidebarFooterProps } from "@/components/default/sidebar/footer";

const presenceLabels = { online: "Online", unavailable: "Away", offline: "Offline" } as const;
const presenceColors = {
  online: "bg-primary",
  unavailable: "bg-amber-500",
  offline: "bg-muted-foreground",
} as const;

export interface AccountBarProps extends Pick<SidebarFooterProps, "call"> {}

export function AccountBar({ call }: AccountBarProps) {
  const { client, logout } = useMessengerSession();
  const { Button, UserAvatar } = useMessengerComponents();
  const [profile, setProfile] = useState<{ name?: string; src?: string }>();
  const [presence, setPresence] = useState<AccountPresence>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const { state } = call;
  const connected = state.phase === "connected";
  const muted = connected && state.muted;
  const deafened = call.output === 0;
  const micLabel = muted ? "Unmute microphone" : "Mute microphone";
  const outputLabel = deafened ? "Unmute call output" : "Mute call output";
  const name = profile?.name || client.userId;
  const status = presence ? presenceLabels[presence] : "Status unavailable";

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let src: string | undefined;
    void client
      .accountProfile()
      .then(async ({ name, avatarUrl }) => {
        if (signal.aborted) return;
        setProfile(name ? { name } : {});
        if (!avatarUrl) return;
        const blob = await client.packMedia(
          avatarUrl,
          5 * 1024 * 1024,
          AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        );
        if (signal.aborted || !blob.type.startsWith("image/")) return;
        src = URL.createObjectURL(blob);
        setProfile({ ...(name && { name }), src });
      })
      .catch(() => undefined);
    void client
      .accountPresence()
      .then((value) => {
        if (!signal.aborted) setPresence(value);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [client]);

  async function changePresence(value: AccountPresence) {
    setPending(true);
    setError("");
    try {
      await client.setAccountPresence(value);
      setPresence(value);
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5 bg-accent/60 px-2.5 py-2">
      <span className="relative shrink-0">
        <UserAvatar userId={client.userId} name={name} src={profile?.src} />
        <span
          aria-hidden
          className={`absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-sidebar ${presence ? presenceColors[presence] : "bg-muted-foreground"}`}
        />
      </span>
      <span className="grid min-w-0 flex-1 pl-0.5" title={client.userId}>
        <span className="truncate text-sm leading-tight font-semibold">{name}</span>
        <span className="truncate text-xs text-muted-foreground">{status}</span>
      </span>
      {connected && (
        <>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={micLabel}
            aria-label={micLabel}
            aria-pressed={muted}
            onClick={call.toggleMute}
          >
            {muted ? <MicOff className="text-destructive" /> : <Mic />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={outputLabel}
            aria-label={outputLabel}
            aria-pressed={deafened}
            className={deafened ? "text-destructive" : ""}
            onClick={call.toggleCallOutput}
          >
            {deafened ? <HeadphoneOff /> : <Headphones />}
          </Button>
        </>
      )}
      <Dialog>
        <DialogTrigger
          render={
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Account settings"
              title="Account settings"
            >
              <Settings />
            </Button>
          }
        />
        <DialogContent>
          <DialogTitle>Account settings</DialogTitle>
          <div className="flex items-center gap-2">
            <UserAvatar userId={client.userId} name={name} src={profile?.src} />
            <div className="min-w-0">
              <p className="truncate font-medium">{name}</p>
              <p className="truncate text-sm text-muted-foreground">{client.userId}</p>
            </div>
          </div>
          <div role="group" aria-label="Presence" className="flex flex-wrap gap-2">
            {(Object.keys(presenceLabels) as AccountPresence[]).map((value) => (
              <Button
                key={value}
                type="button"
                variant="outline"
                disabled={pending}
                aria-pressed={presence === value}
                onClick={() => void changePresence(value)}
              >
                <span aria-hidden className={`size-2 rounded-full ${presenceColors[value]}`} />
                {presenceLabels[value]}
              </Button>
            ))}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DesktopNotificationSettings />
          <div className="flex justify-end border-t border-border pt-4">
            <Button type="button" variant="destructive" onClick={() => void logout()}>
              <LogOut aria-hidden /> Sign out
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
