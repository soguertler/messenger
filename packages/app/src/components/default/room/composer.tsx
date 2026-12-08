import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@messenger/shadcn/ui";
import { EmojiPicker, type EmojiPickerProps } from "@/components/shared/emoji-picker";
import { StickerPicker, type StickerPickerProps } from "@/components/default/room/sticker-picker";
import type { PackItem } from "@/lib/media-packs";
import { useState, type ComponentType, type SubmitEvent } from "react";
import type { Room } from "@/lib/types";
import { Send, SmilePlus, Sticker } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";

export interface ComposerProps {
  room: Room;
  draft: string;
  setDraft: (value: string) => void;
  sending: boolean;
  send: () => void;
  insertEmoji?: (item: PackItem) => void;
  sendSticker?: (item: PackItem) => Promise<unknown>;
  components?: {
    EmojiPicker?: ComponentType<EmojiPickerProps>;
    StickerPicker?: ComponentType<StickerPickerProps>;
  };
}

export function Composer({
  room,
  draft,
  setDraft,
  sending,
  send,
  insertEmoji,
  sendSticker,
  components: { EmojiPicker: Picker = EmojiPicker, StickerPicker: Stickers = StickerPicker } = {},
}: ComposerProps) {
  const { Button, Input } = useMessengerComponents();
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [stickerSending, setStickerSending] = useState(false);
  const [stickerError, setStickerError] = useState("");
  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    send();
  }

  return (
    <footer className="shrink-0 border-t border-border p-3">
      <form className="flex gap-2" onSubmit={handleSubmit}>
        <Input
          aria-label="Message"
          placeholder={"Message " + room.name}
          value={draft}
          disabled={sending}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Emoji picker"
                disabled={sending}
              >
                <SmilePlus />
              </Button>
            }
          />
          <PopoverContent
            side="top"
            align="end"
            className="max-h-[var(--available-height)] w-96 max-w-[min(var(--available-width),calc(100vw-1rem))] overflow-y-auto"
          >
            <PopoverTitle className="sr-only">Emoji picker</PopoverTitle>
            {emojiOpen && (
              <Picker
                roomId={insertEmoji ? room.id : undefined}
                choose={(entry) => {
                  if (entry.type === "custom") insertEmoji?.(entry.item);
                  else setDraft(draft + entry.emoji);
                  setEmojiOpen(false);
                }}
              />
            )}
          </PopoverContent>
        </Popover>
        {sendSticker && (
          <Popover open={stickerOpen} onOpenChange={setStickerOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Sticker picker"
                  disabled={sending || stickerSending}
                >
                  <Sticker />
                </Button>
              }
            />
            <PopoverContent
              side="top"
              align="end"
              className="max-h-[min(26rem,var(--available-height))] w-80 max-w-[var(--available-width)] overflow-y-auto"
            >
              <PopoverTitle className="text-sm font-semibold">Stickers</PopoverTitle>
              {stickerOpen && (
                <Stickers
                  key={room.id}
                  roomId={room.id}
                  choose={(item) => {
                    setStickerOpen(false);
                    setStickerSending(true);
                    setStickerError("");
                    void sendSticker(item)
                      .catch((error: unknown) => setStickerError(failure(error)))
                      .finally(() => setStickerSending(false));
                  }}
                />
              )}
            </PopoverContent>
          </Popover>
        )}
        <Button type="submit" aria-label="Send message" disabled={!draft.trim() || sending}>
          <Send aria-hidden size={18} />
        </Button>
      </form>
      {stickerError && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          {stickerError}
        </p>
      )}
    </footer>
  );
}
