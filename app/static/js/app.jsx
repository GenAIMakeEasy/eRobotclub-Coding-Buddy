function App() {
  const [lang, setLang] = usePersisted('rblock_lang', 'en');
  const [mode, setMode] = usePersisted('rblock_mode', 'build');
  // Build only (app/llm/economy.py) -- ignored server-side for Debug even
  // if left on, but the toggle itself only shows when mode === 'build'.
  // Deliberately NOT usePersisted: that hook stores raw values in
  // localStorage via `getItem(key) || initial`, which is safe for the
  // non-empty-string choices (lang, mode) it was built for but silently
  // breaks for a boolean -- the STRING "false" is truthy, so a
  // persisted "off" would read back as on. Plain component state (resets
  // to off each visit) sidesteps that rather than fixing the hook for a
  // case that doesn't otherwise arise.
  const [economy, setEconomy] = useState(false);
  // Student level (admin-managed list, /levels). The chosen id is remembered
  // per device like lang/mode; '' = none. An id the admin has since removed
  // is ignored on send (see sendToServer) rather than cleaned up here.
  const [level, setLevel] = usePersisted('rblock_level', '');
  const [levels, setLevels] = useState([]);
  useEffect(() => {
    fetch('/levels').then(r => (r.ok ? r.json() : [])).then(setLevels).catch(() => {});
  }, []);
  // Same non-persisted reasoning as `economy` above, plus a second one:
  // this is a SHARED classroom device (Mac mini, one browser per student
  // seat) -- audio autoplaying by default for whoever sits down next,
  // because a previous student left it on, would be a worse surprise than
  // Economy mode carrying over. Resetting to off every visit is the safer
  // default either way.
  const [tts, setTts] = useState(false);
  // Seeded from sessionStorage via a lazy initializer -- same proven
  // pattern as usePersisted's own useState(() => localStorage.getItem...)
  // above, not a separate useMemo (restoring across an accidental reload,
  // scoped to this one tab; see loadSessionState's own comment).
  const [screen, setScreen] = useState(() => loadSessionState()?.screen || 'entry'); // entry | ask | queue | thread | answer | error
  const [errorDetail, setErrorDetail] = useState(null); // raw job.error / network reason for ScreenError
  const [queueState, setQueueState] = useState({ status: 'queued', position: null, wait: null, startedAt: null });
  const [result, setResult] = useState(() => loadSessionState()?.result || null); // { answer, render } or { economy } -- the final answer
  const [thread, setThread] = useState(() => loadSessionState()?.thread || []); // transcript for an open Build ask/phase conversation
  // Identifies ONE conversation across its own lifetime, purely to know
  // which entry in the recent-threads list (localStorage, see
  // saveRecentThread above) to keep updating as it grows, vs. starting a
  // new one. Not sent to the server -- device_id/session history already
  // do that job; this is frontend-only bookkeeping for the revisit list.
  const [threadId, setThreadId] = useState(() => loadSessionState()?.threadId || null);
  const [recentThreads, setRecentThreads] = useState(() => loadRecentThreads());
  const deviceId = useMemo(getDeviceId, []);
  const pollRef = useRef(null);
  // Read inside the polling interval, which closes over its first render --
  // a plain `queueState.status` there would be permanently stale, so the
  // ceiling could never tell "queued behind a class" from "stuck running".
  const queueStateStatusRef = useRef('queued');

  const stopPolling = () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
  useEffect(() => stopPolling, []);

  // Persists (or clears, once the screen moves on) after every change --
  // see loadSessionState/saveSessionState for the exact rule on which
  // screens are worth restoring.
  useEffect(() => {
    saveSessionState({ screen, thread, result, threadId });
  }, [screen, thread, result, threadId]);

  // Mirrors the current conversation into the cross-session revisit list
  // (see saveRecentThread's own comment) -- keyed on threadId, so this
  // keeps updating the SAME entry as a Build conversation grows across
  // phases, rather than adding a new one per phase. Only once there's
  // real content worth revisiting (a question was actually asked), and
  // only for the two screens with real substance, matching sessionStorage
  // restore's own rule just above.
  useEffect(() => {
    if (!threadId) return;
    if (screen !== 'thread' && screen !== 'answer') return;
    if (thread.length === 0 && !result) return;
    const preview = thread[0]?.content || '';
    const updated = saveRecentThread({ id: threadId, updatedAt: Date.now(), mode, lang, screen, thread, result, preview });
    setRecentThreads(updated);
  }, [threadId, screen, thread, result]);

  // Shared by both a fresh question (ScreenAsk) and a reply continuing an
  // open thread (ScreenThread) — the server tells them apart from session
  // state (app/api/main.py's _conversation_history), not the request shape.
  const sendToServer = async ({ question, imageBase64, continueThread = false }) => {
    setScreen('queue');
    setErrorDetail(null);
    queueStateStatusRef.current = 'queued';  // reset -- the ref outlives one request
    setQueueState({ status: 'queued', position: null, wait: null, startedAt: Date.now() });
    try {
      const res = await fetch('/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_id: deviceId, mode, language: T[lang].name,
          question, image_base64: imageBase64,
          economy: mode === 'build' && economy,
          continue_thread: continueThread,
          level: levels.some(lv => lv.id === level) ? level : null,
        }),
      });
      if (!res.ok) throw new Error('ask failed: ' + res.status);
      const body = await res.json();
      setQueueState(prev => ({ ...prev, status: 'queued', position: body.position, wait: body.estimated_wait_seconds }));

      const pollStartedAt = Date.now();
      pollRef.current = setInterval(async () => {
        try {
          // A ceiling on the whole wait, so a request that will never
          // finish surfaces as a real error instead of an endless "Still
          // working" spinner. Caught live: a server restart mid-request
          // orphaned the job and the screen just sat there past 200s with
          // the estimate still cheerfully reading 0-30s.
          //
          // Deliberately generous (RUNNING_CEILING is well past the
          // backend's own worst case -- a 60s model timeout, retried once
          // = ~120s), and the QUEUED case gets a much longer ceiling
          // because waiting behind a full class is legitimate, not stuck.
          const waitedMs = Date.now() - pollStartedAt;
          const status = queueStateStatusRef.current;
          const ceiling = status === 'queued' ? QUEUED_CEILING_MS : RUNNING_CEILING_MS;
          if (waitedMs > ceiling) {
            stopPolling();
            setErrorDetail(`timed out after ${Math.round(waitedMs / 1000)}s waiting for the answer`);
            setScreen('error');
            return;
          }

          const r = await fetch(`/answer/${body.job_id}`);
          const b = await r.json();
          if (b.status === 'queued' || b.status === 'running') {
            queueStateStatusRef.current = b.status;
            setQueueState(prev => ({ ...prev, status: b.status, position: b.position, wait: b.estimated_wait_seconds }));
            return;
          }
          stopPolling();
          if (b.status !== 'done' || (!b.answer && !b.economy)) {
            // b.error_message is the raw reason the backend actually
            // failed for (app/queue/manager.py's job.error, e.g. a
            // rate-limited backend's own "429 Too Many Requests") --
            // this used to be fetched and silently discarded here.
            setErrorDetail(b.error_message || null);
            setScreen('error');
            return;
          }
          if (b.economy) {
            setResult({ economy: b.economy });
            setScreen('answer');
            return;
          }
          // Build: kind is ask/phase/complete, text lives in `message`.
          // Debug: kind is now ask/answer (DebugAnswer.kind — it can ask
          // ONE clarifying question before diagnosing), and has no
          // `message` field at all — the question text lives in
          // `summary` instead (Debug's `fault` only gets filled in once
          // the diagnosis itself is known, on the final `answer` turn).
          // Total time from submitting THIS question/reply to the answer
          // actually landing -- queue wait + generation + network, i.e.
          // what a student actually experienced, not just the backend's
          // own internal generation time (already logged server-side but
          // never shown here). pollStartedAt is set right after the /ask
          // POST that started this specific wait, so this resets cleanly
          // per turn rather than accumulating across a whole thread.
          const latencySeconds = (Date.now() - pollStartedAt) / 1000;
          const kind = b.answer.kind;
          const content = mode === 'debug' ? (b.answer.summary || '') : b.answer.message;
          // Spoken exactly once, right here, at the moment this turn
          // actually arrives from the server -- NOT via a useEffect keyed
          // on the displayed answer/entries in ScreenAnswer/ScreenThread.
          // Caught live: that pattern re-fired (and re-billed ElevenLabs)
          // on every mount of those screens, including resuming a saved
          // conversation from sessionStorage or the Recent list -- a
          // student revisiting something from an hour ago got it read
          // aloud again, at real per-character cost, for content that was
          // never actually new.
          if (tts && b.answer.voice) {
            speak(hasParts(b.render) ? `${b.answer.voice} ${T[lang].sayFirst}` : b.answer.voice);
          }
          if (kind === 'ask' || kind === 'phase') {
            setThread(prev => [...prev, {
              role: 'assistant', content, kind, voice: b.answer.voice,
              render: b.render, phase_number: b.answer.phase_number, phase_total: b.answer.phase_total,
              errors: b.errors, latencySeconds, fallbackNotice: b.fallback_notice,
            }]);
            setScreen('thread');
          } else {
            setResult({ answer: b.answer, render: b.render || [], errors: b.errors, latencySeconds, fallbackNotice: b.fallback_notice });
            setScreen('answer');
          }
        } catch (e) {
          // Never reached the server at all (dropped wifi, server down) --
          // there's no job.error to show, but "network" still routes
          // humanizeError to the offline-specific message instead of the
          // fully generic one.
          stopPolling();
          setErrorDetail('network: ' + e.message);
          setScreen('error');
        }
      }, 900);
    } catch (e) {
      setErrorDetail('network: ' + e.message);
      setScreen('error');
    }
  };

  const submit = ({ question, imageBase64 }) => {
    setThreadId(Date.now() + '-' + Math.random().toString(36).slice(2, 8));
    setThread([{ role: 'student', content: question }]);
    sendToServer({ question, imageBase64 });
  };

  const reply = (text) => {
    setThread(prev => [...prev, { role: 'student', content: text }]);
    sendToServer({ question: text, imageBase64: null, continueThread: true });
  };

  const askAnother = () => { setResult(null); setThread([]); setThreadId(null); setScreen('ask'); };

  // Reopens a saved entry from the recent-threads list (ScreenEntry below)
  // exactly like resuming after an accidental reload -- same screen, same
  // thread/result, same mode/language it was originally asked in, and
  // still fully interactive (a Build phase can be continued, not just
  // viewed) since it's the exact same shape sessionStorage restore uses.
  const resumeThread = (entry) => {
    setMode(entry.mode);
    setLang(entry.lang);
    setThreadId(entry.id);
    setThread(entry.thread || []);
    setResult(entry.result || null);
    setScreen(entry.screen);
  };

  // A follow-up from the answer screen -- distinct from `reply` (which
  // continues an already-open ask/phase thread). `continueThread: true`
  // tells the server this reacts to what's already on screen, not an
  // unrelated new topic: for a `complete` answer (the thread closed on
  // purpose server-side) it carries the finished program's real blocks
  // forward so "now also add X" can actually extend it, not just restate
  // the request into a blank slate. That matters just as much when the
  // answer was broken (empty blocks, a confused message) -- the student
  // can say what they actually meant instead of being stuck with only
  // "start over from the entry screen" as an option, same as before.
  const followUp = (text) => {
    setResult(null);
    setThread([{ role: 'student', content: text }]);
    sendToServer({ question: text, imageBase64: null, continueThread: true });
  };

  let screenEl;
  if (screen === 'entry') {
    screenEl = <ScreenEntry lang={lang} setLang={setLang} mode={mode} setMode={setMode} economy={economy} setEconomy={setEconomy} tts={tts} setTts={setTts} onGo={() => setScreen('ask')} recentThreads={recentThreads} onResume={resumeThread} />;
  } else if (screen === 'ask') {
    screenEl = <ScreenAsk lang={lang} setLang={setLang} mode={mode} tts={tts} levels={levels} level={level} setLevel={setLevel} onBack={() => setScreen('entry')} onSubmit={submit} />;
  } else if (screen === 'queue') {
    screenEl = <ScreenQueue lang={lang} setLang={setLang} status={queueState.status} position={queueState.position} wait={queueState.wait} startedAt={queueState.startedAt} />;
  } else if (screen === 'thread' && thread.length) {
    screenEl = <ScreenThread lang={lang} setLang={setLang} mode={mode} entries={thread} onReply={reply} onAskAnother={askAnother} />;
  } else if (screen === 'answer' && result && result.economy) {
    screenEl = <ScreenEconomyAnswer lang={lang} setLang={setLang} economy={result.economy} onAskAnother={askAnother} onFollowUp={followUp} />;
  } else if (screen === 'answer' && result) {
    screenEl = <ScreenAnswer lang={lang} setLang={setLang} mode={mode} answer={result.answer} renderTree={result.render} errors={result.errors} latencySeconds={result.latencySeconds} fallbackNotice={result.fallbackNotice} priorPhases={thread} onAskAnother={askAnother} onFollowUp={followUp} />;
  } else {
    screenEl = <ScreenError lang={lang} setLang={setLang} detail={errorDetail} onRetry={() => { setErrorDetail(null); setScreen('ask'); }} />;
  }

  // This app is built for a phone/tablet in a student's hand (design
  // brief: "per student device"), and every screen's own inner styling
  // assumes a narrow-ish width -- block rows in particular size their
  // category tag with `marginLeft: 'auto'`, which only reads well when the
  // row is close to the content's own width. Un-constrained on a wide
  // desktop browser (how this got tested during development), rows
  // stretch edge-to-edge with a huge empty gap before the tag instead of
  // wrapping, which is what originally prompted this cap.
  //
  // Widened from an initial 480 (phone-only) to 640 -- deeply nested
  // conditions (a `Logical And / Or` combining two `If the IR sensor
  // value` hexes) need real horizontal room to sit compactly instead of
  // stacking every operand on its own line, which was reported as hard to
  // read the opposite way at 480. 640 is still comfortably invisible on an
  // actual phone (this cap never engages below its own value), and reads
  // as a wide tablet/small-laptop column on desktop rather than the
  // original phone-width frame -- a real tradeoff, not free: 480 was
  // deliberately phone-exact, 640 is a compromise that also serves the
  // desktop-preview case this session's testing actually happens in.
  return (
    <div style={{ maxWidth: 640, margin: '0 auto', minHeight: '100vh', minHeight: '100dvh' }}>
      <VoiceContext.Provider value={tts}>{screenEl}</VoiceContext.Provider>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
