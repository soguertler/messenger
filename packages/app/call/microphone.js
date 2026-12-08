import { loadRnnoise, RnnoiseWorkletNode } from "./noise-suppressor.js";

let model;
export async function captureMicrophone(
  constraints = { audio: { noiseSuppression: false } },
  noiseSuppression = true,
) {
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  const [input] = stream.getAudioTracks();
  if (!input) return { stream };
  let context;
  let processor;
  let output;
  let released = false;
  function release() {
    if (released) return;
    released = true;
    input.stop();
    processor?.destroy();
    if (context && context.state !== "closed") void context.close();
    window.removeEventListener("pagehide", release);
  }
  try {
    context = new AudioContext({ sampleRate: 48000 });
    model ??= loadRnnoise({
      url: new URL("./rnnoise.wasm", import.meta.url).href,
      simdUrl: new URL("./rnnoise_simd.wasm", import.meta.url).href,
    }).catch((error) => {
      model = undefined;
      throw error;
    });
    const [wasmBinary] = await Promise.all([
      model,
      context.audioWorklet.addModule(new URL("./rnnoise/workletProcessor.js", import.meta.url)),
      context.resume(),
    ]);
    processor = new RnnoiseWorkletNode(context, { maxChannels: 1, wasmBinary });
    processor.channelCount = 1;
    processor.channelCountMode = "explicit";
    const destination = context.createMediaStreamDestination();
    destination.channelCount = 1;
    const source = context.createMediaStreamSource(new MediaStream([input]));
    processor.connect(destination);
    source.connect(noiseSuppression ? processor : destination);
    [output] = destination.stream.getAudioTracks();
    const settings = output.getSettings.bind(output);
    output.getSettings = () => {
      const { deviceId, groupId } = input.getSettings();
      return { ...settings(), deviceId, groupId };
    };
    const stop = output.stop.bind(output);
    output.stop = () => {
      stop();
      release();
    };
    input.addEventListener(
      "ended",
      () => {
        output.stop();
        output.dispatchEvent(new Event("ended"));
      },
      { once: true },
    );
    window.addEventListener("pagehide", release, { once: true });
    stream.removeTrack(input);
    stream.addTrack(output);
    return {
      stream,
      setNoiseSuppression(enabled) {
        if (released || enabled === noiseSuppression) return;
        source.disconnect();
        source.connect(enabled ? processor : destination);
        noiseSuppression = enabled;
      },
    };
  } catch (error) {
    release();
    for (const track of stream.getTracks()) track.stop();
    throw error;
  }
}
