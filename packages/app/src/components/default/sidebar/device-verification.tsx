import { useState, type SubmitEvent } from "react";
import { ShieldCheck } from "lucide-react";
import { useMessengerComponents } from "@/globals";

export interface DeviceVerificationProps {
  verified: boolean;
  verify: (recoveryKey: string) => Promise<void>;
}

export function DeviceVerification({ verified, verify }: DeviceVerificationProps) {
  const { Button, Input } = useMessengerComponents();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const recoveryKey = new FormData(form).get("recoveryKey");
    if (typeof recoveryKey !== "string" || !recoveryKey.trim()) {
      setError("Enter your Matrix recovery key.");
      return;
    }
    form.reset();
    setBusy(true);
    setError("");
    try {
      await verify(recoveryKey.trim());
      setOpen(false);
    } catch {
      setError(
        "Couldn’t verify this device. Check your recovery key and homeserver connection, then try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (verified)
    return (
      <div role="status" className="flex items-center gap-2">
        <ShieldCheck aria-hidden size={18} />
        Device verified
      </div>
    );
  if (!open)
    return (
      <Button
        variant="outline"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        Verify this device
      </Button>
    );
  return (
    <form className="grid gap-2" onSubmit={submit}>
      <label>
        Matrix recovery key
        <Input
          name="recoveryKey"
          type="password"
          autoComplete="off"
          spellCheck={false}
          required
          disabled={busy}
          autoFocus
        />
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? "Verifying…" : "Verify device"}
      </Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
        Cancel
      </Button>
      {error && <div role="alert">{error}</div>}
    </form>
  );
}
