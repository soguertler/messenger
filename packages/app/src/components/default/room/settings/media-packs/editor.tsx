import {
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { AudioLines, GripVertical, Plus, Smile, Sticker, Trash2 } from "lucide-react";
import type { SoundIcon } from "@messenger/bindings/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Switch,
} from "@messenger/shadcn/ui";
import { CustomEmoji } from "@/components/shared/custom-emoji";
import { SoundItemIcon } from "@/components/shared/sound-item-icon";
import { SoundIconPicker } from "@/components/default/room/settings/media-packs/sound-icon-picker";
import { useMessengerComponents } from "@/globals";
import { packItems, packName, packSupportsImageKind, type MediaPackKind } from "@/lib/media-packs";
import type { useMediaPackEditor } from "@/hooks/use-media-pack-editor";

export interface PackEditorProps {
  kind: MediaPackKind;
  editable: boolean;
  editor: ReturnType<typeof useMediaPackEditor>;
}

type PackAction = "create" | "upload" | "delete";

function useReorder(keys: string[], blocked: boolean, move: (from: string, to: string) => void) {
  const [dragged, setDragged] = useState<string>();
  const [target, setTarget] = useState<string>();

  function clear() {
    setDragged(undefined);
    setTarget(undefined);
  }

  return {
    row(key: string) {
      return {
        "data-drop-target": !blocked && dragged !== undefined && target === key,
        onDragOver(event: DragEvent<HTMLLIElement>) {
          if (blocked || dragged === undefined || dragged === key) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setTarget(key);
        },
        onDragLeave(event: DragEvent<HTMLLIElement>) {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return;
          setTarget((current) => (current === key ? undefined : current));
        },
        onDrop(event: DragEvent<HTMLLIElement>) {
          if (blocked || dragged === undefined) return;
          event.preventDefault();
          move(dragged, key);
          clear();
        },
      };
    },
    handle(key: string, label: string, index: number) {
      return {
        "aria-label": `Reorder ${label}`,
        title: "Drag or use the arrow keys to reorder",
        draggable: !blocked,
        disabled: blocked,
        onDragStart(event: DragEvent<HTMLButtonElement>) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", label);
          setDragged(key);
        },
        onDragEnd: clear,
        onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          const next = keys[index + (event.key === "ArrowUp" ? -1 : 1)];
          if (!blocked && next !== undefined) move(key, next);
        },
      };
    },
  };
}

export function PackEditor({ kind, editable, editor }: PackEditorProps) {
  const { Button, Input } = useMessengerComponents();
  const { pack, packs } = editor;
  const [action, setAction] = useState<PackAction>("create");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [uploadIcon, setUploadIcon] = useState<SoundIcon | undefined>();
  const trigger = useRef<HTMLElement>(null);
  const blocked = editor.pending || !!editor.loadError;
  const sound = kind === "sound";
  const PackIcon = sound ? AudioLines : kind === "sticker" ? Sticker : Smile;
  const itemList = sound ? "Sounds" : kind === "sticker" ? "Stickers" : "Emoji";
  const selectedName = pack ? packName(pack) : "";
  const items = pack ? packItems(pack, kind) : [];
  const bothImageKinds =
    !sound && pack && packSupportsImageKind(pack, kind === "emoji" ? "sticker" : "emoji");
  const packDrag = useReorder(
    packs.map(({ key }) => key),
    blocked,
    editor.reorder,
  );
  const soundDrag = useReorder(
    items.map(({ shortcode }) => shortcode),
    blocked,
    editor.reorderSounds,
  );
  const globalLabel = sound ? "Use in all calls" : "Use in all rooms";
  const dialogTitle =
    action === "create" ? `New ${kind} pack` : action === "upload" ? `Add ${kind}` : "Delete pack?";

  function open(event: MouseEvent<HTMLElement>, next: PackAction) {
    trigger.current = event.currentTarget;
    editor.clearEditError();
    setAction(next);
    setUploadIcon(undefined);
    setDialogOpen(true);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    let operation: Promise<boolean> | undefined;
    if (action === "create") {
      const name = values.get("name");
      if (typeof name === "string" && name.trim()) operation = editor.create(name.trim());
    } else if (pack && action === "delete") {
      operation = editor.deletePack(pack.key);
    } else if (pack && action === "upload") {
      const shortcode = values.get("shortcode");
      const description = values.get("description");
      const file = values.get("file");
      if ((sound || typeof shortcode === "string") && file instanceof File)
        operation = editor.upload(
          pack.key,
          typeof shortcode === "string" ? shortcode : "",
          typeof description === "string" ? description.trim() : "",
          file,
          sound ? uploadIcon : undefined,
        );
    }
    void operation?.then((saved) => {
      if (saved) setDialogOpen(false);
    });
  }

  return (
    <section className="grid min-w-0 gap-4">
      <div className="min-w-0 overflow-hidden rounded-xl border border-border">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
          <h3 className="text-sm font-semibold">Packs</h3>
          {editable && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={blocked}
              onClick={(event) => open(event, "create")}
            >
              <Plus aria-hidden /> New pack
            </Button>
          )}
        </div>
        {pack ? (
          <ul aria-label="Packs" className="grid min-w-0 border-t">
            {packs.map((entry, index) => (
              <li
                key={entry.key}
                className="flex min-w-0 items-center gap-1 border-b last:border-b-0 data-[drop-target=true]:bg-accent"
                {...packDrag.row(entry.key)}
              >
                {packs.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="cursor-grab active:cursor-grabbing"
                    {...packDrag.handle(entry.key, packName(entry), index)}
                  >
                    <GripVertical aria-hidden />
                  </Button>
                )}
                <Button
                  type="button"
                  variant={entry.key === pack.key ? "secondary" : "ghost"}
                  className="min-w-0 flex-1 justify-start"
                  disabled={blocked}
                  aria-pressed={entry.key === pack.key}
                  onClick={() => {
                    editor.clearEditError();
                    editor.select(entry.key);
                  }}
                >
                  <span className="truncate">{packName(entry)}</span>
                </Button>
              </li>
            ))}
          </ul>
        ) : editor.loading ? (
          <div role="status" className="divide-y border-t" aria-label="Loading packs">
            {[0, 1].map((row) => (
              <div
                key={row}
                aria-hidden
                className="flex items-center gap-2.5 px-3 py-2.5 motion-safe:animate-pulse"
              >
                <span className="size-7 shrink-0 rounded-md bg-muted" />
                <span
                  className={row === 0 ? "h-3 w-24 rounded bg-muted" : "h-3 w-16 rounded bg-muted"}
                />
              </div>
            ))}
          </div>
        ) : !editor.loadError ? (
          <div
            role="status"
            className="grid justify-items-center gap-2 border-t px-3 py-6 text-center"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
              <PackIcon aria-hidden className="size-4" />
            </span>
            <p className="text-sm text-muted-foreground">No {kind} packs in this room.</p>
          </div>
        ) : null}
      </div>
      {pack && (
        <div className="min-w-0 overflow-hidden rounded-xl border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
            <h3 className="text-sm font-semibold">{itemList}</h3>
            {editable && (
              <Button
                type="button"
                size="sm"
                disabled={blocked}
                onClick={(event) => open(event, "upload")}
              >
                <Plus aria-hidden /> Add {kind}
              </Button>
            )}
          </div>
          {items.length ? (
            <ul aria-label={itemList} className="divide-y border-t">
              {items.map((item, index) => (
                <li
                  key={item.shortcode}
                  className="flex min-w-0 items-center gap-2.5 px-3 py-2 data-[drop-target=true]:bg-accent"
                  {...(sound && items.length > 1 && soundDrag.row(item.shortcode))}
                >
                  {sound && items.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="cursor-grab active:cursor-grabbing"
                      {...soundDrag.handle(item.shortcode, item.label, index)}
                    >
                      <GripVertical aria-hidden />
                    </Button>
                  )}
                  {sound && editable ? (
                    <SoundIconPicker
                      roomId={pack.roomId}
                      icon={item.icon}
                      label={`Icon for ${item.label}`}
                      disabled={blocked}
                      onChange={(icon) => void editor.setSoundIcon(pack.key, item.shortcode, icon)}
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"
                    >
                      {sound ? (
                        <SoundItemIcon icon={item.icon} />
                      ) : (
                        <CustomEmoji url={item.url} alt="" />
                      )}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={item.label}>
                      {kind === "emoji" && item.label === item.shortcode
                        ? `:${item.shortcode}:`
                        : item.label}
                    </p>
                    {kind === "emoji" && item.label !== item.shortcode && (
                      <p className="truncate text-xs text-muted-foreground">:{item.shortcode}:</p>
                    )}
                  </div>
                  {editable && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={blocked}
                      aria-label={`Remove ${item.label}`}
                      title={`Remove ${item.label}`}
                      onClick={() => void editor.removeItem(pack.key, item.shortcode)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-t px-3 py-4 text-sm text-muted-foreground">
              No {itemList.toLowerCase()} in this pack yet.
            </p>
          )}
          <div className="flex items-center justify-between gap-3 border-t bg-muted/35 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium">{globalLabel}</p>
              <p className="text-xs text-muted-foreground">
                {sound
                  ? "Show this pack on your soundboard in other rooms."
                  : bothImageKinds
                    ? "Show this pack in your emoji and sticker pickers in other rooms."
                    : `Show this pack in your ${kind} picker in other rooms.`}
              </p>
            </div>
            <Switch
              checked={editor.global}
              aria-label={globalLabel}
              disabled={blocked}
              onCheckedChange={(checked) => void editor.setGlobal(pack.key, checked)}
            />
          </div>
          {editable && (
            <div className="flex justify-end border-t px-3 py-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                disabled={blocked}
                onClick={(event) => open(event, "delete")}
              >
                <Trash2 aria-hidden /> Delete pack
              </Button>
            </div>
          )}
        </div>
      )}
      {editor.loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">
            {editor.loadError}
          </p>
          <Button type="button" variant="outline" onClick={() => editor.retry()}>
            Retry
          </Button>
        </div>
      )}
      {!dialogOpen && editor.editError && (
        <p role="alert" className="text-sm text-destructive">
          {editor.editError}
        </p>
      )}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open && !editor.pending) setDialogOpen(false);
        }}
      >
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
          finalFocus={() => (trigger.current?.isConnected ? trigger.current : true)}
        >
          <DialogTitle className="pe-8">{dialogTitle}</DialogTitle>
          {action === "upload" && (
            <DialogDescription>
              Add to <strong className="wrap-anywhere">{selectedName}</strong>.
            </DialogDescription>
          )}
          {action === "delete" && (
            <DialogDescription>
              Delete <strong className="wrap-anywhere">{selectedName}</strong> and all its contents
              from this room?
            </DialogDescription>
          )}
          <form key={action} onSubmit={submit} className="grid min-w-0 gap-3">
            {action === "create" && (
              <label className="grid gap-1.5 font-medium">
                Pack name <Input name="name" required disabled={blocked} />
              </label>
            )}
            {action === "upload" && (
              <>
                <label className="grid gap-1.5 font-medium">
                  {sound ? "Audio file" : "Image file"}
                  <Input
                    name="file"
                    type="file"
                    className="h-auto"
                    required
                    accept={
                      sound ? "audio/*" : "image/png,image/jpeg,image/gif,image/webp,image/avif"
                    }
                    disabled={blocked}
                  />
                  <span className="text-xs font-normal text-muted-foreground">
                    {sound
                      ? "Up to 15 seconds and 1 MiB."
                      : "PNG, JPEG, GIF, WebP or AVIF, up to 5 MiB."}
                  </span>
                </label>
                {!sound && (
                  <label className="grid gap-1.5 font-medium">
                    {kind === "emoji" ? "Shortcode" : "Sticker ID"}
                    <Input
                      name="shortcode"
                      placeholder="party_cat"
                      required
                      pattern={String.raw`[a-zA-Z0-9_\-]{1,100}`}
                      disabled={blocked}
                    />
                    <span className="text-xs font-normal text-muted-foreground">
                      Letters, numbers, underscores, and hyphens.
                    </span>
                  </label>
                )}
                <label className="grid gap-1.5 font-medium">
                  Display name <span className="sr-only">(optional)</span>
                  <Input
                    name="description"
                    placeholder={sound ? "Defaults to the file name" : "Optional"}
                    disabled={blocked}
                  />
                </label>
                {sound && pack && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      Icon <span className="font-normal text-muted-foreground">(optional)</span>
                    </span>
                    <SoundIconPicker
                      roomId={pack.roomId}
                      icon={uploadIcon}
                      label="Choose sound icon"
                      disabled={blocked}
                      onChange={(icon) => setUploadIcon(icon ?? undefined)}
                    />
                  </div>
                )}
              </>
            )}
            {editor.editError && (
              <p role="alert" className="text-sm text-destructive">
                {editor.editError}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={editor.pending}
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={action === "delete" ? "destructive" : "default"}
                disabled={blocked}
              >
                {action === "create"
                  ? "Create pack"
                  : action === "upload"
                    ? `Upload ${kind}`
                    : "Delete pack"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
