import type { Element, ElementContent, Root, Text } from "hast";
import { defaultUrlTransform } from "react-markdown";
import { matrixLinkTarget } from "@/lib/matrix-link";

export type MarkdownTextMatch = { start: number; end: number } & (
  | { kind: "link"; href: string }
  | { kind: "emoji"; url: string; alt?: string }
);

export type MarkdownTextPattern = (text: string) => Iterable<MarkdownTextMatch>;

export function markdownLinkUrl(url: string) {
  return /^matrix:/i.test(url) && matrixLinkTarget(url) ? url : defaultUrlTransform(url);
}

function autolinkText(text: Text, patterns: readonly MarkdownTextPattern[]): ElementContent[] {
  const matches = patterns
    .flatMap((find) => Array.from(find(text.value)))
    .sort((a, b) => a.start - b.start);
  if (!matches.length) return [text];
  const nodes: ElementContent[] = [];
  let offset = 0;
  for (const match of matches) {
    const { start, end } = match;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < offset ||
      end <= start ||
      end > text.value.length
    )
      continue;
    if (start > offset) nodes.push({ type: "text", value: text.value.slice(offset, start) });
    const label = text.value.slice(start, end);
    nodes.push(
      match.kind === "link"
        ? {
            type: "element",
            tagName: "a",
            properties: { href: match.href },
            children: [{ type: "text", value: label }],
          }
        : {
            type: "element",
            tagName: "img",
            properties: { src: match.url, alt: match.alt ?? label, dataMxEmoticon: true },
            children: [],
          },
    );
    offset = end;
  }
  if (offset < text.value.length) nodes.push({ type: "text", value: text.value.slice(offset) });
  return nodes;
}

function autolinkChildren(parent: Root | Element, patterns: readonly MarkdownTextPattern[]) {
  for (let index = parent.children.length - 1; index >= 0; index--) {
    const child = parent.children[index]!;
    if (child.type === "text") {
      const nodes = autolinkText(child, patterns);
      if (nodes[0] !== child) parent.children.splice(index, 1, ...nodes);
    } else if (child.type === "element" && !["a", "code", "pre"].includes(child.tagName)) {
      autolinkChildren(child, patterns);
    }
  }
}

export function autolinkMarkdown(patterns: readonly MarkdownTextPattern[]) {
  return (root: Root) => autolinkChildren(root, patterns);
}
