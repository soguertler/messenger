import { LogOut } from "lucide-react";
import { useState } from "react";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";
import type { Room } from "@/lib/types";
import { useMessengerSession } from "@/session-context";

export interface LeaveRoomProps {
  room: Room;
}

export function LeaveRoom({ room }: LeaveRoomProps) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function leave() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await client.leaveRoom(room.id);
    } catch (cause) {
      setPending(false);
      setError(failure(cause));
    }
  }
  const label = room.isSpace ? "Leave space" : "Leave room";
  if (!confirming)
    return (
      <Button
        variant="ghost"
        className="h-11 w-full justify-start text-destructive"
        onClick={() => setConfirming(true)}
      >
        <LogOut /> {label}
      </Button>
    );
  return (
    <div role="group" aria-label={label} className="grid gap-2 px-2">
      <p>Leave {room.name}?</p>
      <div className="flex gap-2">
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            setConfirming(false);
            setError("");
          }}
        >
          Cancel
        </Button>
        <Button variant="destructive" disabled={pending} onClick={leave}>
          {pending ? "Leaving…" : label}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
