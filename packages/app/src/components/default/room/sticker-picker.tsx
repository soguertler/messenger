import { Sticker } from "lucide-react";
import { CustomEmoji } from "@/components/shared/custom-emoji";
import { useMessengerComponents } from "@/globals";
import { useMediaPacks } from "@/hooks/use-media-packs";
import { packItems, packName, type PackItem } from "@/lib/media-packs";

export interface StickerPickerProps {
  roomId: string;
  choose: (item: PackItem) => void;
}

export function StickerPicker({ roomId, choose }: StickerPickerProps) {
  const { Button } = useMessengerComponents();
  const { packs, error, loading } = useMediaPacks(roomId, "emoji", true);
  const groups = packs
    .map((pack) => ({ pack, items: packItems(pack, "sticker") }))
    .filter(({ items }) => items.length);

  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  if (loading)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading stickers…
      </p>
    );
  if (!groups.length)
    return <p className="text-sm text-muted-foreground">No stickers available.</p>;

  return (
    <div className="grid gap-3">
      {groups.map(({ pack, items }) => (
        <section key={JSON.stringify([pack.roomId, pack.key])} className="grid gap-1">
          <h3 className="truncate text-sm font-medium">{packName(pack)}</h3>
          <div className="grid grid-cols-4 gap-1">
            {items.map((item) => (
              <Button
                key={item.shortcode}
                type="button"
                variant="ghost"
                className="aspect-square h-auto min-w-0 p-1"
                aria-label={item.label}
                title={item.label}
                onClick={() => choose(item)}
              >
                <CustomEmoji
                  url={item.url}
                  alt=""
                  className="size-full object-contain"
                  fallback={<Sticker className="text-muted-foreground" aria-hidden />}
                />
              </Button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
