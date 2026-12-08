import { Pause, Play, Volume2 } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { playbackPosition, youtubeVideoId, type Playback } from "./playback";
import { loadYouTube } from "./youtube";

interface Player {
  position(): number;
  duration(): number;
  buffering(): boolean;
  playing(): boolean;
  play(): void;
  pause(): void;
  seek(position: number, playing: boolean): void;
  volume(value: number): void;
}

interface PlayerProps {
  state: Playback;
  pending: boolean;
  volume: number;
  setVolume: (value: number) => void;
  onEnded: () => void;
  onPlayback: (playing: boolean, position: number) => Promise<boolean>;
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
  onEnded,
  onPlayback,
}: PlayerProps) {
  const surface = useRef<HTMLDivElement>(null);
  const [player, setPlayer] = useState<Player>();
  const [duration, setDuration] = useState(0);
  const [clockTime, setClockTime] = useState(Date.now);
  const [seek, setSeek] = useState<number>();
  const committingSeek = useRef(false);
  const changingYouTube = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState("");
  const youtube = youtubeVideoId(new URL(state.source));
  const file = youtube ? undefined : state.source;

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
          const engine = new api.Player(frame, {
            events: {
              onReady: ({ target }) => {
                if (!active) return;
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
                  volume: (value) => target.setVolume(value * 100),
                });
              },
              onStateChange: ({ data, target }) => {
                if (!active) return;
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
      video.playsInline = true;
      video.preload = "metadata";
      video.addEventListener("error", () => {
        if (active) setError("This link did not load as playable media.");
      });
      video.addEventListener(
        "loadedmetadata",
        () =>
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
            },
          }),
        { once: true },
      );
      video.src = file;
      container.append(video);
      dispose = () => {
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
    player?.volume(volume);
  }, [player, volume]);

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
    <>
      <div
        className={interactiveYouTube ? "screen screen-interactive" : "screen"}
        ref={surface}
        aria-label="Shared media player"
      />
      {manualYouTube && (
        <p className="player-note" role="status">
          Click the YouTube player to start playback here.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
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
          <span>{clock(seek ?? position)}</span>
          <input
            className="seek"
            aria-label="Seek for room"
            aria-valuetext={clock(seek ?? position)}
            type="range"
            min="0"
            max={duration || 1}
            step="0.1"
            value={seek ?? (duration ? position : 0)}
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
          <span>{duration > 0 ? clock(duration) : "–:––"}</span>
        </div>
        <label className="volume" title="Volume">
          <Volume2 aria-hidden="true" />
          <input
            aria-label="Volume"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={(event) => setVolume(event.currentTarget.valueAsNumber)}
          />
        </label>
      </div>
    </>
  );
}
