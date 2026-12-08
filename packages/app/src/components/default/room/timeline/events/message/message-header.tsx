import type { ReactNode } from "react";

export interface MessageHeaderProps {
  sender: ReactNode;
  timestamp: number;
}

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function MessageHeader({ sender, timestamp }: MessageHeaderProps) {
  const time = new Date(timestamp);
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      {sender}
      {Number.isFinite(time.getTime()) && (
        <time
          dateTime={time.toISOString()}
          title={time.toLocaleString()}
          className="text-xs text-muted-foreground"
        >
          {clock.format(time)}
        </time>
      )}
    </div>
  );
}
