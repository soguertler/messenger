import type { ComponentType } from "react";
import { MatrixLink, matrixPattern, type TextLinkProps } from "@/components/shared/text/links";
import type { MatrixMarkdownExtension } from "@/components/shared/text";
import { matrixLinkTarget, type MatrixRoomTarget } from "@/lib/matrix-link";

export interface RoomLinkProps extends TextLinkProps {
  target: MatrixRoomTarget;
}

const roomReferencePattern =
  /(?<![\p{L}\p{N}_/@#])(?:#[^\s:#<>"()[\]{},\0\p{Cs}]+|![a-z0-9_-]+):(?:\[[a-f0-9:.]+\]|[a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::\d+)?(?![\p{L}\p{N}_-])/giu;
const roomUriPattern = /(?<![\p{L}\p{N}_:/])matrix:(?:r|room|roomid)\/[^\s<>"(),]+/giu;
const findRoomLinks = matrixPattern(roomReferencePattern, roomUriPattern);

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
