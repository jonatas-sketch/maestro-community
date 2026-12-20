/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { useEffect, useRef, useState } from "react";
import { Play, Plus, X } from "lucide-react";
import type { Card } from "../../../shared/maestro";
import { m } from "./work";

const clock = (at: number) => Math.floor(at / 60) + ":" + String(Math.floor(at % 60)).padStart(2, "0");

export function Review({ clip, change }: { clip: Card["clip"]; change: (next: Card["clip"]) => void }) {
  const [file, setFile] = useState<File>();
  const [url, setUrl] = useState("");
  const [note, write] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!file) return;
    const source = URL.createObjectURL(file);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [file]);
  function pick(input: HTMLInputElement) {
    const next = input.files?.[0];
    input.value = "";
    if (!next) return;
    if (
      clip?.cues.length &&
      (next.name !== clip.name || next.size !== clip.bytes || next.lastModified !== clip.modified)
    ) {
      setError(m("wrongVideo"));
      return;
    }
    setReady(false);
    setError("");
    setFile(next);
    change({ name: next.name, bytes: next.size, modified: next.lastModified, cues: clip?.cues || [] });
  }
  function mark() {
    if (!clip || !note.trim() || !player.current) return;
    change({
      ...clip,
      cues: [...clip.cues, { at: player.current.currentTime, text: note.trim() }].sort((a, b) => a.at - b.at),
    });
    write("");
  }
  return (
    <section className="mds-review">
      <h3>{m("video")}</h3>
      <p>{m("reviewHelp")}</p>
      <label className="mds-file">
        {m("reviewFile")}
        <input type="file" accept="video/*" onChange={(e) => pick(e.currentTarget)} />
      </label>
      {error && <p role="alert">{error}</p>}
      {url && (
        <video
          ref={player}
          src={url}
          controls
          playsInline
          onLoadedMetadata={() => setReady(true)}
          onError={() => {
            setReady(false);
            setError(m("invalidVideo"));
          }}
        />
      )}
      {clip && (
        <>
          <small>{clip.name}</small>
          {ready && (
            <div className="mds-toolbar">
              <input
                placeholder={m("annotation")}
                aria-label={m("annotation")}
                maxLength={600}
                value={note}
                onFocus={() => player.current?.pause()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    mark();
                  }
                }}
                onChange={(e) => write(e.target.value)}
              />
              <button type="button" className="mds-btn" onClick={mark} disabled={!note.trim() || clip.cues.length >= 250}>
                <Plus />
                {m("mark")}
              </button>
            </div>
          )}
          {clip.cues.map((cue, i) => (
            <div className="mds-row" key={i}>
              <button
                type="button"
                className="mds-btn"
                disabled={!ready}
                onClick={() => {
                  if (player.current) player.current.currentTime = cue.at;
                }}
              >
                <Play />
                {clock(cue.at)}
              </button>
              <span>{cue.text}</span>
              <button
                type="button"
                className="mds-icon"
                aria-label={m("remove")}
                onClick={() => change({ ...clip, cues: clip.cues.filter((_, j) => j !== i) })}
              >
                <X />
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
