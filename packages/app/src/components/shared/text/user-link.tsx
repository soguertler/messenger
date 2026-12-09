import type { ComponentType } from "react";
import { MatrixLink, matrixPattern, type TextLinkProps } from "@/components/shared/text/links";
import type { MatrixMarkdownExtension } from "@/components/shared/text";
import { matrixLinkTarget, type MatrixUserTarget } from "@/lib/matrix-link";

export interface UserLinkProps extends TextLinkProps {
  target: MatrixUserTarget;
}

const userReferencePattern =
  /(?<![\p{L}\p{N}_/@#])@[a-z0-9._=+/-]+:(?:\[[a-f0-9:.]+\]|[a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::\d+)?(?![\p{L}\p{N}_-])/giu;
const userUriPattern = /(?<![\p{L}\p{N}_:/])matrix:(?:u|user)\/[^\s<>"(),]+/giu;
const findUserLinks = matrixPattern(userReferencePattern, userUriPattern);

export function UserLink(props: UserLinkProps) {
  return <MatrixLink {...props} />;
}

export function registerUserLink(User: ComponentType<UserLinkProps>): MatrixMarkdownExtension {
  return {
    find: findUserLinks,
    renderLink(props) {
      const target = matrixLinkTarget(props.href);
      return target?.kind === "user" ? <User {...props} target={target} /> : undefined;
    },
  };
}
