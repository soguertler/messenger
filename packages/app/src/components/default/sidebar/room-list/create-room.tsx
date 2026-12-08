import { useState, type ComponentType, type FormEvent } from "react";
import type { DirectorySearch } from "@messenger/bindings/client";
import { Hash, LoaderCircle, LockKeyhole, Plus, SquarePen, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@messenger/shadcn/ui";
import { UserSearch, type UserSearchProps } from "@/components/shared/user-search";
import { useMessengerComponents } from "@/globals";
import { useRoomCreation } from "@/hooks/use-room-creation";

export interface CreateRoomProps {
  direct: boolean;
  video?: boolean;
  parentSpaceId?: string;
  onCreated: (roomId: string) => void;
  components?: { UserSearch?: ComponentType<UserSearchProps> };
}

export function CreateRoom({
  direct,
  video = false,
  parentSpaceId,
  onCreated,
  components: { UserSearch: Search = UserSearch } = {},
}: CreateRoomProps) {
  const {
    value,
    change: setValue,
    ready,
    pending,
    error,
    submit: create,
    unlinked,
    resetLink,
  } = useRoomCreation(direct, onCreated, parentSpaceId);
  const { Button, Input, UserAvatar } = useMessengerComponents();
  const [open, setOpen] = useState(false);
  const [recipient, setRecipient] = useState<DirectorySearch["results"][number]>();
  const title = direct ? "Start a direct message" : video ? "Create a video room" : "Create a room";
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await create("private", video)) setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (next) {
          resetLink();
          setValue("");
          setRecipient(undefined);
        }
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant={parentSpaceId ? "outline" : "ghost"}
            size={parentSpaceId ? "sm" : "icon"}
            className={
              parentSpaceId
                ? undefined
                : "size-8 shrink-0 text-muted-foreground hover:text-foreground"
            }
            aria-label={parentSpaceId ? undefined : title}
            title={title}
          >
            {direct ? <SquarePen aria-hidden size={16} /> : <Plus aria-hidden size={17} />}
            {parentSpaceId && "Create room"}
          </Button>
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogTitle className="pr-8 text-lg font-semibold">{title}</DialogTitle>
        <DialogDescription className={direct ? "sr-only" : "flex items-center gap-2"}>
          {direct ? (
            "Choose a person or enter their full Matrix ID."
          ) : (
            <>
              <LockKeyhole aria-hidden size={15} /> Private, end-to-end encrypted room
            </>
          )}
        </DialogDescription>
        <form className="grid gap-4" onSubmit={submit}>
          {direct ? (
            recipient ? (
              <div className="flex min-w-0 items-center gap-3 rounded-lg bg-muted px-3 py-2">
                <UserAvatar
                  userId={recipient.user_id}
                  name={recipient.display_name || recipient.user_id}
                />
                <div className="grid min-w-0 flex-1">
                  <strong className="truncate text-sm">
                    {recipient.display_name || recipient.user_id}
                  </strong>
                  {recipient.display_name && (
                    <span className="truncate text-xs text-muted-foreground">
                      {recipient.user_id}
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Change recipient"
                  disabled={pending}
                  onClick={() => {
                    setRecipient(undefined);
                    setValue("");
                  }}
                >
                  <X />
                </Button>
              </div>
            ) : (
              <Search
                value={value}
                onChange={setValue}
                onSelect={(user) => {
                  setRecipient(user);
                  setValue(user.user_id);
                }}
                disabled={pending}
              />
            )
          ) : (
            <label>
              Room name
              <span className="relative">
                <Hash
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                  size={16}
                />
                <Input
                  className="ps-9"
                  placeholder="e.g. Project planning"
                  required
                  value={value}
                  onChange={(event) => {
                    setValue(event.target.value);
                  }}
                  readOnly={unlinked}
                  disabled={pending}
                />
              </span>
            </label>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="flex-row justify-end border-border/50 bg-muted/30">
            <Button variant="ghost" type="button" disabled={pending} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !ready}>
              {pending && (
                <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
              )}
              {unlinked
                ? pending
                  ? "Linking…"
                  : "Retry linking"
                : direct
                  ? pending
                    ? "Opening…"
                    : "Open chat"
                  : pending
                    ? "Creating…"
                    : "Create room"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
