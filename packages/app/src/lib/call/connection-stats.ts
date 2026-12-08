import type { ConnectionQuality, LocalTrack, Room } from "livekit-client";

export interface CallConnectionSample {
  time: number;
  latencyMs: number | undefined;
  jitterMs: number | undefined;
  quality: ConnectionQuality | undefined;
  region: string | undefined;
}

export const callStatsWindowMs = 120_000;

function milliseconds(seconds: number | undefined) {
  return seconds !== undefined && Number.isFinite(seconds) && seconds >= 0
    ? seconds * 1000
    : undefined;
}

export async function readCallConnection(
  room: Room | undefined,
  track: LocalTrack | undefined,
): Promise<CallConnectionSample> {
  const local = room?.localParticipant;
  const report =
    room?.state === "connected"
      ? await track?.getRTCStatsReport().catch(() => undefined)
      : undefined;
  let pair: RTCIceCandidatePairStats | undefined;
  let nominated: RTCIceCandidatePairStats | undefined;
  let audio: { roundTripTime?: number; jitter?: number } | undefined;
  if (report) {
    for (const stat of report.values()) {
      if (stat.type === "transport") {
        const selected = report.get((stat as RTCTransportStats).selectedCandidatePairId ?? "");
        if (selected?.type === "candidate-pair") pair = selected as RTCIceCandidatePairStats;
      }
      if (stat.type === "candidate-pair" && stat.nominated && stat.state === "succeeded")
        nominated ??= stat as RTCIceCandidatePairStats;
      if (stat.type === "remote-inbound-rtp" && stat.kind === "audio")
        audio = stat as { roundTripTime?: number; jitter?: number };
    }
  }
  return {
    time: Date.now(),
    latencyMs:
      milliseconds((pair ?? nominated)?.currentRoundTripTime) ?? milliseconds(audio?.roundTripTime),
    jitterMs: milliseconds(audio?.jitter),
    quality: local?.connectionQuality,
    region: room?.serverInfo?.region,
  };
}
