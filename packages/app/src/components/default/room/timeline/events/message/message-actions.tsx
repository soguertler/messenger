import { SourceAction } from "@/components/default/room/timeline/events/message/actions/source";
import { ReactAction } from "@/components/default/room/timeline/events/message/actions/react";
import type { ComponentType } from "react";
import type { EventItemProps } from "@/components/default/room/timeline";
import { CopyAction } from "@/components/default/room/timeline/events/message/actions/copy";
import { DownloadAction } from "@/components/default/room/timeline/events/message/actions/download";

export type MessageActionProps = Pick<EventItemProps, "event"> & {
  onReact?: ((key: string) => void) | undefined;
};
export type MessageActionComponents = Readonly<
  Record<string, ComponentType<MessageActionProps> | null>
>;

export interface MessageActionsProps extends MessageActionProps {
  components?: MessageActionComponents;
}

export const defaultMessageActions = {
  React: ReactAction,
  Copy: CopyAction,
  Download: DownloadAction,
  Source: SourceAction,
} satisfies MessageActionComponents;

export function MessageActions({
  components = defaultMessageActions,
  ...props
}: MessageActionsProps) {
  return (
    <div className="message-actions" role="group" aria-label="Message actions">
      {Object.entries(components).map(([key, Action]) => Action && <Action key={key} {...props} />)}
    </div>
  );
}
