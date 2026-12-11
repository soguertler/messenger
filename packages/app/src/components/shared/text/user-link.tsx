import { UserMenu } from "@/components/shared/user-menu";
import type { ComponentType } from "react";
import { MatrixLink, matrixPattern, type TextLinkProps } from "@/components/shared/text/links";
import type { MatrixMarkdownExtension } from "@/components/shared/text";
import { matrixLinkTarget, type MatrixUserTarget } from "@/lib/matrix-link";

export interface UserLinkProps extends TextLinkProps {
  target: MatrixUserTarget;
}

const findUserLinks = matrixPattern(String.raw`@[a-z0-9._=+/-]+`, "u|user");

export function UserLink(props: UserLinkProps) {
  return (
    <UserMenu userId={props.target.id}>
      <span>
        <MatrixLink {...props} />
      </span>
    </UserMenu>
  );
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
