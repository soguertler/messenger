import {
  Captions,
  Gauge,
  Maximize,
  Minimize,
  Pause,
  Play,
  Settings,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react";
import { playbackPosition, playbackRates, youtubeVideoId, type Playback } from "./playback";
import { loadYouTube, youtubeCaptions } from "./youtube";

interface Player {
  position(): number;
  duration(): number;
  buffering(): boolean;
  playing(): boolean;
  play(): void;
  pause(): void;
  seek(position: number, playing: boolean): void;
  volume(value: number): void;
  rate(value: number): void;
  subtitles(enabled: boolean): void;
}

interface PlayerProps {
  state: Playback;
  pending: boolean;
  volume: number;
  setVolume: (value: number) => void;
  muted: boolean;
  setMuted: (value: boolean) => void;
  onEnded: () => void;
  onPlayback: (playing: boolean, position: number, rate?: number) => Promise<boolean>;
}

function clock(seconds: number) {
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}

export function MediaPlayer({
  state,
  pending,
  volume,
  setVolume,
  muted,
  setMuted,
  onEnded,
  onPlayback,
}: PlayerProps) {
  const surface = useRef<HTMLDivElement>(null);
  const playerContainer = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [player, setPlayer] = useState<Player>();
  const [supportedRates, setSupportedRates] = useState<number[]>([1]);
  const [hasSubtitles, setHasSubtitles] = useState(false);
  const [subtitles, setSubtitles] = useState(false);
  const [duration, setDuration] = useState(0);
  const [clockTime, setClockTime] = useState(Date.now);
  const [seek, setSeek] = useState<number>();
  const committingSeek = useRef(false);
  const changingYouTube = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState("");
  const youtube = youtubeVideoId(new URL(state.source));
  const file = youtube ? undefined : state.source;
  const rate = state.rate ?? 1;
  const volumeLevel = muted ? 0 : volume;

  const position = playbackPosition(state, clockTime, duration || Infinity);
  const ended = duration > 0 && position >= duration;
  const playing = state.playing && !ended;
  const manualYouTube = !!youtube && blocked && playing;
  const interactiveYouTube = !!youtube && !pending;

  const reportEnded = useEffectEvent(onEnded);
  useEffect(() => {
    if (ended) reportEnded();
  }, [ended, state]);

  const changeFromYouTube = useEffectEvent(async (nextPlaying: boolean, time: number) => {
    if (nextPlaying) setBlocked(false);
    if (
      nextPlaying === playing ||
      pending ||
      changingYouTube.current ||
      (!nextPlaying &&
        (blocked ||
          document.visibilityState === "hidden" ||
          (duration > 0 && time >= duration - 0.15)))
    )
      return;
    changingYouTube.current = true;
    try {
      await onPlayback(nextPlaying, Number.isFinite(time) ? Math.max(0, time) : 0);
    } finally {
      changingYouTube.current = false;
    }
  });

  async function commitSeek(time: number) {
    if (pending || seek === undefined || committingSeek.current) return;
    committingSeek.current = true;
    try {
      await onPlayback(playing, time);
    } finally {
      committingSeek.current = false;
      setSeek(undefined);
    }
  }

  function cancelSeek() {
    if (!committingSeek.current) setSeek(undefined);
  }

  useEffect(() => {
    function updateFullscreen() {
      setFullscreen(document.fullscreenElement === playerContainer.current);
    }
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  async function toggleFullscreen() {
    setSettingsError("");
    try {
      if (fullscreen) await document.exitFullscreen();
      else await playerContainer.current?.requestFullscreen();
    } catch {
      setSettingsError("Fullscreen could not be opened.");
    }
  }

  useEffect(() => {
    const container = surface.current;
    if (!container) return;
    let dispose: (() => void) | undefined;
    let active = true;
    if (youtube) {
      void loadYouTube()
        .then((api) => {
          if (!active) return;
          const frame = document.createElement("iframe");
          const url = new URL(`https://www.youtube-nocookie.com/embed/${youtube}`);
          url.search = new URLSearchParams({
            enablejsapi: "1",
            controls: "0",
            playsinline: "1",
            origin: location.origin,
          }).toString();
          frame.tabIndex = -1;
          frame.title = "YouTube video";
          frame.allow = "autoplay; encrypted-media";
          frame.referrerPolicy = "strict-origin-when-cross-origin";
          frame.src = url.href;
          container.append(frame);
          let previousState: number | undefined;
          let applyingPause = false;
          let hasPlayed = false;
          let pausedSeek: number | undefined;
          let captions: ReturnType<typeof youtubeCaptions>;
          const refreshCaptions = (target: Parameters<typeof youtubeCaptions>[0]) => {
            const available = youtubeCaptions(target);
            if (!available) return;
            captions = available;
            setHasSubtitles(true);
            setSubtitles(available.enabled);
          };
          const engine = new api.Player(frame, {
            events: {
              onReady: ({ target }) => {
                if (!active) return;
                setSupportedRates(
                  playbackRates.filter((rate) => target.getAvailablePlaybackRates().includes(rate)),
                );
                refreshCaptions(target);
                const pause = () => {
                  if (applyingPause) return;
                  applyingPause = true;
                  target.pauseVideo();
                };
                setPlayer({
                  position: () => target.getCurrentTime(),
                  duration: () => target.getDuration(),
                  buffering: () => target.getPlayerState() === 3,
                  playing: () => target.getPlayerState() === 1,
                  play: () => {
                    pausedSeek = undefined;
                    applyingPause = false;
                    target.playVideo();
                  },
                  pause,
                  seek: (time, shouldPlay) => {
                    const status = target.getPlayerState();
                    if (shouldPlay || status === 2) {
                      pausedSeek = undefined;
                      target.seekTo(time, true);
                    } else if (!hasPlayed && status !== 1) {
                      target.cueVideoById({ videoId: youtube, startSeconds: time });
                    } else if (status === 0) {
                      target.seekTo(time, true);
                      pause();
                    } else {
                      // pauseVideo settles asynchronously. Seeking before that can restart playback.
                      pausedSeek = time;
                      pause();
                    }
                  },
                  volume: (value) => {
                    if (value === 0) target.mute();
                    else target.unMute();
                    target.setVolume(Math.round(value * 100));
                  },
                  rate: (value) => {
                    if (
                      target.getPlaybackRate() !== value &&
                      target.getAvailablePlaybackRates().includes(value)
                    )
                      target.setPlaybackRate(value);
                  },
                  subtitles: (enabled) => {
                    if (captions)
                      target.setOption("captions", "track", enabled ? captions.track : {});
                  },
                });
              },
              onApiChange: ({ target }) => {
                if (active) refreshCaptions(target);
              },
              onStateChange: ({ data, target }) => {
                if (!active) return;
                if (data === 1 || data === 5)
                  setSupportedRates(
                    playbackRates.filter((rate) =>
                      target.getAvailablePlaybackRates().includes(rate),
                    ),
                  );
                if (data === 1) {
                  hasPlayed = true;
                  if (!applyingPause) void changeFromYouTube(true, target.getCurrentTime());
                } else if (data === 2) {
                  if (!applyingPause && previousState === 1)
                    void changeFromYouTube(false, target.getCurrentTime());
                  applyingPause = false;
                  if (pausedSeek !== undefined) {
                    const time = pausedSeek;
                    pausedSeek = undefined;
                    target.seekTo(time, true);
                  }
                }
                previousState = data;
              },
              onError: () => {
                if (active) setError("This video could not be played in the YouTube embed.");
              },
              onAutoplayBlocked: () => {
                if (active) setBlocked(true);
              },
            },
          });
          dispose = () => engine.destroy();
        })
        .catch(() => {
          if (active) setError("YouTube could not be loaded.");
        });
    } else if (file) {
      const video = document.createElement("video");
      const subtitleTracks = () =>
        Array.from(video.textTracks).filter(
          (track) => track.kind === "captions" || track.kind === "subtitles",
        );
      const refreshSubtitles = () => {
        const tracks = subtitleTracks();
        setHasSubtitles(tracks.length > 0);
        setSubtitles(tracks.some((track) => track.mode === "showing"));
      };
      video.textTracks.addEventListener("addtrack", refreshSubtitles);
      video.textTracks.addEventListener("removetrack", refreshSubtitles);
      video.playsInline = true;
      video.preload = "metadata";
      video.addEventListener("error", () => {
        if (active) setError("This link did not load as playable media.");
      });
      video.addEventListener(
        "loadedmetadata",
        () => {
          if (!active) return;
          setSupportedRates(playbackRates);
          refreshSubtitles();
          setPlayer({
            position: () => video.currentTime,
            duration: () => video.duration,
            buffering: () => video.seeking || video.readyState < 3,
            playing: () => !video.paused,
            play: () => {
              void video.play().catch((cause: unknown) => {
                if (active && cause instanceof DOMException && cause.name === "NotAllowedError")
                  setBlocked(true);
              });
            },
            pause: () => video.pause(),
            seek: (time) => {
              video.currentTime = time;
            },
            volume: (value) => {
              video.volume = value;
              video.muted = value === 0;
            },
            rate: (value) => {
              if (video.playbackRate !== value) video.playbackRate = value;
            },
            subtitles: (enabled) => {
              const tracks = subtitleTracks();
              const preferred =
                tracks.find((track) => track.language === navigator.language) ?? tracks[0];
              for (const track of tracks)
                track.mode = enabled && track === preferred ? "showing" : "disabled";
            },
          });
        },
        { once: true },
      );
      video.src = file;
      container.append(video);
      dispose = () => {
        video.textTracks.removeEventListener("addtrack", refreshSubtitles);
        video.textTracks.removeEventListener("removetrack", refreshSubtitles);
        video.pause();
        video.removeAttribute("src");
        video.load();
      };
    }
    return () => {
      active = false;
      dispose?.();
      container.replaceChildren();
    };
  }, [file, youtube]);

  useEffect(() => {
    player?.volume((100 ** volumeLevel - 1) / 99);
  }, [player, volumeLevel]);

  useEffect(() => {
    const frame = surface.current?.querySelector("iframe");
    if (frame) frame.tabIndex = interactiveYouTube ? 0 : -1;
  }, [interactiveYouTube, player]);

  useEffect(() => {
    if (!player || error) return;
    function synchronize(force: boolean) {
      if (!player) return;
      const length = player.duration();
      const bounded = Number.isFinite(length) && length > 0;
      const now = Date.now();
      const target = playbackPosition(state, now, bounded ? length : Infinity);
      setDuration(bounded ? length : 0);
      setClockTime(now);
      if (changingYouTube.current || (state.playing && blocked)) return;
      player.rate(state.rate ?? 1);
      const shouldPlay = state.playing && (!bounded || target < length);
      if (!shouldPlay && player.playing()) player.pause();
      if (
        (force || !player.buffering()) &&
        Math.abs(player.position() - target) > (force ? 0.1 : 1.5)
      )
        player.seek(target, shouldPlay);
      if (force && shouldPlay && !player.playing()) player.play();
    }

    synchronize(true);
    const interval = window.setInterval(() => synchronize(false), 500);
    return () => window.clearInterval(interval);
  }, [blocked, error, player, state]);

  return (
    <div className="media-player" ref={playerContainer}>
      <div
        className={interactiveYouTube ? "screen screen-interactive" : "screen"}
        ref={surface}
        aria-label="Shared media player"
      />
      <div className="controls">
        {blocked && playing && !youtube ? (
          <button
            onClick={() => {
              setBlocked(false);
              player?.play();
            }}
          >
            Resume here
          </button>
        ) : (
          <button
            className="icon-button playback-toggle"
            aria-label={playing ? "Pause for room" : "Play for room"}
            title={playing ? "Pause for room" : "Play for room"}
            disabled={!player || !!error}
            aria-disabled={pending || undefined}
            onClick={() => {
              if (pending) return;
              void onPlayback(
                !playing,
                ended ? 0 : playbackPosition(state, Date.now(), duration || Infinity),
              );
            }}
          >
            {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          </button>
        )}
        <div className="timeline">
          <input
            className="seek"
            aria-label="Seek for room"
            aria-valuetext={clock(seek ?? position)}
            type="range"
            min="0"
            max={duration || 1}
            step="0.1"
            value={seek ?? (duration ? position : 0)}
            style={
              {
                "--range-progress": `${duration ? ((seek ?? position) / duration) * 100 : 0}%`,
              } as CSSProperties
            }
            disabled={!duration || !!error}
            aria-disabled={pending || undefined}
            onChange={(event) => {
              if (!pending) setSeek(event.currentTarget.valueAsNumber);
            }}
            onPointerUp={(event) => void commitSeek(event.currentTarget.valueAsNumber)}
            onKeyUp={(event) => void commitSeek(event.currentTarget.valueAsNumber)}
            onBlur={cancelSeek}
            onPointerCancel={cancelSeek}
          />
          <span>{clock(seek ?? position)}</span>
          <span>{duration > 0 ? clock(duration) : "–:––"}</span>
        </div>
        <div className="volume">
          <button
            type="button"
            className="secondary icon-button player-tool"
            aria-label={muted ? "Unmute" : "Mute"}
            title={muted ? "Unmute" : "Mute"}
            onClick={() => setMuted(!muted)}
          >
            {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          </button>
          <input
            aria-label="Volume"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volumeLevel}
            style={{ "--range-progress": `${volumeLevel * 100}%` } as CSSProperties}
            onChange={(event) => {
              const level = event.currentTarget.valueAsNumber;
              setMuted(level === 0);
              if (level > 0) setVolume(level);
            }}
          />
        </div>
        <details
          className="player-settings"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              event.currentTarget.open = false;
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !event.currentTarget.open) return;
            event.stopPropagation();
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }}
        >
          <summary
            className="secondary icon-button player-tool"
            aria-label="Player settings"
            title="Player settings"
          >
            <Settings aria-hidden="true" />
          </summary>
          <div className="player-settings-panel">
            {hasSubtitles && (
              <label>
                <Captions aria-hidden="true" />
                Subtitles
                <input
                  type="checkbox"
                  checked={subtitles}
                  onChange={(event) => {
                    const enabled = event.currentTarget.checked;
                    player?.subtitles(enabled);
                    setSubtitles(enabled);
                  }}
                />
              </label>
            )}
            <label>
              <Gauge aria-hidden="true" />
              Playback speed
              <select
                value={rate}
                disabled={!player || !!error || pending}
                onChange={(event) => {
                  void onPlayback(
                    playing,
                    playbackPosition(state, Date.now(), duration || Infinity),
                    Number(event.currentTarget.value),
                  );
                }}
              >
                {[...new Set([...supportedRates, rate])]
                  .sort((a, b) => a - b)
                  .map((value) => (
                    <option key={value} value={value}>
                      {value === 1 ? "Normal" : `${value}×`}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        </details>
        <button
          type="button"
          className="secondary icon-button player-tool"
          aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
          title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
          onClick={() => void toggleFullscreen()}
        >
          {fullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
        </button>
      </div>
      {manualYouTube && (
        <p className="player-note" role="status">
          Click the YouTube player to start playback here.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {settingsError && <p role="status">{settingsError}</p>}
    </div>
  );
}
