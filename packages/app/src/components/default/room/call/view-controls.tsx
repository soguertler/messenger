import { useEffect, useRef, type RefObject } from "react";
import { LayoutGrid, Maximize, Minimize, Volume2, VolumeX } from "lucide-react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { useMemberPreview } from "@/hooks/use-member-preview";
import type { CallControls } from "@/hooks/use-room-call";

type ParticipantAudio = Pick<
  CallControls,
  "members" | "mutedMembers" | "setMemberMuted" | "soundVolumes" | "setSoundVolume"
> & { roomId: string };

export interface CallViewControlsProps {
  backToGrid?: (() => void) | undefined;
  volume: number;
  setVolume: (volume: number) => void;
  toggleVolumeMute?: (() => void) | undefined;
  participantAudio?: ParticipantAudio;
  fullscreen: boolean;
  toggleFullscreen?: (() => void) | undefined;
  portalContainer?: RefObject<HTMLElement | null> | undefined;
}

export function CallViewControls({
  backToGrid,
  volume,
  setVolume,
  toggleVolumeMute,
  participantAudio,
  fullscreen,
  toggleFullscreen,
  portalContainer,
}: CallViewControlsProps) {
  const { Button } = useMessengerComponents();
  const lastAudibleVolume = useRef(1);
  useEffect(() => {
    if (volume > 0) lastAudibleVolume.current = volume;
  }, [volume]);
  const muted = volume === 0;
  const volumeLabel = muted ? "Unmute call output" : "Mute call output";
  const percent = Math.round(volume * 100);
  const fullscreenLabel = fullscreen ? "Exit fullscreen" : "Fullscreen call";
  return (
    <div
      role="group"
      aria-label="Call view controls"
      className="flex items-center gap-0.5 rounded-xl border border-border bg-muted/40 p-1"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Back to grid"
        title={backToGrid ? "Back to grid" : "Grid view"}
        disabled={!backToGrid}
        onClick={backToGrid}
      >
        <LayoutGrid />
      </Button>
      <Popover>
        <PopoverTrigger
          openOnHover
          delay={120}
          closeDelay={180}
          aria-haspopup={false}
          aria-expanded={undefined}
          onClick={(event) => {
            event.preventBaseUIHandler();
            if (toggleVolumeMute) toggleVolumeMute();
            else setVolume(muted ? lastAudibleVolume.current : 0);
          }}
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={volumeLabel}
              title={volumeLabel}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </Button>
          }
        />
        <PopoverContent
          side="top"
          align="end"
          sideOffset={8}
          container={portalContainer}
          className="w-48 gap-2 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle>Call volume</PopoverTitle>
            <span className="text-xs text-muted-foreground tabular-nums">{percent}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={percent}
            aria-label="Call output volume"
            aria-valuetext={`${percent}%`}
            className="w-full accent-primary"
            onChange={(event) => setVolume(event.currentTarget.valueAsNumber / 100)}
          />
          {participantAudio && participantAudio.members.length > 0 && (
            <details className="border-t pt-2">
              <summary className="cursor-pointer text-xs font-medium">Participant audio</summary>
              <div className="mt-2 grid max-h-48 gap-2 overflow-y-auto pe-1">
                {participantAudio.members.map((userId) => (
                  <ParticipantVolume key={userId} userId={userId} audio={participantAudio} />
                ))}
              </div>
            </details>
          )}
        </PopoverContent>
      </Popover>
      {toggleFullscreen && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={fullscreenLabel}
          title={fullscreenLabel}
          aria-pressed={fullscreen}
          onClick={toggleFullscreen}
        >
          {fullscreen ? <Minimize /> : <Maximize />}
        </Button>
      )}
    </div>
  );
}

function ParticipantVolume({ userId, audio }: { userId: string; audio: ParticipantAudio }) {
  const { Button } = useMessengerComponents();
  const profile = useMemberPreview(audio.roomId, userId, false);
  const name = profile?.name || userId;
  const muted = audio.mutedMembers.has(userId);
  const muteLabel = `${muted ? "Unmute" : "Mute"} ${name} in call`;
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <label className="grid min-w-0 flex-1 gap-1">
        <span className="truncate text-xs" title={name}>
          {name}
        </span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={audio.soundVolumes[userId] ?? 1}
          aria-label={`${name} sound volume`}
          className="w-full accent-primary"
          onChange={(event) => audio.setSoundVolume(userId, event.currentTarget.valueAsNumber)}
        />
      </label>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={muteLabel}
        title={muteLabel}
        onClick={() => audio.setMemberMuted(userId, !muted)}
      >
        {muted ? <VolumeX /> : <Volume2 />}
      </Button>
    </div>
  );
}
