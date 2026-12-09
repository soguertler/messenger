interface YouTubePlayer {
  destroy(): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  playVideo(): void;
  pauseVideo(): void;
  cueVideoById(options: { videoId: string; startSeconds: number }): void;
  seekTo(position: number, allowSeekAhead: boolean): void;
  getPlaybackRate(): number;
  getAvailablePlaybackRates(): number[];
  setPlaybackRate(rate: number): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  getOptions(): string[];
  getOption(module: string, option: string): unknown;
  setOption(module: string, option: string, value: unknown): void;
}

interface YouTubeAPI {
  Player: new (
    iframe: HTMLIFrameElement,
    options: {
      events: {
        onReady(event: { target: YouTubePlayer }): void;
        onStateChange(event: { data: number; target: YouTubePlayer }): void;
        onApiChange(event: { target: YouTubePlayer }): void;
        onError(): void;
        onAutoplayBlocked(): void;
      };
    },
  ) => YouTubePlayer;
}

export function youtubeCaptions(player: YouTubePlayer) {
  if (!player.getOptions().includes("captions")) return;
  const tracks = player.getOption("captions", "tracklist");
  const current = player.getOption("captions", "track");
  const candidates: unknown[] = [current, ...(Array.isArray(tracks) ? tracks : [])];
  const options = candidates.filter(
    (track): track is { languageCode: string } =>
      !!track &&
      typeof track === "object" &&
      "languageCode" in track &&
      typeof track.languageCode === "string",
  );
  const track = options.find((option) => option.languageCode === navigator.language) ?? options[0];
  return track ? { track, enabled: options.some((option) => option === current) } : undefined;
}

declare global {
  interface Window {
    YT?: YouTubeAPI;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loading: Promise<YouTubeAPI> | undefined;

export function loadYouTube() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  loading ??= new Promise<YouTubeAPI>((resolve, reject) => {
    const script = document.createElement("script");
    function fail() {
      window.clearTimeout(timeout);
      script.remove();
      loading = undefined;
      reject(new Error("YouTube could not be loaded."));
    }

    const timeout = window.setTimeout(fail, 15_000);
    window.onYouTubeIframeAPIReady = () => {
      if (!window.YT?.Player) return fail();
      window.clearTimeout(timeout);
      resolve(window.YT);
    };
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}
