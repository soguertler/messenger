import { EmojiRoomContext } from "@/lib/custom-emoji";
import { EmojiPicker } from "@/components/shared/emoji-picker";
import { useContext, useState } from "react";
import { SmilePlus } from "lucide-react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@messenger/shadcn/ui";
import { MessageActionButton } from "@/components/default/room/timeline/events/message/actions/action-button";
import type { MessageActionProps } from "@/components/default/room/timeline/events/message/message-actions";
import { useMessengerComponents } from "@/globals";

export function ReactAction({ onReact }: MessageActionProps) {
  const roomId = useContext(EmojiRoomContext);
  const { Button, Input } = useMessengerComponents();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  if (!onReact) return null;
  function choose(value: string) {
    onReact?.(value);
    setKey("");
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<MessageActionButton icon={SmilePlus} label="React to message" />} />
      <PopoverContent
        side="top"
        align="end"
        className="max-h-[var(--available-height)] w-96 max-w-[min(var(--available-width),calc(100vw-1rem))] overflow-y-auto"
      >
        <PopoverTitle className="sr-only">React to message</PopoverTitle>
        {open && (
          <EmojiPicker
            roomId={roomId}
            choose={(entry) => choose(entry.type === "custom" ? entry.item.url : entry.emoji)}
          />
        )}
        <details className="border-t pt-2">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Enter a reaction
          </summary>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (key.trim()) choose(key.trim());
            }}
          >
            <Input
              aria-label="Custom reaction"
              placeholder="Emoji or mxc:// URI"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <Button type="submit" disabled={!key.trim()}>
              React
            </Button>
          </form>
        </details>
      </PopoverContent>
    </Popover>
  );
}
