import { useEffect, useRef, useState } from "react";
import {
  failure,
  purgeRevokedSession,
  restore,
  signIn,
  signOut,
  type MatrixClient,
  type StartupStage,
} from "@/lib/matrix";
import { sessionChannel, type SessionChange } from "@/lib/state/protocol";
import type { Credentials } from "@/lib/types";

export type Session = {
  client: MatrixClient | null;
  restoring: boolean;
  startupStage: StartupStage;
  busy: boolean;
  error: string;
  recovery: boolean;
  login: (credentials: Credentials) => Promise<void>;
  recover: (key: string) => Promise<void>;
  skipRecovery: () => void;
  logout: () => Promise<void>;
};

export function useSession(): Session {
  const [client, setClient] = useState<MatrixClient | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [startupStage, setStartupStage] = useState<StartupStage>("app");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recovery, setRecovery] = useState(false);
  const pending = useRef(false);
  const recovering = useRef(false);
  const currentClient = useRef<MatrixClient | null>(null);
  useEffect(() => {
    let controller: AbortController | undefined;
    let active = true;
    let generation = 0;
    const channel = new BroadcastChannel(sessionChannel);
    function load() {
      const request = ++generation;
      controller?.abort();
      controller = new AbortController();
      setRestoring(true);
      setStartupStage("app");
      void restore((stage) => {
        if (active && request === generation) setStartupStage(stage);
      }, controller.signal)
        .then((value) => {
          if (active && request === generation) {
            currentClient.current = value;
            setClient(value);
          } else value?.close();
        })
        .catch((cause) => {
          if (active && request === generation) setError(failure(cause));
        })
        .finally(() => {
          if (active && request === generation) setStartupStage("ready");
        });
    }
    channel.onmessage = ({ data }: MessageEvent<SessionChange>) => {
      const revoked = typeof data === "object" && data !== null ? data.revoked : undefined;
      if (
        (revoked && currentClient.current && currentClient.current.store !== revoked) ||
        (pending.current && !recovering.current) ||
        (data !== null && data === currentClient.current?.store)
      )
        return;
      ++generation;
      currentClient.current?.close();
      currentClient.current = null;
      controller?.abort();
      setClient(null);
      setRecovery(false);
      if (revoked) {
        setError("Your Matrix session was revoked. Sign in again.");
        purgeRevokedSession(revoked);
        setStartupStage("ready");
        setRestoring(false);
      } else if (data) load();
      else {
        setStartupStage("ready");
        setRestoring(false);
      }
    };
    load();
    return () => {
      active = false;
      controller?.abort();
      channel.close();
      currentClient.current?.close();
      currentClient.current = null;
    };
  }, []);
  useEffect(() => {
    if (startupStage !== "ready") return;
    const timer = setTimeout(() => setRestoring(false), 250);
    return () => clearTimeout(timer);
  }, [startupStage]);
  async function changeSession(operation: () => Promise<MatrixClient | null>) {
    if (restoring || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const value = await operation();
      currentClient.current = value;
      setClient(value);
    } catch (cause) {
      setError(failure(cause));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function login(credentials: Credentials) {
    return changeSession(async () => {
      const signedIn = await signIn(credentials);
      setRecovery(true);
      return signedIn;
    });
  }
  async function recover(key: string) {
    if (!client || !recovery) return;
    await changeSession(async () => {
      recovering.current = true;
      try {
        await client.verifyWithRecoveryKey(key);
      } catch {
        if (currentClient.current !== client) return currentClient.current;
        throw new Error(
          "Couldn’t recover your encryption keys. Check your recovery key and try again.",
        );
      } finally {
        recovering.current = false;
      }
      setRecovery(false);
      return currentClient.current;
    });
  }
  function skipRecovery() {
    if (pending.current) return;
    setError("");
    setRecovery(false);
  }
  async function logout() {
    if (client)
      await changeSession(async () => {
        setError(await signOut(client));
        return null;
      });
  }
  return {
    client,
    restoring,
    startupStage,
    busy,
    error,
    recovery,
    login,
    recover,
    skipRecovery,
    logout,
  };
}
