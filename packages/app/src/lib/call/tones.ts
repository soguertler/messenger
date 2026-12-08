const noteLength = 0.075;
const noteGap = 0.015;
export const callToneDuration = 2 * noteLength + noteGap;

export function playCallTone(
  context: AudioContext | undefined,
  kind: "join" | "leave",
  volume: number,
) {
  if (!context || context.state !== "running" || volume === 0) return false;

  const tone = context.createOscillator();
  const level = context.createGain();
  const now = context.currentTime;
  const notes = kind === "join" ? [440, 660] : [660, 440];
  for (const [index, frequency] of notes.entries()) {
    const start = now + index * (noteLength + noteGap);
    tone.frequency.setValueAtTime(frequency, start);
    level.gain.setValueAtTime(0, start);
    level.gain.linearRampToValueAtTime(0.06 * volume, start + 0.008);
    level.gain.linearRampToValueAtTime(0, start + noteLength);
  }
  tone.connect(level).connect(context.destination);
  tone.onended = () => {
    tone.disconnect();
    level.disconnect();
  };
  tone.start(now);
  tone.stop(now + callToneDuration);
  return true;
}
