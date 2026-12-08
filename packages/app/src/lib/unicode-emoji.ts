import compact from "emojibase-data/en/compact.json";
import aliases from "emojibase-data/en/shortcodes/github.json";

interface EmojiData {
  hexcode: string;
  unicode: string;
  label: string;
  group?: number;
  tags?: string[];
  skins?: EmojiData[];
}

const shortcodes: Record<string, string | string[]> = aliases;

function entry(data: EmojiData, group: number) {
  const codes = [shortcodes[data.hexcode] ?? []].flat();
  // Match existing reaction keys by dropping redundant emoji presentation selectors.
  const emoji = data.unicode.replace(/(\p{Emoji_Presentation})\uFE0F/gu, "$1");
  return {
    id: `unicode:${emoji}`,
    type: "unicode" as const,
    emoji,
    label: data.label,
    group,
    aliases: codes,
    terms: [data.label, emoji, data.unicode, ...(data.tags ?? []), ...codes].join(" "),
  };
}

export const unicodeEmoji = (compact as EmojiData[]).flatMap((data) =>
  data.group === undefined || data.group === 2 ? [] : [entry(data, data.group)],
);

export const emojiSkinVariants = (compact as EmojiData[]).flatMap((data) =>
  (data.skins ?? []).flatMap((skin) => {
    const group = skin.group ?? data.group;
    return group === undefined ? [] : [entry(skin, group)];
  }),
);

export type UnicodeEmoji = (typeof unicodeEmoji)[number];
