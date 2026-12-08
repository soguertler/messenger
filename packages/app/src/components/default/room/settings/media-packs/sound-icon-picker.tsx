import { useState } from "react";
import type { SoundIcon } from "@messenger/bindings/client";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@messenger/shadcn/ui";
import { EmojiPicker } from "@/components/shared/emoji-picker";
import { SoundItemIcon } from "@/components/shared/sound-item-icon";
import { useMessengerComponents } from "@/globals";

export function SoundIconPicker({
  roomId,
  icon,
  label,
  disabled,
  onChange,
}: {
  roomId: string;
  icon: SoundIcon | undefined;
  label: string;
  disabled: boolean;
  onChange: (icon: SoundIcon | null) => void;
}) {
  const { Button } = useMessengerComponents();
  const [open, setOpen] = useState(false);

  function choose(next: SoundIcon | null) {
    onChange(next);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={label}
            title={label}
            disabled={disabled}
          >
            <span aria-hidden>
              <SoundItemIcon icon={icon} />
            </span>
          </Button>
        }
      />
      <PopoverContent
        align="start"
        className="max-h-[var(--available-height)] w-96 max-w-[min(var(--available-width),calc(100vw-1rem))] overflow-y-auto"
      >
        <PopoverTitle className="sr-only">Sound icon</PopoverTitle>
        {open && (
          <EmojiPicker
            roomId={roomId}
            choose={(entry) =>
              choose(
                entry.type === "unicode"
                  ? { type: "unicode", emoji: entry.emoji }
                  : {
                      type: "custom",
                      url: entry.item.url,
                      alt: `:${entry.item.shortcode.slice(0, 126)}:`,
                    },
              )
            }
          />
        )}
        {icon && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-self-start"
            onClick={() => choose(null)}
          >
            Remove icon
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
