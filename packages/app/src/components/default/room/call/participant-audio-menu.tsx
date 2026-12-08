import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@messenger/shadcn/ui";
import { AudioLines, Volume2 } from "lucide-react";
import type { ReactElement, RefObject } from "react";
import type { ParticipantAudioControls } from "@/hooks/use-room-call";

export function ParticipantAudioMenu({
  name,
  userId,
  audio,
  portalContainer,
  children,
}: {
  name: string;
  userId: string;
  audio: ParticipantAudioControls;
  portalContainer: RefObject<HTMLElement | null> | undefined;
  children: ReactElement;
}) {
  const volume = Math.round((audio.voiceVolumes[userId] ?? 1) * 100);
  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent container={portalContainer} className="w-56">
        <ContextMenuGroup>
          <ContextMenuLabel className="truncate" title={name}>
            {name}
          </ContextMenuLabel>
          <div className="flex items-center justify-between gap-2 px-1.5 pt-1 text-xs">
            <span>User volume</span>
            <span className="text-muted-foreground tabular-nums">{volume}%</span>
          </div>
          <ContextMenuItem
            closeOnClick={false}
            className="mx-1.5 my-2 block h-4 w-[calc(100%-0.75rem)] cursor-pointer accent-primary focus-visible:ring-2 focus-visible:ring-ring"
            render={
              <input
                type="range"
                role="slider"
                min="0"
                max="100"
                step="1"
                value={volume}
                aria-label={`${name} volume`}
                aria-valuetext={`${volume}%`}
                onKeyDown={(event) => {
                  if (
                    ["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(
                      event.key,
                    )
                  )
                    event.stopPropagation();
                }}
                onChange={(event) =>
                  audio.setVoiceVolume(userId, event.currentTarget.valueAsNumber / 100)
                }
              />
            }
          />
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuCheckboxItem
          checked={audio.mutedMembers.has(userId)}
          onCheckedChange={(checked) => audio.setMemberMuted(userId, checked)}
          closeOnClick={false}
        >
          <Volume2 />
          Mute voice
        </ContextMenuCheckboxItem>
        <ContextMenuCheckboxItem
          checked={audio.mutedSoundboards.has(userId)}
          onCheckedChange={(checked) => audio.setSoundboardMuted(userId, checked)}
          closeOnClick={false}
        >
          <AudioLines />
          Mute soundboard
        </ContextMenuCheckboxItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
