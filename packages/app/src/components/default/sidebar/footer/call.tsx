import {
  ConnectionDetails,
  type ConnectionDetailsProps,
} from "@/components/default/sidebar/footer/connection-details";
import {
  AudioWaveform,
  MonitorUp,
  MonitorOff,
  PhoneOff,
  Radio,
  Video,
  VideoOff,
} from "lucide-react";
import type { ComponentType } from "react";
import { Soundboard, type SoundboardProps } from "@/components/default/room/call/soundboard";
import { useMessengerComponents } from "@/globals";
import type { SidebarFooterProps } from "@/components/default/sidebar/footer";

export interface CallBarProps extends Omit<SidebarFooterProps, "room" | "components"> {
  room: NonNullable<SidebarFooterProps["room"]>;
  components?: {
    Soundboard?: ComponentType<SoundboardProps>;
    ConnectionDetails?: ComponentType<ConnectionDetailsProps>;
  };
}

export function CallBar({
  call,
  connectionStats,
  room,
  spaceName,
  openCallRoom,
  components: {
    Soundboard: Board = Soundboard,
    ConnectionDetails: Details = ConnectionDetails,
  } = {},
}: CallBarProps) {
  const { Button } = useMessengerComponents();
  const camera = call.tiles.some((tile) => tile.local && !tile.screen && tile.video);
  const screen = call.tiles.some((tile) => tile.local && tile.screen && tile.video);
  const noiseSuppression = call.noiseSuppression;
  const cameraLabel = camera ? "Turn camera off" : "Turn camera on";
  const screenLabel = screen ? "Stop sharing screen" : "Share screen";
  return (
    <section
      aria-label="Current call"
      className="grid gap-2 border-b border-border bg-muted/50 p-2.5"
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"
        >
          <Radio className="size-4" />
        </span>
        <div className="grid min-w-0 flex-1">
          <Details
            samples={connectionStats}
            encrypted={call.state.phase === "connected" && call.state.encrypted}
          />
          <Button
            type="button"
            variant="ghost"
            className="h-auto min-w-0 justify-start px-1 py-0 text-left text-xs font-normal text-muted-foreground"
            onClick={openCallRoom}
            title={room.name}
          >
            <span className="truncate">
              {spaceName ? `${room.name} · ${spaceName}` : room.name}
            </span>
          </Button>
        </div>
        {noiseSuppression && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-muted-foreground aria-pressed:bg-primary/10 aria-pressed:text-primary"
            aria-label="Noise suppression"
            aria-pressed={noiseSuppression.enabled}
            title={
              noiseSuppression.enabled ? "Disable noise suppression" : "Enable noise suppression"
            }
            disabled={call.state.phase !== "connected"}
            onClick={noiseSuppression.toggle}
          >
            <AudioWaveform />
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-destructive"
          onClick={call.toggleCall}
          aria-label="Leave call"
          title="Leave call"
        >
          <PhoneOff />
        </Button>
      </div>
      <div
        role="group"
        aria-label="Call controls"
        className="grid grid-cols-3 gap-1.5 [&>button]:w-full"
      >
        <Button
          type="button"
          variant="outline"
          aria-pressed={camera}
          aria-label={cameraLabel}
          title={cameraLabel}
          disabled={!!call.pendingVideo}
          onClick={() => void call.toggleVideo("camera")}
        >
          {camera ? <Video /> : <VideoOff />}
        </Button>
        <Button
          type="button"
          variant="outline"
          aria-pressed={screen}
          aria-label={screenLabel}
          title={screenLabel}
          disabled={!!call.pendingVideo || !globalThis.navigator?.mediaDevices?.getDisplayMedia}
          onClick={() => void call.toggleVideo("screen")}
        >
          {screen ? <MonitorOff /> : <MonitorUp />}
        </Button>
        <Board {...call} roomId={room.id} />
      </div>
    </section>
  );
}
