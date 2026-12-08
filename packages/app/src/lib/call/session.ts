import { measureCallPhase } from "@messenger/bindings/client";
import { observeCallParticipants, type CallTile } from "@/lib/call/participants";
import * as livekit from "livekit-client";
import E2EEWorker from "livekit-client/e2ee-worker?worker";
import { createSoundboard, readSoundPacket, soundPacket } from "@/lib/call/soundboard";
import { soundTopic, type PackItem } from "@/lib/media-packs";
import { readCallConnection, type CallConnectionSample } from "@/lib/call/connection-stats";
import type { MatrixClient } from "@/lib/matrix";
interface Media {
  onParticipants: (
    members: { rtc_identity: string | null; user_id: string; is_local: boolean }[],
  ) => void;
  ownRoom?: livekit.Room;
  onRoomCreated: (room: livekit.Room) => void;
  connect(options: { format: "room_state" | "msc" }): Promise<unknown>;
  disconnect(): Promise<void>;
}
export type VideoSource = "camera" | "screen";
export interface CallSessionControls {
  playSound: (sound: PackItem) => Promise<void>;
  setSoundVolume: (userId: string, value: number) => void;
  setMemberMuted: (userId: string, muted: boolean) => void;
  setOutput: (volume: number) => void;
  setMicrophoneMuted: (muted: boolean) => Promise<void>;
  setNoiseSuppression: (enabled: boolean) => void;
  setEnabled: (source: VideoSource, enabled: boolean) => Promise<void>;
}
interface CallSessionOptions {
  client: MatrixClient;
  roomId: string;
  service: string | undefined;
  element: HTMLElement;
  signal: AbortSignal;
  participants: (tiles: CallTile[]) => void;
  connectionStats?: (sample: CallConnectionSample) => void;
  audioContext: AudioContext | undefined;
  noiseSuppression: boolean;
  members: (members: string[]) => void;
  ready: (encrypted: boolean, controls: CallSessionControls) => void;
  fail: (error: unknown) => void;
}
export async function runCall({
  client,
  roomId,
  service,
  element,
  signal,
  participants,
  connectionStats,
  audioContext,
  noiseSuppression,
  members,
  ready,
  fail,
}: CallSessionOptions) {
  signal.throwIfAborted();
  if (
    !window.isSecureContext ||
    !navigator.mediaDevices ||
    !window.AudioWorkletNode ||
    !window.RTCPeerConnection
  )
    throw new Error("Calls require a secure browser with WebRTC and AudioWorklet.");
  const assets = new URL("/room-call/", location.origin).href;
  const [{ MatrixRtcCall }, { captureMicrophone }] = await Promise.all([
    import(/* @vite-ignore */ assets + "matrix-rtc-call.mjs"),
    import(/* @vite-ignore */ assets + "microphone.js"),
  ]);
  signal.throwIfAborted();
  let session: Awaited<ReturnType<typeof client.joinRoomCall>> | undefined;
  let media: Media | undefined;
  let worker: Worker | undefined;
  let microphone: MediaStreamTrack | undefined;
  let disposed = false;
  const capture = measureCallPhase("microphone", () =>
    captureMicrophone(undefined, noiseSuppression),
  ).then(
    ({
      stream,
      setNoiseSuppression,
    }: {
      stream: MediaStream;
      setNoiseSuppression?: (enabled: boolean) => void;
    }) => {
      if (disposed || signal.aborted) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      microphone = stream.getAudioTracks()[0];
      return microphone && setNoiseSuppression
        ? { track: microphone, setNoiseSuppression }
        : undefined;
    },
  );
  void capture.catch(() => undefined);
  let statsTimer: ReturnType<typeof setTimeout> | undefined;
  let statusTimer: ReturnType<typeof setInterval> | undefined;
  const audio = new Map<HTMLMediaElement, string>();
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<void>((resolve) => {
    onAbort = resolve;
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    session = await client.joinRoomCall(roomId, service, signal, fail);
    const { encrypted, call } = session;
    signal.throwIfAborted();
    if (encrypted && !livekit.isE2EESupported())
      throw new Error("This browser cannot encrypt call audio.");
    statusTimer = setInterval(() => {
      const status = call?.status;
      if (status?.type === "ended" && !signal.aborted)
        fail(new Error(status.message ?? status.reason));
    }, 250);
    worker = encrypted ? new E2EEWorker() : undefined;
    const board = audioContext && createSoundboard(client, signal, audioContext);
    let output = 1;
    let roster = new Map<string, string>();
    const muted = new Set<string>();
    function applyOutput() {
      for (const [player, identity] of audio) {
        player.volume = output;
        const userId = roster.get(identity);
        player.muted = output === 0 || (!!userId && muted.has(userId));
      }
    }
    const transport: Media = new MatrixRtcCall({
      call,
      livekit: {
        ...livekit,
        Room: class extends livekit.Room {
          constructor(options: livekit.RoomOptions) {
            super({ ...options, ...(options.e2ee && { encryption: options.e2ee }) });
          }
        },
      },
      async fetchJson(url: string, body: object) {
        if (new URL(url).protocol !== "https:")
          throw new Error("MatrixRTC authorization service requires HTTPS");
        const response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          redirect: "error",
          signal,
        });
        return { status: response.status, body: await response.text() };
      },
      roomOptions: {
        publishDefaults: { simulcast: false, videoCodec: "vp8" },
        ...(worker ? { e2ee: { worker } } : {}),
      },
    });
    media = transport;
    const observe = observeCallParticipants(signal, encrypted, participants, (identity, local) =>
      local ? client.userId : roster.get(identity),
    );
    transport.onParticipants = (entries) => {
      roster = new Map(
        entries.flatMap(({ rtc_identity, user_id }) =>
          rtc_identity ? [[rtc_identity, user_id]] : [],
        ),
      );
      applyOutput();
      observe.refresh();
      if (!signal.aborted)
        members([
          ...new Set(entries.filter((entry) => !entry.is_local).map((entry) => entry.user_id)),
        ]);
    };
    transport.onRoomCreated = (lk) => {
      lk.on(livekit.RoomEvent.DataReceived, (bytes, peer, kind, topic, encryption) => {
        if (
          !board ||
          !peer ||
          topic !== soundTopic ||
          kind !== livekit.DataPacket_Kind.RELIABLE ||
          (encrypted && encryption !== livekit.Encryption_Type.GCM)
        )
          return;
        const sender = roster.get(peer.identity);
        const url =
          sender && peer === lk.remoteParticipants.get(peer.identity) && readSoundPacket(bytes);
        if (sender && url)
          void board
            .play(sender, url)
            .catch((error: unknown) =>
              console.error("Could not play received soundboard sound", error),
            );
      });
      observe.addRoom(lk);
      lk.on(livekit.RoomEvent.TrackSubscribed, (track, publication, participant) => {
        if (
          signal.aborted ||
          track.kind !== livekit.Track.Kind.Audio ||
          (encrypted && !publication.isEncrypted)
        )
          return;
        const player = track.attach();
        audio.set(player, participant.identity);
        applyOutput();
        element.append(player);
      });
      lk.on(livekit.RoomEvent.TrackUnsubscribed, (track) => {
        if (track.kind !== livekit.Track.Kind.Audio) return;
        for (const player of track.detach()) {
          player.remove();
          audio.delete(player);
        }
      });
    };
    const format = session.format;
    await measureCallPhase("media-connect", () => transport.connect({ format }));
    while (!transport.ownRoom) {
      signal.throwIfAborted();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    signal.throwIfAborted();
    const mic = await Promise.race([capture, aborted]);
    signal.throwIfAborted();
    if (!mic) throw new Error("Microphone unavailable");
    const { track, setNoiseSuppression } = mic;
    const publisher = transport.ownRoom.localParticipant;
    await measureCallPhase("publish-microphone", () =>
      publisher.publishTrack(track, { source: livekit.Track.Source.Microphone }),
    );
    signal.throwIfAborted();
    const local = transport.ownRoom.localParticipant;
    ready(encrypted, {
      setNoiseSuppression,
      async setMicrophoneMuted(muted) {
        signal.throwIfAborted();
        const publication = transport.ownRoom?.localParticipant.getTrackPublication(
          livekit.Track.Source.Microphone,
        );
        if (!publication?.track) throw new Error("Microphone publication unavailable.");
        await (muted ? publication.mute() : publication.unmute());
      },
      async playSound(sound) {
        signal.throwIfAborted();
        const bytes = soundPacket(sound);
        const publisher = transport.ownRoom?.localParticipant;
        const playback = board?.resume().then(() => board.play(client.userId, sound.url));
        const broadcast = async () => {
          if (!publisher || publisher.permissions?.canPublishData === false)
            throw new Error("The call service has disabled soundboard messages.");
          await publisher.publishData(bytes, { reliable: true, topic: soundTopic });
        };
        await Promise.all([playback, broadcast()]);
      },
      setSoundVolume(userId, value) {
        board?.setVolume(userId, value);
      },
      setMemberMuted(userId, value) {
        if (value) muted.add(userId);
        else muted.delete(userId);
        board?.setMuted(userId, value);
        applyOutput();
      },
      setOutput(volume) {
        output = volume;
        board?.setOutput(volume);
        applyOutput();
      },
      async setEnabled(source, enabled) {
        signal.throwIfAborted();
        const publication =
          source === "camera"
            ? await local.setCameraEnabled(enabled)
            : await local.setScreenShareEnabled(enabled, { audio: false });
        if (signal.aborted) {
          publication?.track?.stop();
          signal.throwIfAborted();
        }
      },
    });
    async function sampleConnection() {
      if (signal.aborted || !connectionStats) return;
      const room = transport.ownRoom;
      const microphoneTrack = room?.localParticipant.getTrackPublication(
        livekit.Track.Source.Microphone,
      )?.track;
      const sample = await readCallConnection(room, microphoneTrack);
      if (signal.aborted) return;
      connectionStats(sample);
      statsTimer = setTimeout(() => void sampleConnection(), 2000);
    }
    void sampleConnection();
    await aborted;
  } finally {
    disposed = true;
    if (onAbort) signal.removeEventListener("abort", onAbort);
    clearInterval(statusTimer);
    clearTimeout(statsTimer);
    microphone?.stop();
    for (const player of audio.keys()) player.remove();
    try {
      await media?.disconnect();
    } finally {
      worker?.terminate();
      await session?.leave();
    }
  }
}
