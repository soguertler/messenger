import type { ComponentType } from "react";
import { findWebAndEmailLinks, type TextLinkProps } from "@/components/shared/text/links";
import type { MatrixMarkdownExtension } from "@/components/shared/text";

export function EmailLink(props: TextLinkProps) {
  return <a {...props} />;
}

export function registerEmailLink(Email: ComponentType<TextLinkProps>): MatrixMarkdownExtension {
  return {
    find: findWebAndEmailLinks,
    renderLink(props) {
      return /^mailto:/i.test(props.href) ? <Email {...props} /> : undefined;
    },
  };
}
