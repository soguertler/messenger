import { useMessengerSession } from "@/session-context";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { DialogContent, DialogTitle, buttonVariants } from "@messenger/shadcn/ui";
import type { MediaSource } from "@/lib/types";
import { useMessengerComponents } from "@/globals";

export interface DownloadDialogProps {
  name: string;
  source: MediaSource;
}

export function DownloadDialog({ name, source }: DownloadDialogProps) {
  const { client } = useMessengerSession();
  const { Button } = useMessengerComponents();
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    setUrl(undefined);
    setFailed(false);
    client
      .attachment(source)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob.slice(0, blob.size, "application/octet-stream"));
        setUrl(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attempt, client, source]);

  return (
    <DialogContent>
      <DialogTitle className="pe-8 wrap-anywhere">{name}</DialogTitle>
      {url ? (
        <a
          className={buttonVariants({ className: "justify-self-start" })}
          href={url}
          download={name}
        >
          <Download aria-hidden />
          Download file
        </a>
      ) : failed ? (
        <>
          <p role="status">Couldn’t load this file.</p>
          <Button onClick={() => setAttempt(attempt + 1)}>Retry</Button>
        </>
      ) : (
        <p role="status">Preparing download…</p>
      )}
    </DialogContent>
  );
}
