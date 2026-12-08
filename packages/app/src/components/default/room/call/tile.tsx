import { useEffect, useRef, type RefObject } from "react";
import { MicOff, Monitor } from "lucide-react";
import { useMessengerComponents } from "@/globals";
import { useMemberPreview } from "@/hooks/use-member-preview";
import type { CallTile } from "@/lib/call/participants";
import type { ParticipantAudioControls } from "@/hooks/use-room-call";
import { ParticipantAudioMenu } from "@/components/default/room/call/participant-audio-menu";

export interface ParticipantTileProps {
  tile: CallTile;
  roomId?: string;
  featured?: boolean;
  compact?: boolean;
  onSelect?: () => void;
  audio?: ParticipantAudioControls | undefined;
  portalContainer?: RefObject<HTMLElement | null> | undefined;
}

export function ParticipantTile({
  tile,
  roomId,
  featured,
  compact,
  onSelect,
  audio,
  portalContainer,
}: ParticipantTileProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const { Button } = useMessengerComponents();
  useEffect(() => {
    const video = ref.current;
    if (!video || !tile.video) return;
    const track = tile.video;
    track.attach(video);
    void video.play().catch(() => undefined);
    return () => {
      track.detach(video);
    };
  }, [tile.video]);
  const label = tile.screen ? `${tile.name} · Screen share` : tile.name;
  const content = (
    <div
      className={`relative grid min-h-0 min-w-0 flex-1 place-items-center overflow-hidden rounded-lg border
      ${tile.video ? "border-foreground/10 bg-foreground/95" : "border-border bg-accent/65"}`}
    >
      {tile.speaking && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] ring-2 ring-primary ring-inset"
        />
      )}
      {tile.video ? (
        <video
          ref={ref}
          autoPlay
          muted
          playsInline
          className={`absolute inset-0 size-full ${tile.screen || featured ? "object-contain" : "object-cover"}
            ${tile.local && !tile.screen ? "-scale-x-100" : ""}`}
        />
      ) : (
        <span
          className={
            compact
              ? "[&_[data-slot=avatar]]:size-8"
              : "[&_[data-slot=avatar]]:size-16 [&_[data-slot=avatar-fallback]]:text-2xl"
          }
        >
          <TileAvatar tile={tile} roomId={roomId} />
        </span>
      )}
      <span className="absolute bottom-1.5 left-2 flex max-w-[90%] items-center gap-1 rounded bg-background/90 px-1.5 py-0.5 text-xs">
        {tile.speaking && <span className="sr-only">Speaking:</span>}
        {tile.microphoneMuted && (
          <>
            <MicOff aria-hidden size={14} className="shrink-0 text-muted-foreground" />
            <span className="sr-only">Microphone muted</span>
          </>
        )}
        {tile.screen && <Monitor aria-hidden size={12} />}
        <span className="truncate">{label}</span>
      </span>
      {onSelect && (
        <Button
          type="button"
          variant="ghost"
          aria-label={featured ? "Return to call grid" : `Focus ${label}`}
          className="absolute inset-0 h-full w-full rounded-[inherit] hover:bg-transparent focus-visible:ring-inset"
          onClick={onSelect}
        />
      )}
    </div>
  );
  return audio && tile.userId && !tile.local ? (
    <ParticipantAudioMenu
      name={tile.name}
      userId={tile.userId}
      audio={audio}
      portalContainer={portalContainer}
    >
      {content}
    </ParticipantAudioMenu>
  ) : (
    content
  );
}

function TileAvatar({ tile, roomId }: { tile: CallTile; roomId: string | undefined }) {
  const { UserAvatar } = useMessengerComponents();
  return roomId && tile.userId ? (
    <MemberTileAvatar roomId={roomId} userId={tile.userId} name={tile.name} />
  ) : (
    <UserAvatar userId={tile.userId ?? tile.id} name={tile.name} />
  );
}

function MemberTileAvatar({
  roomId,
  userId,
  name,
}: {
  roomId: string;
  userId: string;
  name: string;
}) {
  const { UserAvatar } = useMessengerComponents();
  const profile = useMemberPreview(roomId, userId);
  return <UserAvatar userId={userId} name={name} src={profile?.src} />;
}
