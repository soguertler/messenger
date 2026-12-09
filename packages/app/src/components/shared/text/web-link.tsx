import type { ComponentType } from "react";
import { findWebAndEmailLinks, type TextLinkProps } from "@/components/shared/text/links";
import type { MatrixMarkdownExtension } from "@/components/shared/text";

export interface WebLinkProps extends TextLinkProps {
  openInNewTab: boolean;
}

export function WebLink({ openInNewTab, ...props }: WebLinkProps) {
  return (
    <a
      {...props}
      target={openInNewTab ? "_blank" : undefined}
      rel={openInNewTab ? "noreferrer" : undefined}
    />
  );
}

export function registerWebLink(
  Web: ComponentType<WebLinkProps>,
  openInNewTab: boolean,
): MatrixMarkdownExtension {
  return {
    find: findWebAndEmailLinks,
    renderLink(props) {
      return <Web {...props} openInNewTab={openInNewTab && /^https?:\/\//i.test(props.href)} />;
    },
  };
}
