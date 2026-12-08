import { useState, type ComponentType, type RefObject } from "react";
import type { RoomWidget } from "@messenger/bindings/client";
import type { CallTile } from "@/lib/call/participants";
import type { ParticipantAudioControls } from "@/hooks/use-room-call";
import { ParticipantTile, type ParticipantTileProps } from "@/components/default/room/call/tile";
import { WidgetTile, type WidgetTileProps } from "@/components/default/room/call/widget/tile";

export interface CallStageFocus {
  kind: "participant" | "widget";
  id: string;
}

export interface CallStageProps {
  roomId: string;
  tiles: readonly CallTile[];
  participantAudio?: ParticipantAudioControls | undefined;
  portalContainer?: RefObject<HTMLElement | null> | undefined;
  widgets?: readonly RoomWidget[];
  removeWidget?: (id: string) => void;
  focus?: {
    current: CallStageFocus | undefined;
    select: (tile: CallStageFocus | undefined) => void;
  };
  components?: {
    Tile?: ComponentType<ParticipantTileProps>;
    Widget?: ComponentType<WidgetTileProps>;
  };
}

export function CallStage({
  roomId,
  tiles,
  participantAudio,
  portalContainer,
  widgets = [],
  focus,
  removeWidget,
  components: { Tile = ParticipantTile, Widget = WidgetTile } = {},
}: CallStageProps) {
  const [localFocus, setLocalFocus] = useState<CallStageFocus>();
  const current = focus ? focus.current : localFocus;
  const select = focus?.select ?? setLocalFocus;
  const entries = [
    ...tiles.map((tile) => ({ kind: "participant" as const, id: tile.id, tile })),
    ...widgets.map((widget) => ({ kind: "widget" as const, id: widget.id, widget })),
  ];
  const focused = entries.find(({ kind, id }) => kind === current?.kind && id === current.id);
  const columns = Math.max(1, Math.ceil(Math.sqrt(entries.length)));
  const gridTemplateColumns = focused
    ? `repeat(${Math.max(1, entries.length - 1)}, minmax(0, 1fr))`
    : `repeat(auto-fit, minmax(min(100%, max(8rem, calc((100% - ${(columns - 1) * 0.5}rem) / ${columns}))), 1fr))`;

  return (
    <div
      role="group"
      aria-label="Call participants"
      className="relative flex min-h-0 flex-1 flex-col gap-2 overflow-auto rounded-xl bg-muted/50 p-2"
    >
      <div
        className="grid min-h-0 flex-1 auto-rows-[minmax(6rem,1fr)] gap-2"
        style={{
          gridTemplateColumns,
          ...(focused && {
            gridTemplateRows:
              entries.length > 1 ? "minmax(6rem,1fr) clamp(4.5rem,22%,7.5rem)" : "minmax(6rem,1fr)",
          }),
        }}
      >
        {entries.map((entry) => {
          const featured = focused === entry;
          const compact = !!focused && !featured;
          const onSelect = () => select(featured ? undefined : { kind: entry.kind, id: entry.id });
          return (
            <div
              key={entry.kind + ":" + entry.id}
              className={`relative flex min-h-0 min-w-0 flex-col ${featured ? "col-span-full row-start-1" : compact ? "row-start-2 w-full max-w-52 justify-self-center" : ""}`}
              {...(compact && { role: "group", "aria-label": "Other participant" })}
            >
              {"tile" in entry ? (
                <Tile
                  tile={entry.tile}
                  roomId={roomId}
                  featured={featured}
                  compact={compact}
                  onSelect={onSelect}
                  audio={participantAudio}
                  portalContainer={portalContainer}
                />
              ) : (
                <Widget
                  key={entry.widget.url + ":" + entry.widget.waitForLoad}
                  roomId={roomId}
                  widget={entry.widget}
                  compact={compact}
                  featured={featured}
                  onFocus={onSelect}
                  onRemove={removeWidget ? () => removeWidget(entry.id) : undefined}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
