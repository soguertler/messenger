import { Phone, Video } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import type { CallState } from "@/hooks/use-room-call";

export interface RoomCallProps {
  state: CallState;
  available: boolean;
  videoRoom?: boolean;
  toggleCall: () => void;
  toggleMute?: () => void;
}
export function RoomCall({ state, available, videoRoom, toggleCall }: RoomCallProps) {
  const { Button } = useMessengerComponents();
  if (state.phase !== "idle") return null;
  if (videoRoom)
    return (
      <Button onClick={toggleCall} disabled={!available}>
        <Video /> Join call
      </Button>
    );
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Room call"
      title="Room call"
      disabled={!available}
      onClick={toggleCall}
    >
      <Phone />
    </Button>
  );
}
