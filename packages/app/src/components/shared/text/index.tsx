import type { ComponentType, ReactNode } from "react";
import { autolinkMarkdown, markdownLinkUrl, type MarkdownTextPattern } from "@/lib/linkify-message";
import Markdown, { type Components, type Options } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { EmailLink, registerEmailLink } from "@/components/shared/text/email-link";
import { RoomLink, registerRoomLink, type RoomLinkProps } from "@/components/shared/text/room-link";
import { UserLink, registerUserLink, type UserLinkProps } from "@/components/shared/text/user-link";
import { WebLink, registerWebLink, type WebLinkProps } from "@/components/shared/text/web-link";
import type { TextLinkProps } from "@/components/shared/text/links";
import {
  CustomEmoji,
  registerEmoji,
  type CustomEmojiProps,
} from "@/components/shared/custom-emoji";
import { isMxc } from "@/lib/media-packs";

const emojiSchema = {
  ...defaultSchema,
  attributes: { ...defaultSchema.attributes, img: ["src", "alt", "title", "dataMxEmoticon"] },
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.["href"] ?? []), "matrix"],
    src: ["mxc"],
  },
};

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

export interface TextImageProps extends Pick<CustomEmojiProps, "url" | "alt" | "title"> {
  formatted: boolean;
  marked: boolean;
}

export interface MatrixMarkdownExtension {
  find?: MarkdownTextPattern;
  // Return undefined to let the next registration handle the element.
  renderLink?: (props: TextLinkProps) => ReactNode | undefined;
  renderImage?: (props: TextImageProps) => ReactNode | undefined;
  remarkPlugins?: Options["remarkPlugins"];
  rehypePlugins?: Options["rehypePlugins"];
  components?: Components;
}

export interface MatrixMarkdownProps {
  text: string;
  formatted?: boolean;
  className?: string;
  title?: string;
  openWebLinksInNewTab?: boolean;
  // Earlier extensions win tied text matches and component overrides.
  extensions?: readonly MatrixMarkdownExtension[];
  components?: {
    RoomLink?: ComponentType<RoomLinkProps>;
    UserLink?: ComponentType<UserLinkProps>;
    WebLink?: ComponentType<WebLinkProps>;
    EmailLink?: ComponentType<TextLinkProps>;
    Emoji?: ComponentType<CustomEmojiProps>;
  };
}

export function MatrixMarkdown({
  text,
  formatted = false,
  className,
  title,
  openWebLinksInNewTab = false,
  extensions = [],
  components: {
    RoomLink: Room = RoomLink,
    UserLink: User = UserLink,
    WebLink: Web = WebLink,
    EmailLink: Email = EmailLink,
    Emoji = CustomEmoji,
  } = {},
}: MatrixMarkdownProps) {
  const registrations = [
    ...extensions,
    registerRoomLink(Room),
    registerUserLink(User),
    registerEmailLink(Email),
    registerWebLink(Web, openWebLinksInNewTab),
    registerEmoji(Emoji),
  ];
  const patterns = [...new Set(registrations.flatMap(({ find }) => (find ? [find] : [])))];
  const remarkPlugins = registrations.flatMap((extension) => extension.remarkPlugins ?? []);
  const rehypePlugins = registrations.flatMap((extension) => extension.rehypePlugins ?? []);
  const htmlPlugins: NonNullable<Options["rehypePlugins"]> = [
    ...(formatted ? [rehypeRaw] : []),
    [autolinkMarkdown, patterns],
    ...rehypePlugins,
  ];
  if (formatted || remarkPlugins.length || rehypePlugins.length)
    htmlPlugins.push([rehypeSanitize, emojiSchema]);
  const elementComponents: Components = Object.assign(
    {},
    ...registrations.map((extension) => extension.components).reverse(),
  );
  const allowedElements = [
    ...elements,
    ...Object.keys(elementComponents).filter((tag) => defaultSchema.tagNames?.includes(tag)),
  ];

  return (
    <div
      className={className ? `message-body ${className}` : "message-body"}
      data-formatted={formatted || undefined}
      title={title}
    >
      <Markdown
        allowedElements={allowedElements}
        unwrapDisallowed
        remarkPlugins={formatted ? [formattedHtml, ...remarkPlugins] : remarkPlugins}
        rehypePlugins={htmlPlugins}
        skipHtml={!formatted}
        urlTransform={(url, key) => {
          if (key === "src") return isMxc(url) ? url : "";
          return key === "href" ? markdownLinkUrl(url) : "";
        }}
        components={{
          a({ href, children, title }) {
            if (href) {
              for (const { renderLink } of registrations) {
                const rendered = renderLink?.({ href, children, title });
                if (rendered !== undefined) return rendered;
              }
            }
            return (
              <a href={href} title={title}>
                {children}
              </a>
            );
          },
          img({ node, src, alt, title }) {
            if (isMxc(src)) {
              const marked = Object.hasOwn(node?.properties ?? {}, "dataMxEmoticon");
              for (const { renderImage } of registrations) {
                const rendered = renderImage?.({
                  url: src,
                  alt: alt ?? "Custom emoji",
                  title,
                  formatted,
                  marked,
                });
                if (rendered !== undefined) return rendered;
              }
            }
            return alt ? <span>{alt}</span> : null;
          },
          ...elementComponents,
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}

export { MatrixMarkdown as Text };
