"use client";

import { newOperationId } from "@/src/core/ids/operation-id";
import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Locale } from "@/src/i18n/text";

export type AudioTrack = {
  id: string;
  fileId: string;
  title: string;
  artist: string;
  positionSeconds: number;
};
type Engine = {
  current: AudioTrack | null;
  queue: AudioTrack[];
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  error: string;
  sleepAt: number | null;
  ambient: "rain" | "wind" | null;
  playQueue: (tracks: AudioTrack[], index: number) => void;
  toggle: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  setSleepMinutes: (minutes: number) => void;
  toggleAmbient: (kind: "rain" | "wind") => void;
};
const Context = createContext<Engine | null>(null);
export function useAudioEngine() {
  const value = useContext(Context);
  if (!value) throw new Error("AUDIO_ENGINE_MISSING");
  return value;
}
export function AudioProvider({
  ownerId,
  locale,
  children,
}: {
  ownerId: string;
  locale: Locale;
  children: React.ReactNode;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const ambientRef = useRef<{
    context: AudioContext;
    source: AudioBufferSourceNode;
    gain: GainNode;
  } | null>(null);
  const lastPersist = useRef(0);
  const [queue, setQueue] = useState<AudioTrack[]>([]);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [error, setError] = useState("");
  const [sleepAt, setSleepAt] = useState<number | null>(null);
  const [ambient, setAmbient] = useState<"rain" | "wind" | null>(null);
  const current = queue[index] ?? null;
  const persist = useCallback(
    (track: AudioTrack | null, seconds: number, length: number) => {
      if (!track) return;
      void fetch("/api/audio/progress", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trackId: track.id,
          positionSeconds: Math.max(0, seconds),
          durationSeconds:
            Number.isFinite(length) && length > 0 ? length : null,
          operationId: newOperationId(),
        }),
      }).catch(() => undefined);
    },
    [],
  );
  const start = useCallback(
    (track: AudioTrack, list: AudioTrack[], at: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      setQueue(list);
      setIndex(at);
      setError("");
      setPlaying(false);
      audio.pause();
      audio.src = `/api/files/${track.fileId}/content`;
      audio.load();
      audio.onloadedmetadata = () => {
        if (
          track.positionSeconds > 0 &&
          track.positionSeconds < audio.duration - 1
        )
          audio.currentTime = track.positionSeconds;
      };
      void audio
        .play()
        .then(() => setPlaying(true))
        .catch(() => {
          setPlaying(false);
          setError(
            locale === "fa"
              ? "پخش شروع نشد؛ دوباره لمس کنید."
              : "Playback did not start. Tap play again.",
          );
        });
    },
    [locale],
  );
  const playQueue = (list: AudioTrack[], at: number) => {
    if (!list[at]) return;
    start(list[at], list, at);
  };
  const toggle = () => {
    const audio = audioRef.current;
    if (!audio || !current) return;
    if (audio.paused)
      void audio
        .play()
        .then(() => setPlaying(true))
        .catch(() => {
          setPlaying(false);
          setError(locale === "fa" ? "پخش پشتیبانی نشد." : "Playback failed.");
        });
    else {
      audio.pause();
      setPlaying(false);
      persist(current, audio.currentTime, audio.duration);
    }
  };
  const next = () => {
    const audio = audioRef.current;
    if (!audio || !current || index >= queue.length - 1) return;
    persist(current, audio.currentTime, audio.duration);
    start(queue[index + 1], queue, index + 1);
  };
  const previous = () => {
    const audio = audioRef.current;
    if (!audio || !current) return;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      setPosition(0);
      return;
    }
    if (index <= 0) return;
    persist(current, audio.currentTime, audio.duration);
    start(queue[index - 1], queue, index - 1);
  };
  const seek = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration)) return;
    audio.currentTime = Math.max(0, Math.min(seconds, audio.duration));
    setPosition(audio.currentTime);
  };
  const setVolume = (value: number) => {
    const bounded = Math.max(0, Math.min(1, value));
    if (audioRef.current) audioRef.current.volume = bounded;
    if (ambientRef.current) ambientRef.current.gain.gain.value = bounded * 0.18;
    setVolumeState(bounded);
  };
  const stopAmbient = () => {
    const active = ambientRef.current;
    ambientRef.current = null;
    if (active) {
      try {
        active.source.stop();
      } catch {
        /* already stopped */
      }
      void active.context.close().catch(() => undefined);
    }
    setAmbient(null);
  };
  const toggleAmbient = (kind: "rain" | "wind") => {
    if (ambient === kind) {
      stopAmbient();
      return;
    }
    stopAmbient();
    setError("");
    if (typeof AudioContext === "undefined") {
      setError(
        locale === "fa"
          ? "صدای محیطی در این مرورگر پشتیبانی نمی‌شود."
          : "Ambient audio is unsupported in this browser.",
      );
      return;
    }
    try {
      const context = new AudioContext();
      const length = Math.max(1, Math.floor(context.sampleRate * 2));
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const samples = buffer.getChannelData(0);
      let seed = kind === "rain" ? 45721 : 98117;
      let smooth = 0;
      for (let index = 0; index < samples.length; index++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        const noise = (seed >>> 0) / 2147483648 - 1;
        smooth =
          kind === "wind"
            ? smooth * 0.992 + noise * 0.008
            : smooth * 0.83 + noise * 0.17;
        samples[index] = kind === "wind" ? smooth * 4 : smooth;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = kind === "wind" ? 750 : 6500;
      const gain = context.createGain();
      gain.gain.value = volume * 0.18;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(context.destination);
      source.start();
      ambientRef.current = { context, source, gain };
      void context
        .resume()
        .then(() => {
          if (ambientRef.current?.context === context) setAmbient(kind);
        })
        .catch(() => {
          stopAmbient();
          setError(
            locale === "fa"
              ? "صدای محیطی شروع نشد."
              : "Ambient audio did not start.",
          );
        });
    } catch {
      stopAmbient();
      setError(
        locale === "fa"
          ? "صدای محیطی شروع نشد."
          : "Ambient audio did not start.",
      );
    }
  };
  const setSleepMinutes = (minutes: number) =>
    setSleepAt(minutes > 0 ? Date.now() + minutes * 60000 : null);
  useEffect(() => {
    if (!sleepAt) return;
    const timer = window.setTimeout(
      () => {
        audioRef.current?.pause();
        setPlaying(false);
        const active = ambientRef.current;
        ambientRef.current = null;
        if (active) {
          try {
            active.source.stop();
          } catch {
            /* already stopped */
          }
          void active.context.close().catch(() => undefined);
        }
        setAmbient(null);
        setSleepAt(null);
      },
      Math.max(0, sleepAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [sleepAt]);
  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.title,
      artist: current.artist,
    });
    navigator.mediaSession.setActionHandler("play", () => {
      void audioRef.current?.play().then(() => setPlaying(true));
    });
    navigator.mediaSession.setActionHandler("pause", () => {
      audioRef.current?.pause();
      setPlaying(false);
    });
    navigator.mediaSession.setActionHandler("nexttrack", next);
    navigator.mediaSession.setActionHandler("previoustrack", previous);
    return () => {
      navigator.mediaSession.metadata = null;
      for (const action of [
        "play",
        "pause",
        "nexttrack",
        "previoustrack",
      ] as MediaSessionAction[])
        navigator.mediaSession.setActionHandler(action, null);
    };
    // The handlers follow the current track and queue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, index, queue]);
  useEffect(
    () => () => {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
      const active = ambientRef.current;
      ambientRef.current = null;
      if (active) {
        try {
          active.source.stop();
        } catch {
          /* already stopped */
        }
        void active.context.close().catch(() => undefined);
      }
    },
    [ownerId],
  );
  const value: Engine = {
    current,
    queue,
    playing,
    position,
    duration,
    volume,
    error,
    sleepAt,
    ambient,
    playQueue,
    toggle,
    next,
    previous,
    seek,
    setVolume,
    setSleepMinutes,
    toggleAmbient,
  };
  const fa = locale === "fa";
  return (
    <Context.Provider value={value}>
      {children}
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          setPosition(audio.currentTime);
          if (current && Date.now() - lastPersist.current > 15000) {
            lastPersist.current = Date.now();
            persist(current, audio.currentTime, audio.duration);
          }
        }}
        onDurationChange={(event) =>
          setDuration(event.currentTarget.duration || 0)
        }
        onEnded={() => {
          setPlaying(false);
          if (index < queue.length - 1) next();
          else if (current) persist(current, 0, duration);
        }}
        onError={() => {
          setPlaying(false);
          setError(fa ? "فایل صوتی پخش نشد." : "Audio could not be played.");
        }}
      />
      {(current || ambient) && (
        <aside
          className="audio-mini glass-panel"
          aria-label={fa ? "پخش‌کنندهٔ صوتی" : "Audio player"}
        >
          <span className="row-main">
            <strong>
              {current?.title ??
                (ambient === "rain"
                  ? fa
                    ? "باران"
                    : "Rain"
                  : fa
                    ? "باد"
                    : "Wind")}
            </strong>
            <small>
              {current?.artist ??
                (fa ? "صدای تولیدشده در دستگاه" : "Generated on device")}
            </small>
          </span>
          {current && (
            <>
              <button
                type="button"
                className="secondary-button"
                onClick={previous}
                aria-label={fa ? "قبلی" : "Previous"}
              >
                ⏮
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={toggle}
                aria-label={
                  playing ? (fa ? "مکث" : "Pause") : fa ? "پخش" : "Play"
                }
              >
                {playing ? "⏸" : "▶"}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={next}
                aria-label={fa ? "بعدی" : "Next"}
              >
                ⏭
              </button>
            </>
          )}
          {ambient && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => toggleAmbient(ambient)}
            >
              {fa ? "توقف صدای محیطی" : "Stop ambience"}
            </button>
          )}
          <Link href={`/${locale}/audio`} className="text-link">
            {fa ? "باز کردن" : "Open"}
          </Link>
          {error && <span role="alert">{error}</span>}
        </aside>
      )}
    </Context.Provider>
  );
}
