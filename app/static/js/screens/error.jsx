/* The backend already carries the real failure reason (job.error, from the
   raw exception -- app/queue/manager.py) all the way to `/answer`'s
   `error_message` field; this used to be dropped on the floor client-side,
   so every failure (a rate-limited backend, the whole server unreachable,
   a genuine model/validation crash) looked identical: a flat "something
   went wrong" with no way for a student -- or the teacher watching over
   their shoulder -- to tell which one it was, or whether retrying could
   possibly help. `detail` is that raw string (or null for a client-side
   network failure, which never reaches the server at all); humanizeError
   below maps the couple of failure shapes actually seen live (a 429 from
   a rate-limited cloud backend, a connection failure) to a plain-language,
   translated reason, and falls back to showing the raw text (truncated)
   rather than hiding it, for anything unrecognized -- an unfamiliar raw
   message is still more actionable than nothing.*/
function humanizeError(detail, t) {
  if (!detail) return null;
  const s = detail.toLowerCase();
  if (s.includes('429') || s.includes('rate limit') || s.includes('too many requests') || s.includes('quota')) {
    return t.errorBusy;
  }
  if (s.includes('timed out after')) {
    return t.errorTimeout;
  }
  if (s.includes('connection') || s.includes('econnrefused') || s.includes('timed out') || s.includes('timeout') || s.includes('failed to fetch') || s.includes('network')) {
    return t.errorOffline;
  }
  return detail.length > 180 ? detail.slice(0, 180) + '…' : detail;
}
function ScreenError({ lang, setLang, detail, onRetry }) {
  const t = T[lang];
  const reason = humanizeError(detail, t);
  return (
    <div style={{ background: C.appBg, minHeight: '100vh', minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'flex-end' }}>
        <LangPicker lang={lang} setLang={setLang} />
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 24px', textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}><BotFace mood="disagree" size={76} /></div>
        <div style={{ fontSize: 22, fontWeight: 600, color: C.ink, marginBottom: 8 }}>{t.error}</div>
        <div style={{ fontSize: 14, color: C.inkSoft, lineHeight: 1.5, marginBottom: reason ? 8 : 20 }}>{t.errorHint}</div>
        {reason && (
          <div style={{
            fontSize: 13, color: C.danger, lineHeight: 1.5, marginBottom: 20,
            background: C.dangerWash, border: `1px solid ${C.dangerEdge}`, borderRadius: 10,
            padding: '8px 12px', textAlign: 'left',
          }}>{reason}</div>
        )}
        <button onClick={onRetry} style={{
          padding: '14px', borderRadius: 13, border: 'none', background: C.accent, color: '#fff',
          fontSize: 15, fontWeight: 650, fontFamily: 'inherit', cursor: 'pointer',
        }}>{t.retry}</button>
      </div>
    </div>
  );
}

