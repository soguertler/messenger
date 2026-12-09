import { createContext, useContext, type ReactNode } from "react";
import { find } from "linkifyjs";
import type { MarkdownTextPattern } from "@/lib/linkify-message";
import { matrixLinkTarget, matrixPermalink, type MatrixLinkTarget } from "@/lib/matrix-link";

export interface TextLinkProps {
  href: string;
  children?: ReactNode;
  title?: string | undefined;
}

const serverName = String.raw`(?:\[[a-f0-9:.]+\]|[a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::\d+)?`;

export function matrixPattern(localpart: string, uriKind: string): MarkdownTextPattern {
  const reference = new RegExp(
    String.raw`(?<![\p{L}\p{N}_/@#])(?:${localpart}):${serverName}(?![\p{L}\p{N}_-])`,
    "giu",
  );
  const uri = new RegExp(String.raw`(?<![\p{L}\p{N}_:/])matrix:(?:${uriKind})/[^\s<>"(),]+`, "giu");
  return function* (text) {
    for (const match of text.matchAll(reference)) {
      yield {
        kind: "link",
        start: match.index,
        end: match.index + match[0].length,
        href: matrixPermalink(match[0]),
      };
    }
    for (const match of text.matchAll(uri)) {
      const href = match[0].replace(/[.!;]+$/, "");
      if (matrixLinkTarget(href))
        yield { kind: "link", start: match.index, end: match.index + href.length, href };
    }
  };
}

export const findWebAndEmailLinks: MarkdownTextPattern = function* (text) {
  for (const { href, start, end } of find(text, { defaultProtocol: "https" })) {
    if (/^(?:https?:\/\/|mailto:)/i.test(href)) yield { kind: "link", start, end, href };
  }
};

export const MatrixLinkContext = createContext<((target: MatrixLinkTarget) => void) | undefined>(
  undefined,
);

export function MatrixLink({ target, ...props }: TextLinkProps & { target: MatrixLinkTarget }) {
  const open = useContext(MatrixLinkContext);
  return (
    <a
      {...props}
      onClick={(event) => {
        if (!open || event.defaultPrevented) return;
        event.preventDefault();
        open(target);
      }}
    />
  );
}
