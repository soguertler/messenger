import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { callStatsWindowMs, type CallConnectionSample } from "@/lib/call/connection-stats";

const qualityLabels = {
  excellent: "Excellent",
  good: "Good",
  poor: "Poor",
  lost: "Connection lost",
  unknown: "Unavailable",
};

export interface ConnectionDetailsProps {
  samples: readonly CallConnectionSample[];
  encrypted: boolean;
}

export function ConnectionDetails({ samples, encrypted }: ConnectionDetailsProps) {
  const { Button } = useMessengerComponents();
  const latest = samples.at(-1);
  const latency = samples.flatMap(({ latencyMs, time }) =>
    latencyMs === undefined ? [] : [{ value: latencyMs, time }],
  );
  const average = latency.length
    ? latency.reduce((sum, point) => sum + point.value, 0) / latency.length
    : undefined;
  const formatMs = (value: number | undefined) =>
    value === undefined ? "—" : `${Math.round(value)} ms`;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            aria-label="Call connection details"
            className="group h-auto min-w-0 justify-self-start px-1 py-0 text-left text-primary"
          >
            <span className="font-semibold">
              <span className="group-hover:hidden group-data-popup-open:hidden">In call</span>
              <span className="hidden group-hover:inline group-data-popup-open:inline">
                Call details
              </span>
            </span>
          </Button>
        }
      />
      <PopoverContent
        side="top"
        align="start"
        sideOffset={10}
        className="w-72 max-w-[calc(100vw-1rem)] gap-3 p-3"
      >
        <PopoverTitle>Call connection</PopoverTitle>
        <div className="grid gap-1">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>Round-trip latency</span>
            <span>Last 2 min</span>
          </div>
          {latency.length ? (
            <LatencyChart points={latency} />
          ) : (
            <p className="grid h-20 place-items-center rounded-md bg-muted text-xs text-muted-foreground">
              {latest ? "Latency unavailable" : "Collecting connection stats…"}
            </p>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
          <div>
            <dt className="text-muted-foreground">Latest latency</dt>
            <dd className="font-medium tabular-nums">{formatMs(latest?.latencyMs)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Average latency</dt>
            <dd className="font-medium tabular-nums">{formatMs(average)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Connection quality</dt>
            <dd className="font-medium">{qualityLabels[latest?.quality ?? "unknown"]}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Microphone jitter</dt>
            <dd className="font-medium tabular-nums">{formatMs(latest?.jitterMs)}</dd>
          </div>
          {latest?.region && (
            <div className="col-span-2">
              <dt className="text-muted-foreground">Media server region</dt>
              <dd className="font-medium">{latest.region}</dd>
            </div>
          )}
        </dl>
        <div className="flex items-center gap-1.5 border-t pt-2 text-xs text-muted-foreground">
          {encrypted ? (
            <LockKeyhole className="size-3.5 text-primary" aria-hidden />
          ) : (
            <LockKeyholeOpen className="size-3.5" aria-hidden />
          )}
          {encrypted ? "End-to-end encrypted" : "End-to-end encryption off"}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function LatencyChart({ points }: { points: readonly { value: number; time: number }[] }) {
  const max = Math.max(20, Math.ceil(Math.max(...points.map(({ value }) => value)) / 20) * 20);
  const end = points.at(-1)?.time ?? 0;
  const coordinates = points.map(({ value, time }) => ({
    x: Math.max(0, 214 * (1 - (end - time) / callStatsWindowMs)),
    y: 66 * (1 - value / max) + 6,
  }));
  const last = coordinates.at(-1);
  return (
    <svg
      viewBox="0 0 250 78"
      role="img"
      aria-label="Round-trip latency over the last two minutes"
      className="h-20 w-full rounded-md bg-muted px-1.5 text-primary"
    >
      <path d="M0 6H218 M0 39H218 M0 72H218" className="stroke-border" />
      <polyline
        points={coordinates.map(({ x, y }) => `${x},${y}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {last && <circle cx={last.x} cy={last.y} r="2" fill="currentColor" />}
      <g className="fill-muted-foreground" fontSize="9">
        <text x="221" y="11">
          {max}
        </text>
        <text x="221" y="41">
          {max / 2}
        </text>
        <text x="221" y="74">
          0
        </text>
      </g>
    </svg>
  );
}
