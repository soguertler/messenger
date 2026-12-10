import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Paperclip, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { failure } from "@/lib/matrix";

export function ChatDropTarget({
  children,
  attach,
}: {
  children: ReactNode;
  attach?: ((files: File[]) => void) | undefined;
}) {
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);
  function filesOnly(event: DragEvent) {
    return event.dataTransfer.types.includes("Files");
  }

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragEnter={(event) => {
        if (!filesOnly(event)) return;
        event.preventDefault();
        if (!attach) return;
        depth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (!filesOnly(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = attach ? "copy" : "none";
      }}
      onDragLeave={() => {
        if (depth.current > 0) depth.current -= 1;
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        if (!filesOnly(event)) return;
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length) attach?.(files);
      }}
    >
      {children}
      {attach && dragging && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-lg border-2 border-dashed border-primary bg-background/90 font-medium text-primary"
        >
          Drop files to attach
        </div>
      )}
    </div>
  );
}

export function AttachmentsDialog({
  initialFiles,
  roomName,
  send,
  close,
}: {
  initialFiles: File[];
  roomName: string;
  send: (file: File, transactionId: string) => Promise<unknown>;
  close: () => void;
}) {
  const { Button } = useMessengerComponents();
  const [files, setFiles] = useState(() =>
    initialFiles.map((file) => ({ file, transactionId: crypto.randomUUID() })),
  );
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const validation =
    files.length > 5
      ? "Choose up to five files at a time."
      : files.some(({ file }) => !file.size || file.size > 20 * 1024 * 1024)
        ? "Each file must be between 1 byte and 20 MiB."
        : "";

  async function submit() {
    if (pending || validation || !files.length) return;
    setPending(true);
    setErrors([]);
    const failed: typeof files = [];
    const messages: string[] = [];
    for (const entry of files) {
      const { file, transactionId } = entry;
      try {
        await send(file, transactionId);
      } catch (error) {
        failed.push(entry);
        messages.push(`${file.name}: ${failure(error)}`);
      }
    }
    if (!failed.length) close();
    else {
      setFiles(failed);
      setErrors(messages);
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <DialogContent showCloseButton={!pending}>
        <DialogTitle>Send attachments</DialogTitle>
        <DialogDescription>Send to {roomName}.</DialogDescription>
        <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border">
          {files.map(({ file, transactionId }) => (
            <li key={transactionId} className="flex items-center gap-2 px-3 py-1.5">
              <Paperclip aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-sm" title={file.name}>
                {file.name}
              </span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove ${file.name}`}
                disabled={pending}
                onClick={() => {
                  if (files.length === 1) close();
                  else setFiles(files.filter((entry) => entry.transactionId !== transactionId));
                }}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        {(validation || errors.length > 0) && (
          <p role="alert" className="wrap-anywhere text-sm text-destructive">
            {validation || errors.join("\n")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={close}>
            Cancel
          </Button>
          <Button type="button" disabled={pending || !!validation} onClick={() => void submit()}>
            {pending
              ? "Sending attachments…"
              : files.length === 1
                ? "Send file"
                : `Send ${files.length} files`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
