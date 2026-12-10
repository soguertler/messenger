import {
  CallViewControls,
  type CallViewControlsProps,
} from "@/components/default/room/call/view-controls";
import { useFullscreen } from "@/hooks/use-fullscreen";
import { PhoneOff, Mic, MicOff, Video, VideoOff, MonitorUp, MonitorOff } from "lucide-react";
import { useState, type ComponentType } from "react";
import { WidgetPicker, type WidgetPickerProps } from "@/components/default/room/call/widget/picker";
import type { RoomWidget } from "@messenger/bindings/client";
import type { CallControls } from "@/hooks/use-room-call";
import { useMessengerComponents } from "@/globals";
import {
  CallStage,
  type CallStageFocus,
  type CallStageProps,
} from "@/components/default/room/call/stage";

import { Soundboard, type SoundboardProps } from "@/components/default/room/call/soundboard";

const controlGroup =
  "flex shrink-0 items-center gap-0.5 rounded-xl border border-border bg-muted/40 p-1";

export interface CallStatusProps extends CallControls {
  roomName: string;
  roomId: string;
  availableWidgets?: readonly RoomWidget[] | undefined;
  openWidgetSettings?: (() => void) | undefined;
  components?: {
    ViewControls?: ComponentType<CallViewControlsProps>;
    WidgetPicker?: ComponentType<WidgetPickerProps>;
    Stage?: ComponentType<CallStageProps>;
    Soundboard?: ComponentType<SoundboardProps>;
  };
}
export function CallStatus({
  state,
  roomName,
  roomId,
  availableWidgets,
  openWidgetSettings,
  tiles,
  toggleCall,
  toggleMute,
  deafened,
  toggleVideo,
  pendingVideo,
  participantAudio,
  components: {
    Stage = CallStage,
    ViewControls = CallViewControls,
    Soundboard: Board = Soundboard,
    WidgetPicker: Picker = WidgetPicker,
  } = {},
  ...soundboard
}: CallStatusProps) {
  const { Button } = useMessengerComponents();
  const fullscreen = useFullscreen();
  const portalContainer = fullscreen.active ? fullscreen.target : undefined;
  const [focusedTile, setFocusedTile] = useState<CallStageFocus>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const widgets = availableWidgets?.filter(({ id }) => selected.has(id)) ?? [];
  const hasFocus =
    focusedTile?.kind === "participant"
      ? tiles.some(({ id }) => id === focusedTile.id)
      : widgets.some(({ id }) => id === focusedTile?.id);
  function removeWidget(id: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
    setFocusedTile((tile) => (tile?.kind === "widget" && tile.id === id ? undefined : tile));
  }
  function toggleWidget(id: string) {
    if (selected.has(id)) removeWidget(id);
    else setSelected((previous) => new Set(previous).add(id));
  }
  if (state.phase === "idle") return null;
  const connected = state.phase === "connected";
  const camera = tiles.some((t) => t.local && !t.screen && t.video);
  const screen = tiles.some((t) => t.local && t.screen && t.video);
  const muteLabel = connected && state.muted ? "Unmute microphone" : "Mute microphone";
  const cameraLabel = camera ? "Turn camera off" : "Turn camera on";
  const screenLabel = screen ? "Stop sharing screen" : "Share screen";
  return (
    <div
      ref={fullscreen.target}
      role="region"
      aria-label="Room call"
      aria-description={roomName}
      className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-auto bg-background p-3"
    >
      {!connected ? (
        <div
          role="status"
          className="grid flex-1 place-content-center text-sm text-muted-foreground"
        >
          Connecting…
        </div>
      ) : tiles.length || widgets.length ? (
        <Stage
          roomId={roomId}
          tiles={tiles}
          widgets={widgets}
          removeWidget={removeWidget}
          focus={{ current: focusedTile, select: setFocusedTile }}
          participantAudio={participantAudio}
          portalContainer={portalContainer}
        />
      ) : (
        <div className="flex-1" />
      )}
      <div className="grid shrink-0 items-center gap-2 @min-[24rem]:grid-cols-[minmax(0,1fr)_auto] @min-[34rem]:grid-cols-[1fr_auto_1fr]">
        <div
          role="group"
          aria-label="Call controls"
          className="flex min-w-0 flex-wrap items-center justify-center gap-2 @min-[34rem]:col-start-2"
        >
          <div role="group" aria-label="Microphone and camera" className={controlGroup}>
            <Button
              variant="ghost"
              size="icon"
              title={muteLabel}
              aria-label={muteLabel}
              disabled={!connected || deafened}
              onClick={toggleMute}
            >
              {connected && state.muted ? <MicOff className="text-destructive" /> : <Mic />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title={cameraLabel}
              aria-label={cameraLabel}
              aria-pressed={camera}
              disabled={!connected || !!pendingVideo}
              onClick={() => toggleVideo("camera")}
            >
              {camera ? <Video /> : <VideoOff />}
            </Button>
          </div>
          <div role="group" aria-label="Sharing and call tools" className={controlGroup}>
            <Button
              variant="ghost"
              size="icon"
              title={screenLabel}
              aria-label={screenLabel}
              aria-pressed={screen}
              disabled={!connected || !!pendingVideo || !navigator.mediaDevices?.getDisplayMedia}
              onClick={() => toggleVideo("screen")}
            >
              {screen ? <MonitorOff /> : <MonitorUp />}
            </Button>
            {connected && availableWidgets && (
              <Picker
                widgets={availableWidgets}
                selected={selected}
                toggle={toggleWidget}
                openSettings={fullscreen.active ? undefined : openWidgetSettings}
                portalContainer={portalContainer}
              />
            )}
            {connected && (
              <Board
                roomId={roomId}
                {...soundboard}
                portalContainer={portalContainer}
                triggerVariant="ghost"
              />
            )}
          </div>
          <Button
            variant="destructive"
            size="icon"
            className="h-10 w-12 rounded-xl"
            title="Leave call"
            aria-label="Leave call"
            onClick={toggleCall}
          >
            <PhoneOff />
          </Button>
        </div>
        {connected && (
          <div className="justify-self-end">
            <ViewControls
              backToGrid={hasFocus ? () => setFocusedTile(undefined) : undefined}
              volume={soundboard.output}
              setVolume={soundboard.setCallOutput}
              toggleVolumeMute={soundboard.toggleCallOutput}
              fullscreen={fullscreen.active}
              toggleFullscreen={fullscreen.available ? fullscreen.toggle : undefined}
              portalContainer={portalContainer}
            />
          </div>
        )}
      </div>
    </div>
  );
}
