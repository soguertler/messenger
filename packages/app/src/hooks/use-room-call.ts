import type { PackItem } from "@/lib/media-packs";
import type { CallSessionControls, VideoSource } from "@/lib/call/session";
import type { CallTile } from "@/lib/call/participants";
import { callToneDuration, playCallTone } from "@/lib/call/tones";
import { useEffect, useRef, useState } from "react";
import { callStatsWindowMs, type CallConnectionSample } from "@/lib/call/connection-stats";
import type { MatrixClient } from "@/lib/matrix";

const service = import.meta.env["VITE_MATRIXRTC_AUTH_URL"] as string | undefined;
export type CallState =
  | { phase: "idle" }
  | { phase: "connecting" }
  | { phase: "connected"; encrypted: boolean; muted: boolean };
export interface ParticipantAudioControls {
  voiceVolumes: Readonly<Record<string, number>>;
  mutedMembers: ReadonlySet<string>;
  mutedSoundboards: ReadonlySet<string>;
  setVoiceVolume: (userId: string, volume: number) => void;
  setMemberMuted: (userId: string, muted: boolean) => void;
  setSoundboardMuted: (userId: string, muted: boolean) => void;
}
export interface CallControls {
  state: CallState;
  tiles: readonly CallTile[];
  members: readonly string[];
  output: number;
  mutedMembers: ReadonlySet<string>;
  soundVolumes: Readonly<Record<string, number>>;
  setMemberMuted: (userId: string, muted: boolean) => void;
  playSound: (sound: PackItem) => Promise<void>;
  setCallOutput: (volume: number) => void;
  toggleCallOutput: () => void;
  setSoundVolume: (userId: string, volume: number) => void;
  toggleVideo: (source: VideoSource) => Promise<void>;
  pendingVideo: VideoSource | undefined;
  toggleCall: () => void;
  toggleMute: () => void;
  microphoneMuted?: boolean;
  deafened?: boolean;
  toggleDeafen?: () => void;
  soundboardVolume?: number;
  setSoundboardVolume?: (volume: number) => void;
  participantAudio?: ParticipantAudioControls;
  noiseSuppression?: { enabled: boolean; toggle: () => void };
}
export function useRoomCall(client: MatrixClient, roomId: string) {
  const [requested, setRequested] = useState(false);
  const [state, setState] = useState<CallState>({ phase: "idle" });
  const audioContext = useRef<AudioContext>(undefined);
  const [members, setMembers] = useState<string[]>([]);
  const [output, setOutput] = useState(1);
  const outputLevel = useRef(1);
  const [audioFlags, setAudioFlags] = useState({ muted: false, deafened: false });
  const desiredAudio = useRef(audioFlags);
  const [soundboardVolume, setSoundboardVolume] = useState(1);
  const audibleVolume = useRef(1);
  const cueVolume = useRef(1);
  const [mutedMembers, setMutedMembers] = useState<ReadonlySet<string>>(() => new Set());
  const [soundVolumes, setSoundVolumes] = useState<Record<string, number>>({});
  const [voiceVolumes, setVoiceVolumes] = useState<Record<string, number>>({});
  const [mutedSoundboards, setMutedSoundboards] = useState<ReadonlySet<string>>(() => new Set());
  const audio = useRef<HTMLDivElement>(null);
  const controls = useRef<CallSessionControls | null>(null);
  const microphoneUpdates = useRef(Promise.resolve());
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const noiseSuppressionEnabled = useRef(true);
  const [tiles, setTiles] = useState<CallTile[]>([]);
  const [connectionStats, setConnectionStats] = useState<CallConnectionSample[]>([]);
  const [pendingVideo, setPendingVideo] = useState<VideoSource>();
  const changing = useRef(false);
  const pending = useRef(Promise.resolve());
  useEffect(() => {
    const element = audio.current;
    if (!requested || !element) return;
    const context = audioContext.current;
    cueVolume.current = desiredAudio.current.deafened ? 0 : outputLevel.current;
    let connected = false;
    let previousMembers: Set<string> | undefined;
    const memberNames = new Map<string, string | undefined>();
    const controller = new AbortController();
    const { signal } = controller;
    function withMemberName(tile: CallTile): CallTile {
      const name = !tile.local && tile.userId && memberNames.get(tile.userId);
      return name ? { ...tile, name } : tile;
    }
    function fail(cause: unknown) {
      if (signal.aborted) return;
      controller.abort();
      console.error("Call failed", cause);
      setState({ phase: "idle" });
      setRequested(false);
    }
    pending.current = pending.current
      .then(async () => {
        const { runCall } = await import("@/lib/call/session");
        await runCall({
          client,
          roomId,
          service,
          element,
          signal,
          fail,
          participants(next) {
            if (signal.aborted) return;
            setTiles(next.map(withMemberName));
            for (const { local, userId } of next) {
              if (local || !userId || memberNames.has(userId)) continue;
              memberNames.set(userId, undefined);
              void client
                .memberProfile(roomId, userId, false)
                .then(({ name }) => {
                  if (!name || signal.aborted) return;
                  memberNames.set(userId, name);
                  setTiles((current) => current.map(withMemberName));
                })
                .catch(() => undefined);
            }
          },
          members(next) {
            if (signal.aborted) return;
            const roster = new Set(next);
            const previous = previousMembers;
            if (connected && previous) {
              if (next.some((id) => !previous.has(id)))
                playCallTone(context, "join", cueVolume.current);
              else if ([...previous].some((id) => !roster.has(id)))
                playCallTone(context, "leave", cueVolume.current);
            }
            previousMembers = roster;
            setMembers(next);
          },
          connectionStats(sample) {
            setConnectionStats((previous) => [
              ...previous.filter((entry) => sample.time - entry.time < callStatsWindowMs),
              sample,
            ]);
          },
          audioContext: context,
          noiseSuppression: noiseSuppressionEnabled.current,
          microphoneMuted: () => desiredAudio.current.muted || desiredAudio.current.deafened,
          callOutput: () => cueVolume.current,
          ready(encrypted, sessionControls) {
            if (signal.aborted) return;
            if (!connected) playCallTone(context, "join", cueVolume.current);
            connected = true;
            controls.current = sessionControls;
            const { muted, deafened } = desiredAudio.current;
            setState({ phase: "connected", encrypted, muted: muted || deafened });
            sessionControls.setOutput(cueVolume.current);
            applyMicrophoneMute(sessionControls);
          },
        });
      })
      .catch(fail);
    return () => {
      controller.abort();
      if (context) {
        const close = () => void context.close().catch(() => undefined);
        if (connected && playCallTone(context, "leave", cueVolume.current))
          setTimeout(close, callToneDuration * 1000 + 30);
        else close();
      }
      controls.current = null;
      changing.current = false;
      microphoneUpdates.current = Promise.resolve();
    };
  }, [client, roomId, requested]);
  function resetCall() {
    setMembers([]);
    outputLevel.current = 1;
    cueVolume.current = desiredAudio.current.deafened ? 0 : 1;
    setOutput(cueVolume.current);
    setSoundboardVolume(1);
    audibleVolume.current = 1;
    setSoundVolumes({});
    setVoiceVolumes({});
    setMutedMembers(new Set());
    setMutedSoundboards(new Set());
    setTiles([]);
    setConnectionStats([]);
    setPendingVideo(undefined);
  }
  function joinCall() {
    try {
      audioContext.current = typeof AudioContext === "function" ? new AudioContext() : undefined;
      void audioContext.current?.resume().catch(() => undefined);
    } catch {
      audioContext.current = undefined;
    }
    resetCall();
    setState({ phase: "connecting" });
    setRequested(true);
  }
  function toggleCall() {
    if (!requested) {
      joinCall();
      return;
    }
    resetCall();
    setState({ phase: "idle" });
    setRequested(false);
  }
  function applyMicrophoneMute(session: CallSessionControls) {
    microphoneUpdates.current = microphoneUpdates.current.then(async () => {
      if (controls.current !== session) return;
      const { muted, deafened } = desiredAudio.current;
      try {
        await session.setMicrophoneMuted(muted || deafened);
      } catch (error) {
        if (controls.current === session) console.error("Could not change microphone mute", error);
      }
    });
  }

  function updateAudioFlags(next: typeof audioFlags) {
    desiredAudio.current = next;
    setAudioFlags(next);
    setState((current) =>
      current.phase === "connected" ? { ...current, muted: next.muted || next.deafened } : current,
    );
    if (controls.current) applyMicrophoneMute(controls.current);
  }

  function toggleMute() {
    const current = desiredAudio.current;
    if (!current.deafened) updateAudioFlags({ ...current, muted: !current.muted });
  }

  function toggleDeafen() {
    const current = desiredAudio.current;
    updateAudioFlags({ ...current, deafened: !current.deafened });
    setCallOutput(outputLevel.current);
  }

  async function toggleVideo(source: VideoSource) {
    const session = controls.current;
    if (!session || changing.current) return;
    changing.current = true;
    setPendingVideo(source);
    const enabled = tiles.some(
      (tile) => tile.local && tile.screen === (source === "screen") && tile.video,
    );
    try {
      await session.setEnabled(source, !enabled);
    } catch (error) {
      if (controls.current === session) console.error(`Could not change ${source} sharing`, error);
    } finally {
      if (controls.current === session) {
        changing.current = false;
        setPendingVideo(undefined);
      }
    }
  }
  function setCallOutput(value: number) {
    outputLevel.current = value;
    if (value > 0) audibleVolume.current = value;
    const effectiveOutput = desiredAudio.current.deafened ? 0 : value;
    cueVolume.current = effectiveOutput;
    controls.current?.setOutput(effectiveOutput);
    setOutput(effectiveOutput);
  }
  function setMemberMuted(userId: string, muted: boolean) {
    controls.current?.setMemberMuted(userId, muted);
    setMutedMembers((previous) => {
      const next = new Set(previous);
      if (muted) next.add(userId);
      else next.delete(userId);
      return next;
    });
  }
  const call: CallControls = {
    state,
    tiles,
    members,
    output,
    soundboardVolume,
    setSoundboardVolume(value) {
      controls.current?.setSoundboardVolume(value);
      setSoundboardVolume(value);
    },
    soundVolumes,
    mutedMembers,
    setMemberMuted,
    participantAudio: {
      voiceVolumes,
      mutedMembers,
      mutedSoundboards,
      setMemberMuted,
      setVoiceVolume(userId, volume) {
        controls.current?.setVoiceVolume(userId, volume);
        setVoiceVolumes((previous) => ({ ...previous, [userId]: volume }));
      },
      setSoundboardMuted(userId, muted) {
        controls.current?.setSoundboardMuted(userId, muted);
        setMutedSoundboards((previous) => {
          const next = new Set(previous);
          if (muted) next.add(userId);
          else next.delete(userId);
          return next;
        });
      },
    },
    async playSound(sound: PackItem) {
      await controls.current?.playSound(sound);
    },
    setCallOutput,
    toggleCallOutput: () => setCallOutput(outputLevel.current === 0 ? audibleVolume.current : 0),
    setSoundVolume(userId: string, value: number) {
      controls.current?.setSoundVolume(userId, value);
      setSoundVolumes((previous) => ({ ...previous, [userId]: value }));
    },
    toggleVideo,
    pendingVideo,
    toggleCall,
    toggleMute,
    microphoneMuted: audioFlags.muted || audioFlags.deafened,
    deafened: audioFlags.deafened,
    toggleDeafen,
    noiseSuppression: {
      enabled: noiseSuppression,
      toggle() {
        const session = controls.current;
        if (!session) return;
        const enabled = !noiseSuppressionEnabled.current;
        session.setNoiseSuppression(enabled);
        noiseSuppressionEnabled.current = enabled;
        setNoiseSuppression(enabled);
      },
    },
  };
  return { call, connectionStats, audio, joinCall };
}
