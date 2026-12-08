import { Braces } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@messenger/shadcn/ui";
import { MessageActionButton } from "@/components/default/room/timeline/events/message/actions/action-button";
import type { MessageActionProps } from "@/components/default/room/timeline/events/message/message-actions";

function EventJson({ event }: Pick<MessageActionProps, "event">) {
  return (
    <pre
      tabIndex={0}
      aria-label="Event JSON"
      className="min-h-0 min-w-0 overflow-auto rounded-md bg-muted p-3 text-xs"
    >
      <code>{JSON.stringify(event, null, 2)}</code>
    </pre>
  );
}

export function SourceAction({ event }: MessageActionProps) {
  return (
    <Dialog>
      <DialogTrigger render={<MessageActionButton icon={Braces} label="View source" />} />
      <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-2xl">
        <DialogTitle>Message source</DialogTitle>
        <EventJson event={event} />
      </DialogContent>
    </Dialog>
  );
}
