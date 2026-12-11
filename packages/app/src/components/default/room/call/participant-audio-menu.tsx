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
import { AudioLines, MessageSquare, Volume2 } from "lucide-react";
import { useContext, type ReactElement, type RefObject } from "react";
import { DirectMessageContext } from "@/components/shared/user-menu";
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
  const directMessage = useContext(DirectMessageContext);
  const volume = Math.round((audio.voiceVolumes[userId] ?? 1) * 100);
  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent container={portalContainer} className="w-56">
        <ContextMenuGroup>
          <ContextMenuLabel className="truncate" title={name}>
            {name}
          </ContextMenuLabel>
          <div className="flex items-center justify-between gap-2 px-2.5 pt-1 text-xs">
            <span>User volume</span>
            <span className="text-muted-foreground tabular-nums">{volume}%</span>
          </div>
          <div className="relative mx-2.5 my-2">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-border"
            >
              <div className="h-full bg-primary" style={{ width: `${volume}%` }} />
            </div>
            <ContextMenuItem
              closeOnClick={false}
              className="relative block h-4 w-full cursor-pointer appearance-none rounded-full bg-transparent p-0 focus:bg-transparent focus-visible:ring-2 focus-visible:ring-ring [&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-primary [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary"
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
          </div>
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
        {directMessage && directMessage.ownUserId !== userId && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onClick={() => directMessage.open(userId)}>
              <MessageSquare aria-hidden /> Open direct message
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
