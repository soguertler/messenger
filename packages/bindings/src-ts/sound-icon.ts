import { z } from "zod";

export const soundIconKey = "io.github.soguertler.messenger.sound_icon";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export const soundIconSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("unicode"),
    emoji: z
      .string()
      .max(64)
      .refine(
        (value) =>
          /^(?:\p{Emoji}|\u200d|\ufe0f|\u20e3|[\u{e0020}-\u{e007f}])+$/u.test(value) &&
          /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value) &&
          [...graphemes.segment(value)].length === 1,
      ),
  }),
  z.object({
    type: z.literal("custom"),
    url: z
      .string()
      .max(2048)
      .regex(/^mxc:\/\/[^/\s?#]+\/[a-zA-Z0-9_-]+$/),
    alt: z.string().trim().min(1).max(128),
  }),
]);

export type SoundIcon = z.infer<typeof soundIconSchema>;
