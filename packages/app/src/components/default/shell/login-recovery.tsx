import type { SubmitEvent } from "react";
import { KeyRound } from "lucide-react";
import { useMessengerComponents } from "@/globals";

export interface LoginRecoveryProps {
  busy: boolean;
  error: string;
  recover: (key: string) => Promise<void>;
  skip: () => void;
}

export function LoginRecovery({ busy, error, recover, skip }: LoginRecoveryProps) {
  const { Button, Input } = useMessengerComponents();
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const key = new FormData(form).get("recoveryKey");
    if (typeof key !== "string" || !key.trim()) return;
    form.reset();
    void recover(key.trim());
  }

  return (
    <article className="messenger-login">
      <KeyRound aria-hidden />
      <h1>Recover encrypted messages</h1>
      <p className="mb-4 text-sm text-muted-foreground">
        Enter your Matrix recovery key to verify this device and regain access to backed-up
        messages.
      </p>
      <form onSubmit={submit}>
        <label>
          Recovery key
          <Input
            name="recoveryKey"
            type="password"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            required
            disabled={busy}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? "Recovering…" : "Recover messages"}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={skip}>
          Continue without recovery
        </Button>
      </form>
    </article>
  );
}
