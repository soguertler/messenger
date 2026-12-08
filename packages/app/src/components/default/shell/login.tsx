import type { SubmitEvent } from "react";
import type { Credentials } from "@/lib/types";
import { MessagesSquare } from "lucide-react";
import { useMessengerComponents } from "@/globals";

export interface LoginProps {
  busy: boolean;
  restoring?: boolean;
  error: string;
  login: (credentials: Credentials) => void;
}

export function Login({ login, busy, restoring, error }: LoginProps) {
  const { Button, Input } = useMessengerComponents();
  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const server = data.get("server");
    const username = data.get("username");
    const password = data.get("password");
    if (typeof server === "string" && typeof username === "string" && typeof password === "string")
      login({ server, username, password });
  }

  return (
    <article className="messenger-login">
      <MessagesSquare aria-hidden size={18} />
      <h1>Sign in to Matrix</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Homeserver
          <Input name="server" type="url" defaultValue="https://matrix.org" required />
        </label>
        <label>
          Username
          <Input name="username" autoComplete="username" required />
        </label>
        <label>
          Password
          <Input name="password" type="password" autoComplete="current-password" required />
        </label>
        <Button type="submit" disabled={busy || restoring}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      {error && <div role="status">{error}</div>}
    </article>
  );
}
