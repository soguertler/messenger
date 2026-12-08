import { RoomEvent, Track, type Room } from "livekit-client";

export interface CallTile {
  id: string;
  name: string;
  userId?: string | undefined;
  local: boolean;
  screen: boolean;
  speaking: boolean;
  microphoneMuted?: boolean;
  video?: Track | undefined;
}

export function observeCallParticipants(
  signal: AbortSignal,
  encrypted: boolean,
  update: (tiles: CallTile[]) => void,
  resolveUserId: (identity: string, local: boolean) => string | undefined,
) {
  const rooms = new Set<Room>();
  function refresh() {
    if (signal.aborted) return;
    const tiles = new Map<string, CallTile>();
    for (const room of rooms) {
      for (const participant of [room.localParticipant, ...room.remoteParticipants.values()]) {
        const id = participant.identity;
        if (!id) continue;
        const local = participant === room.localParticipant;
        const userId = resolveUserId(id, local);
        const name = local ? "You" : userId || participant.name || id;
        const microphone = participant.getTrackPublication(Track.Source.Microphone);
        for (const source of [Track.Source.Camera, Track.Source.ScreenShare]) {
          const publication = participant.getTrackPublication(source);
          const video =
            publication && !publication.isMuted && (!encrypted || publication.isEncrypted)
              ? publication.track
              : undefined;
          const screen = source === Track.Source.ScreenShare;
          if (screen && !video) continue;
          const key = source + ":" + id;
          const existing = tiles.get(key);
          const microphoneMuted =
            !screen && (microphone?.isMuted ?? existing?.microphoneMuted ?? false);
          const speaking = !screen && !microphoneMuted && participant.isSpeaking;
          tiles.set(key, {
            ...(existing && !video ? existing : { id: key, name, userId, local, screen, video }),
            microphoneMuted,
            speaking: !microphoneMuted && (speaking || !!existing?.speaking),
          });
        }
      }
    }
    update([...tiles.values()].sort((a, b) => Number(b.screen) - Number(a.screen)));
  }
  // LiveKit can emit track events before updating its publication map.
  const afterEvent = () => queueMicrotask(refresh);
  function addRoom(room: Room) {
    rooms.add(room);
    room
      .on(RoomEvent.Connected, afterEvent)
      .on(RoomEvent.Reconnected, afterEvent)
      .on(RoomEvent.ActiveSpeakersChanged, afterEvent)
      .on(RoomEvent.ParticipantConnected, afterEvent)
      .on(RoomEvent.ParticipantDisconnected, afterEvent)
      .on(RoomEvent.TrackUnpublished, afterEvent)
      .on(RoomEvent.TrackPublished, afterEvent)
      .on(RoomEvent.TrackSubscribed, afterEvent)
      .on(RoomEvent.TrackUnsubscribed, afterEvent)
      .on(RoomEvent.LocalTrackPublished, afterEvent)
      .on(RoomEvent.LocalTrackUnpublished, afterEvent)
      .on(RoomEvent.TrackMuted, afterEvent)
      .on(RoomEvent.TrackUnmuted, afterEvent)
      .on(RoomEvent.Disconnected, () => {
        rooms.delete(room);
        refresh();
      });
    refresh();
  }
  return { addRoom, refresh };
}
