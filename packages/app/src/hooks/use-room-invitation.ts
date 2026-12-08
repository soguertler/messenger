import { useRef, useState } from "react";
import { useMessengerSession } from "@/session-context";

export function useRoomInvitation(roomId: string) {
  const { client } = useMessengerSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  async function accept() {
    if (running.current) return;
    running.current = true;
    setPending(true);
    setError("");
    try {
      await client.acceptInvite(roomId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t accept this invitation.");
      running.current = false;
      setPending(false);
    }
  }
  return { accept, pending, error };
}
