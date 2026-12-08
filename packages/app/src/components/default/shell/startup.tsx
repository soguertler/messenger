import { Progress } from "@messenger/shadcn/ui";
import { MessagesSquare } from "lucide-react";
import type { StartupStage } from "@/lib/matrix";

export interface StartupProps {
  stage: StartupStage;
}

const stages = {
  app: { value: 0, label: "Starting Messenger…" },
  session: { value: 0, label: "Checking for a saved session…" },
  storage: { value: 25, label: "Opening local storage…" },
  matrix: { value: 50, label: "Restoring your Matrix session…" },
  rooms: { value: 75, label: "Loading cached rooms…" },
  ready: { value: 100, label: "Ready" },
} as const;

export function Startup({ stage }: StartupProps) {
  const { value, label } = stages[stage];
  return (
    <div className="m-auto grid w-64 max-w-[85vw] justify-items-center gap-4">
      <MessagesSquare aria-hidden className="size-8 text-primary" />
      <Progress
        value={value}
        aria-label="Messenger startup"
        aria-valuetext={label}
        className="w-full [&_[data-slot=progress-indicator]]:transition-[width] [&_[data-slot=progress-indicator]]:duration-200 motion-reduce:[&_[data-slot=progress-indicator]]:transition-none"
      />
      <p role="status" className="text-center text-sm text-muted-foreground">
        {label}
      </p>
    </div>
  );
}
