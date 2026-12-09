import type { MatrixClient } from "@/lib/matrix";
import { decodeSound, isMxc, record, soundBytes, type PackItem } from "@/lib/media-packs";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function soundPacket(sound: PackItem) {
  const shortcode = encoder.encode(sound.shortcode).length <= 100 ? sound.shortcode : undefined;
  const bytes = encoder.encode(JSON.stringify({ url: sound.url, shortcode }));
  if (!isMxc(sound.url) || bytes.length > 1024) throw new Error("Invalid sound reference.");
  return bytes;
}

export function readSoundPacket(bytes: Uint8Array) {
  if (bytes.length > 1024) return;
  try {
    const { url, shortcode } = record(JSON.parse(decoder.decode(bytes)));
    if (!isMxc(url)) return;
    if (
      shortcode !== undefined &&
      (typeof shortcode !== "string" || encoder.encode(shortcode).length > 100)
    )
      return;
    return url;
  } catch {
    return;
  }
}

export function createSoundboard(client: MatrixClient, signal: AbortSignal, context: AudioContext) {
  const output = context.createGain();
  output.connect(context.destination);
  let callVolume = 1;
  let soundboardVolume = 1;
  const levels = new Map<string, number>();
  const muted = new Set<string>();
  const gains = new Map<string, GainNode>();
  const cache = new Map<string, Promise<AudioBuffer>>();
  const senders = new Map<string, { last: number; active: number }>();

  function sound(url: string) {
    const existing = cache.get(url);
    if (existing) return existing;
    const pending = client
      .packMedia(url, soundBytes, AbortSignal.any([signal, AbortSignal.timeout(5000)]))
      .then((file) => decodeSound(context, file))
      .catch((error: unknown) => {
        if (cache.get(url) === pending) cache.delete(url);
        throw error;
      });
    if (cache.size >= 24) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(url, pending);
    return pending;
  }

  return {
    resume: () => context.resume(),
    setOutput(volume: number) {
      callVolume = volume;
      output.gain.value = callVolume * soundboardVolume;
    },
    setSoundboardVolume(volume: number) {
      soundboardVolume = volume;
      output.gain.value = callVolume * soundboardVolume;
    },
    setVolume(userId: string, volume: number) {
      levels.set(userId, volume);
      const gain = gains.get(userId);
      if (gain && !muted.has(userId)) gain.gain.value = volume;
    },
    setMuted(userId: string, value: boolean) {
      if (value) muted.add(userId);
      else muted.delete(userId);
      const gain = gains.get(userId);
      if (gain) gain.gain.value = value ? 0 : (levels.get(userId) ?? 1);
    },
    async play(userId: string, url: string) {
      if (
        signal.aborted ||
        output.gain.value === 0 ||
        levels.get(userId) === 0 ||
        muted.has(userId)
      )
        return;
      const sender = senders.get(userId) ?? { last: -Infinity, active: 0 };
      const now = performance.now();
      if (now - sender.last < 400 || sender.active >= 3 || context.state !== "running") return;
      senders.set(userId, sender);
      sender.last = now;
      sender.active++;
      let playing = false;
      try {
        const buffer = await sound(url);
        if (
          signal.aborted ||
          output.gain.value === 0 ||
          levels.get(userId) === 0 ||
          muted.has(userId) ||
          performance.now() - now > 5000
        )
          return;
        let gain = gains.get(userId);
        if (!gain) {
          gain = context.createGain();
          gain.gain.value = levels.get(userId) ?? 1;
          gain.connect(output);
          gains.set(userId, gain);
        }
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(gain);
        source.onended = () => {
          source.disconnect();
          sender.active--;
        };
        source.start();
        playing = true;
      } finally {
        if (!playing) sender.active--;
      }
    },
  };
}
