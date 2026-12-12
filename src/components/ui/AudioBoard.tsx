"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import type { Locale } from "@/src/i18n/text";
import { FileUploader, type UploadedFile } from "./FileUploader";
import { useAudioEngine, type AudioTrack } from "./AudioEngine";
import { useHydrated } from "./useHydrated";

type Playlist = {
  id: string;
  name: string;
  trackIds: string[];
  version: number;
};
type Overview = { tracks: AudioTrack[]; playlists: Playlist[] };
export function AudioBoard({
  locale,
  initial,
  initialFiles,
}: {
  locale: Locale;
  initial: Overview;
  initialFiles: UploadedFile[];
}) {
  const fa = locale === "fa";
  const engine = useAudioEngine();
  const ready = useHydrated();
  const [tracks, setTracks] = useState(initial.tracks);
  const [playlists, setPlaylists] = useState(initial.playlists);
  const [files, setFiles] = useState(initialFiles);
  const [fileId, setFileId] = useState(initialFiles[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(url: string, value: unknown) {
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(value as object),
          operationId: newOperationId(),
        }),
      });
      if (!response.ok)
        throw new Error((await response.json()).error ?? "SAVE_FAILED");
      return (await response.json()).value;
    } finally {
      setBusy(false);
    }
  }
  async function addTrack(event: React.FormEvent) {
    event.preventDefault();
    try {
      const result: AudioTrack = await send("/api/audio/tracks", {
        fileId,
        title,
        artist,
      });
      setTracks((current) => [result, ...current]);
      setTitle("");
      setArtist("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    }
  }
  async function addPlaylist(event: React.FormEvent) {
    event.preventDefault();
    try {
      const result: Playlist = await send("/api/audio/playlists", {
        name,
        trackIds: selected,
      });
      setPlaylists((current) => [result, ...current]);
      setName("");
      setSelected([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "SAVE_FAILED");
    }
  }
  const available = files.filter(
    (file) =>
      file.mime.startsWith("audio/") &&
      !tracks.some((track) => track.fileId === file.id),
  );
  return (
    <div className="page-stack">
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "صدای محیطی" : "Ambient sounds"}</h2>
        <p>
          {fa
            ? "باران و باد با الگوریتم ساده در مرورگر تولید می‌شوند؛ فایل یا مجوز بیرونی ندارند و فقط با لمس شما شروع می‌شوند."
            : "Rain and wind are generated locally in the browser. No external sound file is used; playback starts only when you tap."}
        </p>
        <div className="module-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={!ready}
            onClick={() => engine.toggleAmbient("rain")}
          >
            {engine.ambient === "rain"
              ? fa
                ? "توقف باران"
                : "Stop rain"
              : fa
                ? "پخش باران"
                : "Play rain"}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!ready}
            onClick={() => engine.toggleAmbient("wind")}
          >
            {engine.ambient === "wind"
              ? fa
                ? "توقف باد"
                : "Stop wind"
              : fa
                ? "پخش باد"
                : "Play wind"}
          </button>
        </div>
        <label className="field-label" htmlFor="ambient-volume">{fa ? "بلندی صدا" : "Volume"}</label>
        <input id="ambient-volume" type="range" min={0} max={1} step={0.05} value={engine.volume}
          onChange={(event) => engine.setVolume(Number(event.target.value))} />
        <label className="field-label" htmlFor="ambient-sleep">{fa ? "تایمر خواب" : "Sleep timer"}</label>
        <GlassSelect id="ambient-sleep" value={engine.sleepAt ? "active" : "0"} onChange={(event) =>
          engine.setSleepMinutes(Number(event.target.value))}>
          <option value="0">{fa ? "خاموش" : "Off"}</option><option value="15">15 min</option>
          <option value="30">30 min</option><option value="60">60 min</option>
          {engine.sleepAt && <option value="active">{fa ? "فعال" : "Active"}</option>}</GlassSelect>
        {engine.error && <p role="alert">{engine.error}</p>}
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "پخش‌کننده" : "Player"}</h2>
        {engine.current ? (
          <>
            <strong>{engine.current.title}</strong>
            <p>{engine.current.artist}</p>
            <div className="module-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={engine.previous}
              >
                {fa ? "قبلی" : "Previous"}
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={engine.toggle}
              >
                {engine.playing ? (fa ? "مکث" : "Pause") : fa ? "پخش" : "Play"}
              </button>
              <button
                className="secondary-button"
                type="button"
                onClick={engine.next}
              >
                {fa ? "بعدی" : "Next"}
              </button>
            </div>
            <label className="field-label" htmlFor="audio-seek">
              {fa ? "موقعیت" : "Position"} {Math.floor(engine.position)}s /{" "}
              {Math.floor(engine.duration || 0)}s
            </label>
            <input
              id="audio-seek"
              type="range"
              min={0}
              max={Number.isFinite(engine.duration) ? engine.duration : 0}
              value={engine.position}
              onChange={(event) => engine.seek(Number(event.target.value))}
            />
            <label className="field-label" htmlFor="audio-volume">
              {fa ? "صدا" : "Volume"}
            </label>
            <input
              id="audio-volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={engine.volume}
              onChange={(event) => engine.setVolume(Number(event.target.value))}
            />
            <label className="field-label" htmlFor="audio-sleep">
              {fa ? "تایمر خواب" : "Sleep timer"}
            </label>
            <GlassSelect
              id="audio-sleep"
              value={engine.sleepAt ? "active" : "0"}
              onChange={(event) =>
                engine.setSleepMinutes(Number(event.target.value))
              }
            >
              <option value="0">{fa ? "خاموش" : "Off"}</option>
              <option value="15">15 min</option>
              <option value="30">30 min</option>
              <option value="60">60 min</option>
              {engine.sleepAt && (
                <option value="active">{fa ? "فعال" : "Active"}</option>
              )}
            </GlassSelect>
            {engine.error && <p role="alert">{engine.error}</p>}
          </>
        ) : (
          <p className="empty-message">
            {fa
              ? "یک فایل را برای شروع پخش لمس کنید."
              : "Tap a track to start playback."}
          </p>
        )}
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "افزودن فایل صوتی خصوصی" : "Upload private audio"}</h2>
        <FileUploader
          locale={locale}
          accept="audio/*,.mp3,.ogg,.wav,.m4a"
          onUploaded={(file) => {
            if (file.mime.startsWith("audio/")) {
              setFiles((current) => [file, ...current]);
              setFileId(file.id);
            }
          }}
        />
        <form className="module-form" onSubmit={addTrack}>
          <label className="field-label" htmlFor="track-file">
            {fa ? "فایل" : "File"}
          </label>
          <GlassSelect
            id="track-file"
            value={fileId}
            required
            onChange={(event) => setFileId(event.target.value)}
          >
            <option value="">{fa ? "انتخاب فایل" : "Select a file"}</option>
            {available.map((file) => (
              <option value={file.id} key={file.id}>
                {file.filename}
              </option>
            ))}
          </GlassSelect>
          <label className="field-label" htmlFor="track-title">
            {fa ? "عنوان" : "Title"}
          </label>
          <input
            id="track-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            maxLength={160}
          />
          <label className="field-label" htmlFor="track-artist">
            {fa ? "هنرمند / منبع" : "Artist / source"}
          </label>
          <input
            id="track-artist"
            value={artist}
            onChange={(event) => setArtist(event.target.value)}
            maxLength={120}
          />
          <button
            className="primary-button"
            disabled={busy || !available.some((file) => file.id === fileId)}
          >
            {fa ? "افزودن به کتابخانه" : "Add to library"}
          </button>
        </form>
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "فایل‌ها" : "Tracks"}</h2>
        {tracks.length ? (
          <div className="item-list">
            {tracks.map((track, index) => (
              <div className="list-row" key={track.id}>
                <span className="row-main">
                  <strong>{track.title}</strong>
                  <small>
                    {track.artist} · {Math.floor(track.positionSeconds)}s
                  </small>
                </span>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => engine.playQueue(tracks, index)}
                >
                  {fa ? "پخش" : "Play"}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-message">
            {fa ? "فایل صوتی ندارید." : "No tracks yet."}
          </p>
        )}
      </section>
      <section className="content-card glass-panel module-section">
        <h2>{fa ? "فهرست‌های پخش" : "Playlists"}</h2>
        <form className="module-form" onSubmit={addPlaylist}>
          <label className="field-label" htmlFor="playlist-name">
            {fa ? "نام" : "Name"}
          </label>
          <input
            id="playlist-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={100}
          />
          <div className="module-actions">
            {tracks.map((track) => (
              <label key={track.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(track.id)}
                  onChange={(event) =>
                    setSelected((value) =>
                      event.target.checked
                        ? [...value, track.id]
                        : value.filter((id) => id !== track.id),
                    )
                  }
                />
                {track.title}
              </label>
            ))}
          </div>
          <button
            className="primary-button"
            disabled={busy || name.trim().length < 2}
          >
            {fa ? "ساخت فهرست" : "Create playlist"}
          </button>
        </form>
        {playlists.length ? (
          <div className="item-list">
            {playlists.map((playlist) => (
              <div className="list-row" key={playlist.id}>
                <span className="row-main">
                  <strong>{playlist.name}</strong>
                  <small>
                    {playlist.trackIds.length} {fa ? "فایل" : "tracks"}
                  </small>
                </span>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    engine.playQueue(
                      playlist.trackIds
                        .map((id) => tracks.find((track) => track.id === id))
                        .filter((item): item is AudioTrack => !!item),
                      0,
                    )
                  }
                >
                  {fa ? "پخش" : "Play"}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-message">
            {fa ? "فهرستی ندارید." : "No playlists yet."}
          </p>
        )}
      </section>
    </div>
  );
}
