import { useRef, useState } from "react";
import { useMessengerSession } from "@/session-context";
import { failure } from "@/lib/matrix";
import { useSpaceChildCreation } from "@/hooks/use-space-child-creation";

export function useRoomCreation(
  direct: boolean,
  onCreated: (id: string) => void,
  parentSpaceId?: string,
) {
  const { client } = useMessengerSession();
  const { createChild, unlinked, resetLink } = useSpaceChildCreation(parentSpaceId);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const ready = direct ? /^@[^:\s]+:\S+$/.test(value.trim()) : !!value.trim();

  async function submit(access: "private" | "public-local" = "private", video = false) {
    if (!ready || running.current) return false;
    running.current = true;
    setPending(true);
    setError("");
    try {
      const id = direct
        ? await client.startDirectMessage(value.trim())
        : await createChild(() => client.createRoom(value.trim(), access, video));
      onCreated(id);
      return true;
    } catch (cause) {
      setError(failure(cause));
      return false;
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  function change(text: string) {
    setValue(text);
    setError("");
  }
  return { value, change, ready, pending, error, submit, unlinked, resetLink };
}
