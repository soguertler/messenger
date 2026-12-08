import { useState } from "react";
import { Puzzle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import type { RoomWidgets } from "@/hooks/use-room-widgets";

export interface AddWidgetProps extends Pick<RoomWidgets, "add" | "pending" | "error"> {}

export function AddWidget({ add, pending, error }: AddWidgetProps) {
  const { Button, Input } = useMessengerComponents();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label="Add widget"
            title="Add widget"
          >
            <Puzzle /> Add widget
          </Button>
        }
      />
      <DialogContent>
        <DialogTitle>Add widget</DialogTitle>
        <DialogDescription>Register a hosted widget for this room.</DialogDescription>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            const name = values.get("name");
            const url = values.get("url");
            const avatar = values.get("avatar");
            if (typeof name === "string" && typeof url === "string")
              void add(name, url, typeof avatar === "string" ? avatar : undefined).then((added) => {
                if (added) setOpen(false);
              });
          }}
        >
          <label>
            Name <Input required name="name" maxLength={100} />
          </label>
          <label>
            Widget URL{" "}
            <Input required type="url" name="url" maxLength={4096} placeholder="https://" />
          </label>
          <label>
            Icon <Input name="avatar" placeholder="mxc://… (optional)" />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            Add to room
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
