import { CustomEmoji } from "@/components/shared/custom-emoji";
import { isMxc } from "@/lib/media-packs";
import type { Reaction } from "@/lib/reactions";
import { useMessengerComponents } from "@/globals";

export interface ReactionsProps {
  reactions: readonly Reaction[];
  onReact?: ((key: string) => void) | undefined;
}
export function Reactions({ reactions, onReact }: ReactionsProps) {
  const { Button } = useMessengerComponents();
  if (!reactions.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1" role="group" aria-label="Reactions">
      {reactions.map(({ key, count, ownEventIds }) => (
        <Button
          key={key}
          variant="outline"
          size="sm"
          className="h-6 gap-1 rounded-full px-2 text-xs"
          aria-pressed={ownEventIds.length > 0}
          aria-label={
            (isMxc(key) ? "Custom emoji" : key) +
            ", " +
            count +
            (count === 1 ? " reaction" : " reactions")
          }
          disabled={!onReact}
          onClick={() => onReact?.(key)}
        >
          {isMxc(key) ? <CustomEmoji url={key} alt="Custom emoji" /> : key} {count}
        </Button>
      ))}
    </div>
  );
}
