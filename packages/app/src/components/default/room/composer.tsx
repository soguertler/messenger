import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@messenger/shadcn/ui";
import {
  EmojiPicker,
  type EmojiPickerProps,
  type EmojiChoice,
} from "@/components/shared/emoji-picker";
import { StickerPicker, type StickerPickerProps } from "@/components/default/room/sticker-picker";
import type { PackItem } from "@/lib/media-packs";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type ComponentType,
  type SubmitEvent,
} from "react";
import { CustomEmoji } from "@/components/shared/custom-emoji";
import { useEmojiSuggestions } from "@/hooks/use-emoji-suggestions";
import { editDraft, projectDraft } from "@/components/default/room/composer/emoji-input";
import type { Room } from "@/lib/types";
import { Paperclip, Send, SmilePlus, Sticker } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";

export interface ComposerProps {
  room: Room;
  draft: string;
  setDraft: (value: string) => void;
  sending: boolean;
  send: () => void;
  insertEmoji?: (item: PackItem, range?: { start: number; end: number }) => number | void;
  selectedEmoji?: ReadonlyMap<string, PackItem>;
  attachFiles?: (files: File[]) => void;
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
  selectedEmoji,
  sendSticker,
  attachFiles,
  components: { EmojiPicker: Picker = EmojiPicker, StickerPicker: Stickers = StickerPicker } = {},
}: ComposerProps) {
  const { Button, Textarea } = useMessengerComponents();
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [stickerSending, setStickerSending] = useState(false);
  const [stickerError, setStickerError] = useState("");
  const filePicker = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const nextCaret = useRef<number | undefined>(undefined);
  const [caret, setCaret] = useState<number>();
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string>();
  const [focused, setFocused] = useState(false);
  const [scroll, setScroll] = useState(0);
  const listId = useId();
  const projection = projectDraft(draft, selectedEmoji);
  const hasImages = projection.parts.some(({ emoji }) => emoji);
  const before = draft.slice(0, caret ?? draft.length);
  const match = /(?:^|\s):([a-zA-Z0-9_-]{1,100})$/.exec(before);
  const query =
    focused && !sending && !emojiOpen && match?.[1] !== dismissed
      ? match?.[1]?.toLowerCase()
      : undefined;
  const suggestions = useEmojiSuggestions(insertEmoji ? room.id : undefined, query);
  const selected = Math.min(active, Math.max(0, suggestions.length - 1));

  useLayoutEffect(() => {
    const element = input.current;
    const target = nextCaret.current;
    if (!element || target === undefined) return;
    nextCaret.current = undefined;
    const offset = projection.offsets.findIndex((position) => position >= target);
    const index = offset < 0 ? projection.value.length : offset;
    element.setSelectionRange(index, index);
    setScroll(element.scrollTop);
  });

  function rememberCaret(element: HTMLTextAreaElement) {
    setCaret(projection.offsets[element.selectionStart ?? projection.value.length] ?? draft.length);
    setScroll(element.scrollTop);
  }

  function copySelection(event: ClipboardEvent<HTMLTextAreaElement>) {
    const { selectionStart, selectionEnd } = event.currentTarget;
    if (!hasImages || selectionStart === null || selectionEnd === null) return;
    if (selectionStart === selectionEnd) return;
    const start = projection.offsets[selectionStart]!;
    const end = projection.offsets[selectionEnd]!;
    event.clipboardData.setData("text/plain", draft.slice(start, end));
    event.preventDefault();
    if (event.type === "cut") {
      nextCaret.current = start;
      setCaret(start);
      setDraft(draft.slice(0, start) + draft.slice(end));
    }
  }

  function pasteImages(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (!attachFiles) return;
    const images = Array.from(event.clipboardData.files).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (!images.length) return;
    event.preventDefault();
    attachFiles(images);
  }

  function choose(entry: EmojiChoice, replace = false) {
    const element = input.current;
    const start =
      replace && match
        ? before.length - match[1]!.length - 1
        : (projection.offsets[element?.selectionStart ?? projection.value.length] ?? draft.length);
    const end =
      replace && match
        ? before.length + (/^[a-zA-Z0-9_-]*:?/.exec(draft.slice(before.length))?.[0].length ?? 0)
        : (projection.offsets[element?.selectionEnd ?? projection.value.length] ?? draft.length);
    if (entry.type === "custom") {
      const position = insertEmoji?.(entry.item, { start, end });
      if (typeof position === "number") nextCaret.current = position;
    } else {
      const text = entry.emoji;
      nextCaret.current = start + text.length;
      setDraft(draft.slice(0, start) + text + draft.slice(end));
    }
    setCaret(nextCaret.current);
    setDismissed(undefined);
    setEmojiOpen(false);
    element?.focus();
  }

  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    send();
  }

  return (
    <footer className="shrink-0 border-t border-border p-3">
      <form className="flex items-end gap-2" onSubmit={handleSubmit}>
        <div className="relative min-w-0 flex-1">
          <Textarea
            ref={input}
            aria-label="Message"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={suggestions.length > 0}
            aria-controls={suggestions.length ? listId : undefined}
            aria-activedescendant={suggestions.length ? `${listId}-${selected}` : undefined}
            placeholder={"Message " + room.name}
            value={projection.value}
            disabled={sending}
            rows={1}
            className={`min-h-8 max-h-40 resize-none overflow-y-auto py-1 leading-6 [scrollbar-gutter:stable] ${hasImages ? "text-transparent caret-foreground selection:bg-primary/25" : ""}`}
            onFocus={(event) => {
              setFocused(true);
              rememberCaret(event.currentTarget);
            }}
            onBlur={() => setFocused(false)}
            onSelect={(event) => rememberCaret(event.currentTarget)}
            onScroll={(event) => setScroll(event.currentTarget.scrollTop)}
            onCopy={copySelection}
            onCut={copySelection}
            onPaste={pasteImages}
            onChange={(event) => {
              const { value, selectionStart } = event.currentTarget;
              const position = selectionStart ?? value.length;
              const edit = hasImages
                ? editDraft(draft, projection, value, position)
                : { value, caret: position };
              if (value !== projectDraft(edit.value, selectedEmoji).value)
                nextCaret.current = edit.caret;
              setCaret(edit.caret);
              setActive(0);
              setDismissed(undefined);
              setDraft(edit.value);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter" && event.shiftKey) return;
              if (event.key === "Enter" && !suggestions.length) {
                event.preventDefault();
                if (draft.trim() && !sending) event.currentTarget.form?.requestSubmit();
                return;
              }
              if (!suggestions.length) return;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setActive(
                  (selected + (event.key === "ArrowDown" ? 1 : -1) + suggestions.length) %
                    suggestions.length,
                );
              } else if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                choose(suggestions[selected]!.choice, true);
              } else if (event.key === "Escape") {
                event.preventDefault();
                setDismissed(match?.[1]);
              }
            }}
          />
          {hasImages && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-px overflow-hidden text-base leading-6 [scrollbar-gutter:stable] md:text-sm"
            >
              <div
                className="wrap-break-word whitespace-pre-wrap px-2.5 py-1"
                style={{ transform: `translateY(-${scroll}px)` }}
              >
                {projection.parts.map(({ text, emoji }, index) =>
                  emoji ? (
                    <span
                      key={index}
                      className="inline-block w-[1em] align-baseline text-center"
                      title={emoji.label}
                    >
                      <CustomEmoji
                        url={emoji.url}
                        alt=""
                        fallback="◇"
                        className="inline-block size-[1em] object-contain align-[-0.12em]"
                      />
                    </span>
                  ) : (
                    <span key={index}>{text}</span>
                  ),
                )}
              </div>
            </div>
          )}
          {suggestions.length > 0 && (
            <ul
              id={listId}
              role="listbox"
              aria-label="Emoji suggestions"
              className="absolute inset-x-0 bottom-full z-20 mb-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
            >
              {suggestions.map(({ shortcode, choice }, index) => (
                <li
                  key={choice.id}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={selected === index}
                  className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm ${selected === index ? "bg-accent text-accent-foreground" : ""}`}
                  onPointerMove={() => setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(choice, true)}
                >
                  <span aria-hidden className="w-6 shrink-0 text-center">
                    {choice.type === "custom" ? (
                      <CustomEmoji url={choice.item.url} alt="" fallback=":" />
                    ) : (
                      choice.emoji
                    )}
                  </span>
                  <span className="truncate">:{shortcode}:</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {attachFiles && (
          <>
            <input
              ref={filePicker}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                if (files.length) attachFiles(files);
              }}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Attach files"
              title="Attach files"
              onClick={() => filePicker.current?.click()}
            >
              <Paperclip aria-hidden />
            </Button>
          </>
        )}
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
            finalFocus={input}
            className="max-h-[var(--available-height)] w-96 max-w-[min(var(--available-width),calc(100vw-1rem))] overflow-y-auto"
          >
            <PopoverTitle className="sr-only">Emoji picker</PopoverTitle>
            {emojiOpen && (
              <Picker
                roomId={insertEmoji ? room.id : undefined}
                choose={(entry) => choose(entry)}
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
