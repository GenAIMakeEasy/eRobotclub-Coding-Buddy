/* ============================================================================
   Device identity + persisted preferences (Q4/Q8 from the design session:
   per-device session, language/mode remembered).
   ========================================================================== */
function getDeviceId() {
  const KEY = 'rblock_device_id';
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = 'dev-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem(KEY, id);
  }
  return id;
}
function usePersisted(key, initial) {
  const [value, setValue] = useState(() => localStorage.getItem(key) || initial);
  const set = useCallback((v) => { localStorage.setItem(key, v); setValue(v); }, [key]);
  return [value, set];
}
/* Voice for the assistant's own non-code turns (POST /tts, app/api/main.py
   -- ElevenLabs TTS, app/tts/elevenlabs_client.py). A single module-level
   `Audio` element, not one per call site: only ever one clarifying
   question is on screen at a time, so a new one starting should always cut
   off whatever's still playing from the previous turn, not overlap it.
   Every failure mode here (no key configured -> 503, network hiccup,
   the browser's autoplay policy blocking a non-gesture-triggered play())
   fails SILENTLY -- the question's text is already on screen regardless,
   so losing the audio is a degradation, never a broken turn. */
const VoiceContext = React.createContext(false); // the "Voice replies" switch
let _ttsAudio = null;
let _ttsLatest = 0;          // only the newest request may play, however late an older one arrives
const _ttsCache = new Map(); // fixed lines (the greeting) are synthesised, and billed, once per visit
function speak(text, { cache = false } = {}) {
  if (_ttsAudio) { _ttsAudio.pause(); _ttsAudio = null; }
  const mine = ++_ttsLatest;
  const fetched = _ttsCache.has(text) ? Promise.resolve(_ttsCache.get(text)) : fetch('/tts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  }).then(res => (res.ok ? res.blob() : null));
  fetched
    .then(blob => {
      if (!blob) return;
      if (cache) _ttsCache.set(text, blob);
      if (mine !== _ttsLatest) return;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      _ttsAudio = audio;
      audio.addEventListener('ended', () => URL.revokeObjectURL(url));
      audio.play().catch(() => {});
    })
    .catch(() => {});
}

/* Speech-to-text for a student's OWN typed fields -- the counterpart to
   speak() above, which is the assistant's voice. Uses the browser's native
   SpeechRecognition (no server round trip, no extra API key -- Safari and
   Chrome both ship it under a vendor prefix; Firefox doesn't support it at
   all, so the mic button simply doesn't render there rather than showing a
   broken control). Deliberately NEVER auto-submits: this only ever writes
   into the caller's own text state via `setValue`, exactly like a student
   typing -- the actual "Ask"/"Send" click is still a separate, manual step,
   so a student can review or edit what was heard before sending it. */
const STT_LANG = { en: 'en-US', ms: 'ms-MY', zh: 'zh-CN' };

function MicButton({ lang, value, setValue, size }) {
  const [listening, setListening] = useState(false);
  const recRef = useRef(null);
  // True once the student asked recording to stop (2nd press, or
  // unmount) -- distinguishes that from ONE utterance ending on its own
  // after a pause, which should silently chain into a fresh session
  // instead of ending the recording. See beginSession's onend below.
  const stoppingRef = useRef(false);
  // What was already typed before this recording started -- captured once
  // per press, not re-read per utterance, since base text shouldn't shift
  // mid-recording just because interim state elsewhere changed.
  const baseRef = useRef('');
  // Finalized speech accumulated across every utterance in THIS recording
  // (there can be several, chained across pauses) -- committed to the
  // actual field only once, on stop. Nothing is written to the field
  // while recording is in progress.
  const transcriptRef = useRef('');
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

  // Stop any live recognition if the component unmounts mid-recording
  // (e.g. the student navigates away) -- otherwise it keeps the mic open.
  useEffect(() => () => { stoppingRef.current = true; if (recRef.current) recRef.current.stop(); }, []);

  if (!SR) return null;

  const commit = () => {
    setValue((baseRef.current + transcriptRef.current).trim());
  };

  // Press 2: stop recording and write the transcript into the field --
  // done in onend below (fired once the in-flight utterance actually
  // stops), not here, so a word still being recognized at the moment of
  // the press isn't cut off and lost.
  const stop = () => { stoppingRef.current = true; if (recRef.current) recRef.current.stop(); };

  // One single-utterance session at a time, chained across pauses, rather
  // than one long `continuous: true` session -- caught live: continuous
  // mode's `onresult` events were seen (at least on one real engine)
  // re-sending an already-finalized phrase as a growing, CUMULATIVE new
  // "final" result rather than a genuinely incremental one ("if" -> "if
  // a" -> "if a line", each separately marked final) -- summing them read
  // back as "if if a if a line if a line tracing code". A single-
  // utterance session only ever produces ONE final result, so that
  // failure mode can't occur; chaining a fresh session each time the
  // current utterance ends on its own (silence/a pause) is also exactly
  // what makes recording keep going through a pause instead of the mic
  // silently closing on the student mid-thought -- it only actually stops
  // once `stop()` above has been called.
  const beginSession = () => {
    const rec = new SR();
    rec.lang = STT_LANG[lang] || 'en-US';
    rec.continuous = false;
    rec.interimResults = false; // nothing shown/written until stop -- see transcriptRef above
    rec.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      if (last && last.isFinal) transcriptRef.current += last[0].transcript + ' ';
    };
    rec.onerror = (e) => {
      // Only a genuinely fatal error should end the recording outright --
      // "no-speech" (a thinking pause) and "aborted" are routine and just
      // lead into onend below, which chains into the next utterance.
      if (e.error === 'not-allowed' || e.error === 'audio-capture' || e.error === 'service-not-allowed') {
        stoppingRef.current = true;
      }
    };
    rec.onend = () => {
      if (stoppingRef.current) { commit(); setListening(false); return; }
      beginSession();
    };
    recRef.current = rec;
    try {
      rec.start();
    } catch (err) {
      stoppingRef.current = true;
      commit();
      setListening(false);
    }
  };

  // Press 1: start recording.
  const start = () => {
    stoppingRef.current = false;
    baseRef.current = value && value.trim() ? value.trim() + ' ' : '';
    transcriptRef.current = '';
    setListening(true);
    beginSession();
  };

  const d = size || 34;
  return (
    <button
      type="button"
      onClick={() => (listening ? stop() : start())}
      title={listening ? 'Stop voice input' : 'Voice input'}
      className={listening ? 'rblock-mic-listening' : ''}
      style={{
        width: d, height: d, borderRadius: '50%', border: 'none', flexShrink: 0,
        background: listening ? C.danger : C.hair, color: listening ? '#fff' : C.inkMid,
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        padding: 0,
      }}
    >
      <svg width={Math.round(d * 0.46)} height={Math.round(d * 0.46)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </svg>
    </button>
  );
}

/* Polls GET /health so the entry screen can tell the very first student of
   the day "warming up" vs "ready" (app/api/main.py's `warm` field, set
   True once startup's real Ollama warmup call succeeds, or as a fallback
   once any real request completes). Stops polling once ready -- the model
   doesn't go cold again mid-session (keep_alive: -1). */
function useModelWarm() {
  const [warm, setWarm] = useState(null); // null = not checked yet
  useEffect(() => {
    let cancelled = false;
    let intervalId = null;
    const check = async () => {
      try {
        const res = await fetch('/health');
        const body = await res.json();
        if (cancelled) return;
        setWarm(body.warm);
        if (body.warm && intervalId) { clearInterval(intervalId); intervalId = null; }
      } catch (e) {
        if (!cancelled) setWarm(false);
      }
    };
    check();
    intervalId = setInterval(check, 2500);
    return () => { cancelled = true; if (intervalId) clearInterval(intervalId); };
  }, []);
  return warm;
}

