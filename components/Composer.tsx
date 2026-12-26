"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import SentenceBuilder from "./SentenceBuilder";

type Speech = {
  lang: string; interimResults: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onend: () => void; onerror: (e: { error: string }) => void;
  start(): void; stop(): void;
};

type Props = { onSend: (text: string) => void; busy: boolean; hasCart: boolean; started: boolean; cuisines: string[] };

export default function Composer({ onSend, busy, hasCart, started, cuisines }: Props) {
  const [text, setText] = useState("");
  const [building, setBuilding] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [listening, setListening] = useState(false);
  const [hint, setHint] = useState("");
  const mic = useRef<Speech | null>(null);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const w = window as unknown as Record<string, (new () => Speech) | undefined>;
    setCanSpeak(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    return () => mic.current?.stop();
  }, []);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    onSend(text.trim());
    setText("");
    box.current?.focus();
  }

  function talk() {
    if (listening) return mic.current?.stop();
    const w = window as unknown as Record<string, new () => Speech>;
    const s = new (w.SpeechRecognition ?? w.webkitSpeechRecognition)();
    s.lang = "en-IN";
    s.interimResults = true;
    s.onresult = (e) => setText(Array.from(e.results, (r) => r[0].transcript).join(""));
    s.onerror = (e) => setHint(e.error === "not-allowed" ? "Allow the microphone in your browser to speak your order." : "I didn't catch that. Try again or type it.");
    s.onend = () => { setListening(false); box.current?.focus(); };
    mic.current = s;
    setHint("");
    setListening(true);
    s.start();
  }

  const quick = hasCart ? ["Make it two", "Something milder", "Something cheaper", "Something faster"] : [];
  return (
    <div className="composer">
      {started && building && <SentenceBuilder cuisines={cuisines} busy={busy} onAsk={(t) => { setBuilding(false); onSend(t); }} />}
      {started && (
        <div className="chips quick">
          {quick.map((q) => <button key={q} type="button" className="chip" disabled={busy} onClick={() => onSend(q)}>{q}</button>)}
          <button type="button" className="chip" aria-expanded={building} onClick={() => setBuilding(!building)}>{building ? "Close builder" : "Build a request"}</button>
        </div>
      )}
      <form onSubmit={submit} className="compose-row">
        <input ref={box} value={text} maxLength={500} onChange={(e) => setText(e.target.value)} aria-label="Message Genie" placeholder={listening ? "Listening" : "Try: kuch teekha chahiye 300 ke andar"} />
        {canSpeak && (
          <button type="button" className={`mic ${listening ? "on" : ""}`} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Speak your order"} onClick={talk} disabled={busy}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="2" width="6" height="10" rx="3" fill="currentColor" /><path d="M4 9a6 6 0 0 0 12 0M10 15v3" fill="none" stroke="currentColor" strokeWidth="1.600" strokeLinecap="round" /></svg>
          </button>
        )}
        <button className="btn primary" disabled={busy || !text.trim()}>Send</button>
      </form>
      {hint && <p className="hint" role="status">{hint}</p>}
    </div>
  );
}
