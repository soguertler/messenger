import { Component, type ComponentType, type ReactNode } from "react";
import { autolinkMarkdown, type MarkdownTextPattern } from "@/lib/linkify-message";
import { matrixLinkTarget } from "@/lib/matrix-link";
import Markdown, { defaultUrlTransform, type Components, type Options } from "react-markdown";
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

function renderFirst<Props>(
  props: Props,
  renderers: readonly (((props: Props) => ReactNode) | undefined)[],
  fallback: ReactNode,
) {
  for (const render of renderers) {
    const result = render?.(props);
    if (result !== undefined) return result;
  }
  return fallback;
}

function safeMarkdownUrl(url: string, key: string) {
  if (key === "src") return isMxc(url) ? url : "";
  if (key !== "href") return "";
  return /^matrix:/i.test(url) && matrixLinkTarget(url) ? url : defaultUrlTransform(url);
}

function markdownOptions(
  registrations: readonly MatrixMarkdownExtension[],
  formatted: boolean,
): Options {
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

  const links = registrations.map(({ renderLink }) => renderLink);
  const images = registrations.map(({ renderImage }) => renderImage);
  return {
    allowedElements,
    unwrapDisallowed: true,
    remarkPlugins: formatted ? [formattedHtml, ...remarkPlugins] : remarkPlugins,
    rehypePlugins: htmlPlugins,
    skipHtml: !formatted,
    urlTransform: safeMarkdownUrl,
    components: {
      a({ href, children, title }) {
        const fallback = (
          <a href={href} title={title}>
            {children}
          </a>
        );
        return href ? renderFirst({ href, children, title }, links, fallback) : fallback;
      },
      img({ node, src, alt, title }) {
        const fallback = alt ? <span>{alt}</span> : null;
        if (!isMxc(src)) return fallback;
        return renderFirst(
          {
            url: src,
            alt: alt ?? "Custom emoji",
            title,
            formatted,
            marked: Object.hasOwn(node?.properties ?? {}, "dataMxEmoticon"),
          },
          images,
          fallback,
        );
      },
      ...elementComponents,
    },
  };
}

class MessageBoundary extends Component<{ children: ReactNode; fallback: string }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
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

  return (
    <div
      className={className ? `message-body ${className}` : "message-body"}
      data-formatted={formatted || undefined}
      title={title}
    >
      <MessageBoundary key={text} fallback={text}>
        <Markdown {...markdownOptions(registrations, formatted)}>{text}</Markdown>
      </MessageBoundary>
    </div>
  );
}

export { MatrixMarkdown as Text };
