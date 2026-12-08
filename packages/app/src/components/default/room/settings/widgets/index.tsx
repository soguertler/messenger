import { WidgetIcon } from "@/components/shared/widget-icon";
import type { ComponentType } from "react";
import { Trash2 } from "lucide-react";
import { AddWidget, type AddWidgetProps } from "@/components/default/room/settings/widgets/add";
import { useMessengerComponents } from "@/globals";
import { useRoomWidgets, type RoomWidgets } from "@/hooks/use-room-widgets";

export interface WidgetSettingsProps {
  roomId: string;
  roomWidgets?: RoomWidgets | undefined;
  components?: { Add?: ComponentType<AddWidgetProps> };
}

export function WidgetSettings({
  roomId,
  roomWidgets,
  components: { Add = AddWidget } = {},
}: WidgetSettingsProps) {
  const local = useRoomWidgets(roomId, !roomWidgets);
  const controller = roomWidgets ?? local;
  const { widgets, canEdit, pending, error } = controller;
  const { Button } = useMessengerComponents();
  return (
    <div className="grid grid-cols-1 gap-3">
      {widgets.length === 0 && (
        <p className="text-sm text-muted-foreground">No widgets registered in this room.</p>
      )}
      {widgets.map((widget) => (
        <div key={widget.id} className="flex min-w-0 items-center gap-2 rounded-md border p-2">
          <WidgetIcon key={widget.id + widget.url + (widget.avatarUrl ?? "")} widget={widget} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium" title={widget.name || "Widget"}>
              {widget.name || "Widget"}
            </p>
            <p className="truncate text-xs text-muted-foreground" title={widget.url}>
              {new URL(widget.url).hostname}
            </p>
          </div>
          {canEdit && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
              disabled={pending}
              aria-label={`Remove ${widget.name || "widget"} from room`}
              title={`Remove ${widget.name || "widget"} from room`}
              onClick={() => void controller.remove(widget.id)}
            >
              <Trash2 aria-hidden />
            </Button>
          )}
        </div>
      ))}
      {canEdit && (
        <div>
          <Add
            add={(name, url, avatar) => controller.add(name, url, avatar)}
            pending={pending}
            error={error}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
