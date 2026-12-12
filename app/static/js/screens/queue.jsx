/* A real, ticking elapsed-time counter -- not a fabricated progress stage.
   Earlier fake per-step stages ("Checking every block name"...) were
   rejected because the pipeline has no real telemetry to back them; a
   clock counting actual seconds is honest regardless. `startedAt` is a
   Date.now() timestamp captured the moment THIS request was submitted, so
   the count survives status transitions (queued -> running) without
   resetting. */
function useElapsedSeconds(startedAt) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!startedAt) return;
    const tick = () => setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  return elapsed;
}

function ScreenQueue({ lang, setLang, status, position, wait, startedAt }) {
  const t = T[lang];
  const [low, high] = wait || [null, null];
  const elapsed = useElapsedSeconds(startedAt);
  const overrunning = high != null && elapsed > high;
  // Progress bar reads real elapsed-vs-estimate, not a fake step count.
  const pct = high != null ? Math.min(100, Math.round((elapsed / high) * 100)) : null;

  return (
    <div style={{ background: C.appBg, minHeight: '100vh', minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <div style={{
        padding: '12px 16px', borderBottom: `1px solid ${C.hair}`, background: C.card,
        display: 'flex', alignItems: 'center', gap: 10,
      }}>
        <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.9, textTransform: 'uppercase', color: C.inkMid }}>{t.queueTitle}</span>
        <span style={{ flex: 1 }} />
        <LangPicker lang={lang} setLang={setLang} />
      </div>

      <div style={{ padding: '26px 18px 0 18px', flex: 1 }}>
        <BotSays mood="thinking" text={t.botThinking} style={{ marginBottom: 16 }} />
        <div style={{
          background: C.card, border: `1px solid ${C.hair}`, borderRadius: 20,
          padding: '20px 18px', boxShadow: '0 2px 12px oklch(0.2 0 0 / 0.04)',
        }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 13, color: C.inkSoft, letterSpacing: 0.2 }}>{t.elapsed}</span>
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 30, fontWeight: 250, letterSpacing: -1, color: overrunning ? C.accentDeep : C.ink, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
              {elapsed}
            </span>
            <span style={{ fontSize: 14, color: C.inkSoft }}>s</span>
          </div>

          {pct != null && (
            <div style={{ height: 4, background: C.hairSoft, borderRadius: 999, marginTop: 12, overflow: 'hidden' }}>
              <div style={{ width: pct + '%', height: '100%', background: C.accent, borderRadius: 999, transition: 'width 1s linear' }} />
            </div>
          )}

          <div style={{ height: 1, background: C.hairSoft, margin: '16px -18px 16px -18px' }} />

          {status === 'running' ? (
            <div style={{ fontSize: 17, fontWeight: 600, color: C.ink }}>{t.running}</div>
          ) : (
            <React.Fragment>
              <div style={{ fontSize: 13, color: C.inkSoft, letterSpacing: 0.2 }}>{t.inQueue}</div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, marginTop: 8 }}>
                <div>
                  <div style={{ fontSize: 62, fontWeight: 200, letterSpacing: -3, color: C.accent, lineHeight: 0.9, fontVariantNumeric: 'tabular-nums' }}>{position != null ? position : '–'}</div>
                  <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 6 }}>{t.position}</div>
                </div>
                {position != null && position > 1 && (
                  <div style={{ flex: 1, paddingBottom: 6, fontSize: 13, color: C.inkSoft }}>{position - 1} {t.ahead}</div>
                )}
              </div>
            </React.Fragment>
          )}

          {low != null && (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 14 }}>
              <span style={{ fontSize: 13, color: C.inkSoft }}>{t.est}</span>
              <span style={{ flex: 1 }} />
              <span style={{ fontSize: 16, color: C.inkMid, fontVariantNumeric: 'tabular-nums' }}>
                {Math.round(low)}–{Math.round(high)}s
              </span>
            </div>
          )}
        </div>

        <div style={{
          marginTop: 18, background: overrunning ? C.accentWash : 'oklch(0.972 0.006 80)',
          border: `1px solid ${overrunning ? C.accentEdge : C.hairSoft}`, borderRadius: 12,
          padding: '12px 14px', fontSize: 14, color: overrunning ? C.accentDeep : C.inkMid, lineHeight: 1.5,
        }}>
          {overrunning ? t.stillWorking : t.keep}
        </div>
      </div>
    </div>
  );
}

