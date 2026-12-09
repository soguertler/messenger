import type { Element, ElementContent, Root, Text } from "hast";

export type MarkdownTextMatch = { start: number; end: number } & (
  | { kind: "link"; href: string }
  | { kind: "emoji"; url: string; alt?: string }
);

export type MarkdownTextPattern = (text: string) => Iterable<MarkdownTextMatch>;

function matchElement(match: MarkdownTextMatch, label: string): Element {
  if (match.kind === "link") {
    return {
      type: "element",
      tagName: "a",
      properties: { href: match.href },
      children: [{ type: "text", value: label }],
    };
  }
  return {
    type: "element",
    tagName: "img",
    properties: { src: match.url, alt: match.alt ?? label, dataMxEmoticon: true },
    children: [],
  };
}

function expandText(
  node: Text,
  patterns: readonly MarkdownTextPattern[],
): ElementContent[] | undefined {
  const { value } = node;
  const matches = patterns
    .flatMap((find) => Array.from(find(value)))
    .filter(
      ({ start, end }) =>
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 0 &&
        end > start &&
        end <= value.length,
    )
    .sort((a, b) => a.start - b.start);
  if (!matches.length) return undefined;

  const children: ElementContent[] = [];
  let offset = 0;
  for (const match of matches) {
    if (match.start < offset) continue;
    if (match.start > offset)
      children.push({ type: "text", value: value.slice(offset, match.start) });
    children.push(matchElement(match, value.slice(match.start, match.end)));
    offset = match.end;
  }
  if (offset < value.length) children.push({ type: "text", value: value.slice(offset) });
  return children;
}

const literalElements = new Set(["a", "code", "pre"]);

export function autolinkMarkdown(patterns: readonly MarkdownTextPattern[]) {
  return function visit(root: Root | Element) {
    const pending: { node: Root | Element; depth: number }[] = [{ node: root, depth: 0 }];
    while (pending.length) {
      const { node: parent, depth } = pending.pop()!;
      if (depth >= 64) throw new RangeError("Message nesting limit exceeded");
      for (let index = parent.children.length - 1; index >= 0; index--) {
        const child = parent.children[index]!;
        if (child.type === "text") {
          const replacement = expandText(child, patterns);
          if (replacement) parent.children.splice(index, 1, ...replacement);
        } else if (child.type === "element" && !literalElements.has(child.tagName)) {
          pending.push({ node: child, depth: depth + 1 });
        }
      }
    }
  };
}
