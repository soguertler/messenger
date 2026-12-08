import type { EventRendererProps } from "@/components/default/room/timeline";

export function DebugEvent({ event }: EventRendererProps) {
  return (
    <details className="mx-3 my-1 text-sm">
      <summary className="cursor-pointer break-all font-mono">
        {event.type} · {event.sender}
      </summary>
      <pre className="overflow-x-auto rounded bg-muted p-2">{JSON.stringify(event, null, 2)}</pre>
    </details>
  );
}
