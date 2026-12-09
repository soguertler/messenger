import { linkifyMessage } from "@/lib/linkify-message";
import Markdown, { defaultUrlTransform } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { CustomEmoji } from "@/components/shared/custom-emoji";
import { isMxc } from "@/lib/media-packs";
import { matrixRoomTarget } from "@/lib/matrix-room-link";

const emojiSchema = {
  ...defaultSchema,
  attributes: { ...defaultSchema.attributes, img: ["src", "alt", "title", "dataMxEmoticon"] },
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.["href"] ?? []), "matrix"],
    src: ["mxc"],
  },
};
import type { TimelineEvent } from "@/lib/types";

const elements = [
  "img",
  "div",
  "span",
  "p",
  "br",
  "em",
  "strong",
  "b",
  "i",
  "del",
  "s",
  "blockquote",
  "code",
  "pre",
  "ul",
  "ol",
  "li",
  "a",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
];
function formattedHtml() {
  return (_tree: unknown, file: { toString(): string }) => ({
    type: "root" as const,
    children: [{ type: "html" as const, value: file.toString() }],
  });
}

export interface TextMessageProps {
  content: TimelineEvent["content"];
}

export function TextMessage({ content }: TextMessageProps) {
  const { format, formatted_body, body } = content;
  const formatted =
    format === "org.matrix.custom.html" && typeof formatted_body === "string"
      ? formatted_body
      : undefined;

  return (
    <div className="message-body" data-formatted={formatted !== undefined || undefined}>
      <Markdown
        allowedElements={elements}
        unwrapDisallowed
        remarkPlugins={formatted !== undefined ? [formattedHtml] : []}
        rehypePlugins={
          formatted !== undefined
            ? [rehypeRaw, linkifyMessage, [rehypeSanitize, emojiSchema]]
            : [linkifyMessage]
        }
        skipHtml={!formatted}
        urlTransform={(url, key) => {
          if (key === "src") return isMxc(url) ? url : "";
          if (key === "href" && /^matrix:/i.test(url) && matrixRoomTarget(url)) return url;
          return defaultUrlTransform(url);
        }}
        components={{
          img({ node, src, alt, title }) {
            if (!node || !Object.hasOwn(node.properties, "dataMxEmoticon") || !isMxc(src))
              return alt ? <span>{alt}</span> : null;
            return <CustomEmoji url={src} alt={alt ?? "Custom emoji"} title={title} />;
          },
        }}
      >
        {formatted ?? (typeof body === "string" ? body : "Message unavailable")}
      </Markdown>
    </div>
  );
}
