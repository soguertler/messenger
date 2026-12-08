import { attachmentName } from "@/components/default/room/timeline/events/message/attachment/details";
import { useState, type ComponentType } from "react";
import { Download, type LucideIcon } from "lucide-react";
import { Dialog as DialogRoot, DialogTrigger } from "@messenger/shadcn/ui";
import { MessageActionButton } from "@/components/default/room/timeline/events/message/actions/action-button";
import { mediaSource } from "@messenger/bindings/client";
import type { MessageActionProps } from "@/components/default/room/timeline/events/message/message-actions";
import {
  DownloadDialog,
  type DownloadDialogProps,
} from "@/components/default/room/timeline/events/message/actions/download/dialog";

export interface DownloadActionProps extends MessageActionProps {
  icon?: LucideIcon;
  components?: { Dialog?: ComponentType<DownloadDialogProps> };
}

export function DownloadAction({
  event,
  icon = Download,
  components: { Dialog = DownloadDialog } = {},
}: DownloadActionProps) {
  const [attachment, setAttachment] = useState<DownloadDialogProps>();
  const { url, file } = event.content;
  const source = mediaSource(url, file);
  if (!source) return null;
  return (
    <DialogRoot
      onOpenChange={(open) =>
        setAttachment(open ? { source, name: attachmentName(event.content) } : undefined)
      }
    >
      <DialogTrigger render={<MessageActionButton icon={icon} label="Download attachment" />} />
      {attachment && <Dialog {...attachment} />}
    </DialogRoot>
  );
}
