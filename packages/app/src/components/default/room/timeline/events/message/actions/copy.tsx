import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { MessageActionButton } from "@/components/default/room/timeline/events/message/actions/action-button";
import type { MessageActionProps } from "@/components/default/room/timeline/events/message/message-actions";

export function CopyAction({ event }: MessageActionProps) {
  const [copyStatus, setCopyStatus] = useState("");
  const { body } = event.content;
  if (typeof body !== "string" || !body) return null;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Couldn’t copy message");
    }
  }

  return (
    <>
      <MessageActionButton
        label="Copy message"
        icon={copyStatus === "Copied" ? Check : Copy}
        onClick={() => copy(body)}
        onBlur={() => setCopyStatus("")}
      />
      <span
        aria-live="polite"
        className={copyStatus && copyStatus !== "Copied" ? "px-2 text-xs" : "sr-only"}
      >
        {copyStatus}
      </span>
    </>
  );
}
