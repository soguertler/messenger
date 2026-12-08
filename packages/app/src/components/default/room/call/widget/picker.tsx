import { useState, type RefObject } from "react";
import { Check, ChevronRight, Puzzle } from "lucide-react";
import type { RoomWidget } from "@messenger/bindings/client";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { WidgetIcon } from "@/components/shared/widget-icon";

export interface WidgetPickerProps {
  widgets: readonly RoomWidget[];
  selected: ReadonlySet<string>;
  toggle: (id: string) => void;
  openSettings?: (() => void) | undefined;
  portalContainer?: RefObject<HTMLElement | null> | undefined;
}

export function WidgetPicker({
  widgets,
  selected,
  toggle,
  openSettings,
  portalContainer,
}: WidgetPickerProps) {
  const { Button } = useMessengerComponents();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Choose widgets"
            title="Choose widgets"
          >
            <Puzzle />
          </Button>
        }
      />
      <PopoverContent
        side="top"
        align="center"
        sideOffset={10}
        container={portalContainer}
        className="w-72 max-w-[calc(100vw-1rem)] gap-2 p-2.5"
      >
        <PopoverTitle className="px-1 text-sm font-semibold">Room widgets</PopoverTitle>
        {widgets.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg bg-muted/55 p-2.5">
            <Puzzle aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">No widgets registered in this room.</p>
          </div>
        ) : (
          <ul className="grid max-h-64 gap-0.5 overflow-auto">
            {widgets.map((widget) => (
              <li key={widget.id}>
                <Button
                  type="button"
                  variant="ghost"
                  aria-pressed={selected.has(widget.id)}
                  onClick={() => toggle(widget.id)}
                  className="h-auto w-full justify-start gap-2 rounded-md p-1.5 text-left"
                >
                  <WidgetIcon
                    key={widget.id + widget.url + (widget.avatarUrl ?? "")}
                    widget={widget}
                  />
                  <span className="min-w-0 flex-1 truncate">{widget.name || "Widget"}</span>
                  <span className="grid size-5 shrink-0 place-items-center rounded border text-primary">
                    {selected.has(widget.id) && <Check className="size-3.5" aria-hidden />}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {openSettings && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="w-full justify-between px-1.5 text-muted-foreground"
            onClick={() => {
              setOpen(false);
              openSettings();
            }}
          >
            Widget settings <ChevronRight className="size-3.5" />
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
