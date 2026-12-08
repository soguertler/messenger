import { AudioLines } from "lucide-react";
import type { SoundIcon } from "@messenger/bindings/client";
import { CustomEmoji } from "@/components/shared/custom-emoji";

export function SoundItemIcon({ icon }: { icon?: SoundIcon | undefined }) {
  const waveform = <AudioLines className="size-4" />;
  if (!icon) return waveform;
  if (icon.type === "unicode") return <span className="text-sm leading-none">{icon.emoji}</span>;
  return <CustomEmoji url={icon.url} alt={icon.alt} fallback={waveform} />;
}
