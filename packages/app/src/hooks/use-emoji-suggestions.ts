import { useEffect, useState } from "react";
import { useMediaPacks } from "@/hooks/use-media-packs";
import { packItems } from "@/lib/media-packs";
import type { EmojiChoice } from "@/components/shared/emoji-picker";
import type { UnicodeEmoji } from "@/lib/unicode-emoji";

export function useEmojiSuggestions(roomId: string | undefined, query: string | undefined) {
  const [unicode, setUnicode] = useState<UnicodeEmoji[]>();
  const enabled = !!query;
  const { packs } = useMediaPacks(roomId ?? "", "emoji", !!roomId && enabled);
  useEffect(() => {
    if (!enabled || unicode) return;
    let active = true;
    void import("@/lib/unicode-emoji")
      .then(({ unicodeEmoji }) => {
        if (active) setUnicode(unicodeEmoji);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [enabled, unicode]);

  if (!query) return [];
  const entries = new Map<string, { shortcode: string; choice: EmojiChoice }>();
  for (const pack of packs) {
    for (const item of packItems(pack, "emoji")) {
      const shortcode = item.shortcode.toLowerCase();
      const id = JSON.stringify([shortcode, item.url]);
      if (shortcode.startsWith(query))
        entries.set(id, {
          shortcode: item.shortcode,
          choice: {
            id,
            type: "custom",
            item,
            label: item.label,
            pack: pack.roomName,
            terms: shortcode,
          },
        });
    }
  }
  for (const choice of unicode ?? []) {
    const shortcode =
      choice.aliases.find((alias) => alias === query) ??
      choice.aliases.find((alias) => alias.startsWith(query));
    if (shortcode) entries.set(choice.id, { shortcode, choice });
  }
  return [...entries.values()]
    .sort(
      (a, b) =>
        Number(b.shortcode.toLowerCase() === query) - Number(a.shortcode.toLowerCase() === query),
    )
    .slice(0, 8);
}
