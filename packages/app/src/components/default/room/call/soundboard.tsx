import { SoundItemIcon } from "@/components/shared/sound-item-icon";
import { CustomEmoji } from "@/components/shared/custom-emoji";
import { Text } from "@/components/shared/text";
import { useEffect, useState, type RefObject } from "react";
import { AudioLines, Play } from "lucide-react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { useMediaPacks } from "@/hooks/use-media-packs";
import { packAvatar, packItems, packName, record } from "@/lib/media-packs";
import type { CallControls } from "@/hooks/use-room-call";

export interface SoundboardProps extends Pick<
  CallControls,
  | "playSound"
  | "soundboardVolume"
  | "setSoundboardVolume"
  | "members"
  | "soundVolumes"
  | "setSoundVolume"
  | "mutedMembers"
  | "setMemberMuted"
  | "output"
  | "setCallOutput"
  | "toggleCallOutput"
> {
  roomId: string;
  triggerVariant?: "outline" | "ghost";
  portalContainer?: RefObject<HTMLElement | null> | undefined;
}

export function Soundboard({
  roomId,
  triggerVariant = "outline",
  portalContainer,
  playSound,
  soundboardVolume = 1,
  setSoundboardVolume,
}: SoundboardProps) {
  const { Button } = useMessengerComponents();
  const [open, setOpen] = useState(false);
  const { packs, error, loading } = useMediaPacks(roomId, "sound", open);
  useEffect(() => {
    if (error) console.error("Could not load sound packs", error);
  }, [error]);
  const populated = packs
    .map((pack) => ({ pack, sounds: packItems(pack, "sound") }))
    .filter(({ sounds }) => sounds.length > 0);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant={triggerVariant} size="icon" aria-label="Soundboard" title="Soundboard">
            <AudioLines />
          </Button>
        }
      />
      <PopoverContent
        side="top"
        sideOffset={8}
        container={portalContainer}
        className="max-h-[min(60dvh,var(--available-height),28rem)] w-88 max-w-[calc(100vw-1rem)] gap-3 overflow-y-auto p-3"
      >
        <PopoverTitle className="px-0.5">Soundboard</PopoverTitle>
        {setSoundboardVolume && (
          <label className="grid gap-1 px-0.5 text-xs">
            <span className="flex items-center justify-between gap-2">
              <span>Soundboard volume</span>
              <span aria-hidden className="text-muted-foreground tabular-nums">
                {Math.round(soundboardVolume * 100)}%
              </span>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              value={Math.round(soundboardVolume * 100)}
              aria-valuetext={`${Math.round(soundboardVolume * 100)}%`}
              className="w-full accent-primary"
              onChange={(event) => setSoundboardVolume(event.currentTarget.valueAsNumber / 100)}
            />
          </label>
        )}
        {populated.map(({ pack, sounds }) => {
          const name = packName(pack);
          const attribution = record(pack.content["pack"])["attribution"];
          const source = pack.roomId !== roomId && pack.roomName !== name ? pack.roomName : "";
          const details = [source, typeof attribution === "string" ? attribution : ""]
            .filter(Boolean)
            .join(" · ");
          return (
            <section
              key={JSON.stringify([pack.roomId, pack.key])}
              className="grid min-w-0 gap-1.5 border-t border-border pt-2"
            >
              <div className="flex min-w-0 items-baseline gap-2 px-0.5">
                <h3 className="flex min-w-0 items-center gap-1.5 text-xs font-medium">
                  <CustomEmoji url={packAvatar(pack)} alt="" />
                  <span className="truncate" title={details ? `${name} · ${details}` : name}>
                    {name}
                  </span>
                </h3>
                {typeof attribution === "string" && attribution && (
                  <Text
                    text={attribution}
                    className="line-clamp-1 min-w-0 text-xs text-muted-foreground"
                    title={attribution}
                    openWebLinksInNewTab
                  />
                )}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {sounds.map((sound) => (
                  <Button
                    key={sound.shortcode}
                    type="button"
                    variant="outline"
                    title={sound.label}
                    className="group/sound h-10 min-w-0 justify-start gap-1.5 rounded-lg bg-muted/35 px-1.5 hover:border-primary/35 hover:bg-accent"
                    onClick={() => {
                      void playSound(sound).catch((cause: unknown) =>
                        console.error("Soundboard playback failed", cause),
                      );
                    }}
                  >
                    <span
                      aria-hidden
                      className="grid size-6 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"
                    >
                      <span
                        className={
                          sound.icon
                            ? "grid place-items-center"
                            : "grid place-items-center group-hover/sound:hidden group-focus-visible/sound:hidden"
                        }
                      >
                        <SoundItemIcon icon={sound.icon} />
                      </span>
                      {!sound.icon && (
                        <Play className="hidden size-3.5 fill-current group-hover/sound:block group-focus-visible/sound:block" />
                      )}
                    </span>
                    <span className="min-w-0 truncate text-xs">{sound.label}</span>
                  </Button>
                ))}
              </div>
            </section>
          );
        })}
        {!populated.length && !error && (
          <p role="status" className="px-0.5 text-sm text-muted-foreground">
            {loading ? "Loading sounds…" : "No sounds available"}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
