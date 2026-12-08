import { useRef, useState } from "react";
import { Layers, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Switch,
} from "@messenger/shadcn/ui";
import { useMessengerComponents } from "@/globals";
import { useSpaceChildCreation } from "@/hooks/use-space-child-creation";
import { useMessengerSession } from "@/session-context";
import { failure } from "@/lib/matrix";

export interface CreateSpaceProps {
  onCreated: (id: string) => void;
  parentSpaceId?: string;
}

export function CreateSpace({ onCreated, parentSpaceId }: CreateSpaceProps) {
  const { Button, Input, Textarea } = useMessengerComponents();
  const { client } = useMessengerSession();
  const { createChild, unlinked, resetLink } = useSpaceChildCreation(parentSpaceId);
  const [open, setOpen] = useState(false);
  const [isPublic, setPublic] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const label = parentSpaceId ? "Create subspace" : "Create space";
  async function create(fields: FormData) {
    const name = fields.get("name");
    const topic = fields.get("topic");
    if (running.current || typeof name !== "string" || typeof topic !== "string") return;
    running.current = true;
    setPending(true);
    setError("");
    try {
      onCreated(await createChild(() => client.createSpace(name, topic, isPublic)));
      setOpen(false);
    } catch (cause) {
      setError(failure(cause));
    } finally {
      running.current = false;
      setPending(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (next) {
          resetLink();
          setPublic(false);
          setError("");
        }
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={
          <Button
            type="button"
            size={parentSpaceId ? "sm" : "icon-lg"}
            variant={parentSpaceId ? "outline" : "ghost"}
            title={label}
            aria-label={label}
          >
            {parentSpaceId ? (
              <>
                <Layers aria-hidden /> {label}
              </>
            ) : (
              <Plus className="size-5" aria-hidden />
            )}
          </Button>
        }
      />
      <DialogContent>
        <DialogTitle>{parentSpaceId ? "Create a subspace" : "Create a space"}</DialogTitle>
        <DialogDescription>Group related rooms under one space.</DialogDescription>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!pending) void create(new FormData(event.currentTarget));
          }}
        >
          <label>
            Space name
            <Input name="name" required readOnly={unlinked} disabled={pending} />
          </label>
          <label>
            Description
            <Textarea name="topic" rows={3} readOnly={unlinked} disabled={pending} />
          </label>
          <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
            <div>
              <p className="font-medium">Public space</p>
              <p className="text-xs text-muted-foreground">Anyone can find and join it.</p>
            </div>
            <Switch
              aria-label="Public space"
              checked={isPublic}
              onCheckedChange={setPublic}
              disabled={pending || unlinked}
            />
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            {unlinked ? (pending ? "Linking…" : "Retry linking") : pending ? "Creating…" : label}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
