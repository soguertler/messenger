import type { ComponentType } from "react";
import { MatrixLink, matrixPattern, type TextLinkProps } from "@/components/shared/text/links";
import type { MatrixMarkdownExtension } from "@/components/shared/text";
import { matrixLinkTarget, type MatrixRoomTarget } from "@/lib/matrix-link";

export interface RoomLinkProps extends TextLinkProps {
  target: MatrixRoomTarget;
}

const findRoomLinks = matrixPattern(
  String.raw`#[^\s:#<>"()[\]{},\0\p{Cs}]+|![a-z0-9_-]+`,
  "r|room|roomid",
);

export function RoomLink(props: RoomLinkProps) {
  return <MatrixLink {...props} />;
}

export function registerRoomLink(Room: ComponentType<RoomLinkProps>): MatrixMarkdownExtension {
  return {
    find: findRoomLinks,
    renderLink(props) {
      const target = matrixLinkTarget(props.href);
      return target?.kind === "room" ? <Room {...props} target={target} /> : undefined;
    },
  };
}
