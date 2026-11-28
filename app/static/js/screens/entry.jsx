/* ============================================================================
   Screens
   ========================================================================== */
function ScreenEntry({ lang, setLang, mode, setMode, economy, setEconomy, tts, setTts, onGo, recentThreads, onResume }) {
  const t = T[lang];
  const warm = useModelWarm();
  const Fork = ({ id, title, sub, active, glyph }) => (
    <button data-mode={id} onClick={() => setMode(id)} style={{
      width: '100%', flex: 1, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit',
      padding: '20px 18px', borderRadius: 22, marginBottom: 14,
      border: `2px solid ${active ? C.accent : C.hair}`,
      background: active ? C.accentWash : C.card,
      boxShadow: active ? '0 10px 30px oklch(0.640 0.155 52 / 0.20)' : '0 1px 2px oklch(0.2 0 0 / 0.04)',
      display: 'flex', alignItems: 'center', gap: 16, transition: 'all .16s',
    }}>
      <div style={{
        width: 58, height: 58, borderRadius: 17, flexShrink: 0,
        background: active ? C.accent : 'oklch(0.955 0.006 78)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>{glyph(active)}</div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 27, fontWeight: 600, letterSpacing: -0.5, color: active ? C.accentDeep : C.ink, lineHeight: 1.1 }}>{title}</div>
        <div style={{ fontSize: 14.5, color: active ? 'oklch(0.480 0.075 50)' : C.inkSoft, marginTop: 4 }}>{sub}</div>
      </div>
    </button>
  );
  const buildGlyph = (a) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={a ? '#fff' : C.inkMid} strokeWidth="2" strokeLinecap="round">
      <rect x="3.5" y="4" width="17" height="5" rx="1.6" /><rect x="6.5" y="10" width="14" height="5" rx="1.6" /><rect x="6.5" y="16" width="10" height="4.5" rx="1.6" />
    </svg>
  );
  const debugGlyph = (a) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={a ? '#fff' : C.inkMid} strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="8.4" /><path d="M12 7.4v5.2" /><path d="M12 16.3h.01" />
    </svg>
  );
  return (
    <div style={{ background: C.appBg, minHeight: '100vh', minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '18px 18px 0 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: 1.4, textTransform: 'uppercase', color: C.accentDeep }}>{t.greet}</div>
          {warm !== null && (
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 650,
              color: warm ? C.done : C.inkSoft, background: warm ? C.doneWash : C.appBg,
              border: `1px solid ${warm ? 'oklch(0.870 0.045 155)' : C.hair}`, borderRadius: 999,
              padding: '2px 8px 2px 6px',
            }}>
              <span style={{
                width: 6, height: 6, borderRadius: '50%', flexShrink: 0,
                background: warm ? C.done : C.inkFaint,
              }} />
              {warm ? t.modelReady : t.warmingUp}
            </span>
          )}
        </div>
        <div style={{ fontSize: 13, color: C.inkSoft, marginTop: 3 }}>{t.sub}</div>
      </div>
      <div style={{ padding: '18px 18px 0 18px' }}>
        <div style={{ fontSize: 28, fontWeight: 300, letterSpacing: -0.7, color: C.ink, lineHeight: 1.2 }}>{t.pick}</div>
      </div>
      <div style={{ padding: '16px 18px 0 18px', flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <Fork id="build" title={t.build} sub={t.buildSub} active={mode === 'build'} glyph={buildGlyph} />
        <Fork id="debug" title={t.debug} sub={t.debugSub} active={mode === 'debug'} glyph={debugGlyph} />
      </div>
      {mode === 'build' && (
        <div style={{ padding: '0 18px' }}>
          <button
            onClick={() => setEconomy(!economy)}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left',
              padding: '13px 14px', borderRadius: 15, cursor: 'pointer', fontFamily: 'inherit',
              border: `1.5px solid ${economy ? C.accent : C.hair}`,
              background: economy ? C.accentWash : C.card,
            }}>
            <span style={{
              width: 40, height: 24, borderRadius: 999, flexShrink: 0, position: 'relative',
              background: economy ? C.accent : C.hairSoft, transition: 'background .15s',
            }}>
              <span style={{
                position: 'absolute', top: 2, left: economy ? 18 : 2, width: 20, height: 20, borderRadius: '50%',
                background: '#fff', boxShadow: '0 1px 3px oklch(0.2 0 0 / 0.25)', transition: 'left .15s',
              }} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 650, color: economy ? C.accentDeep : C.ink }}>{t.economyLabel}</div>
              <div style={{ fontSize: 12.5, color: C.inkSoft, marginTop: 2, lineHeight: 1.4 }}>{t.economyHint}</div>
            </div>
          </button>
        </div>
      )}
      {mode === 'build' && (
        <div style={{ padding: '8px 18px 0 18px' }}>
          <button
            onClick={() => setTts(!tts)}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left',
              padding: '13px 14px', borderRadius: 15, cursor: 'pointer', fontFamily: 'inherit',
              border: `1.5px solid ${tts ? C.accent : C.hair}`,
              background: tts ? C.accentWash : C.card,
            }}>
            <span style={{
              width: 40, height: 24, borderRadius: 999, flexShrink: 0, position: 'relative',
              background: tts ? C.accent : C.hairSoft, transition: 'background .15s',
            }}>
              <span style={{
                position: 'absolute', top: 2, left: tts ? 18 : 2, width: 20, height: 20, borderRadius: '50%',
                background: '#fff', boxShadow: '0 1px 3px oklch(0.2 0 0 / 0.25)', transition: 'left .15s',
              }} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 650, color: tts ? C.accentDeep : C.ink }}>{t.ttsLabel}</div>
              <div style={{ fontSize: 12.5, color: C.inkSoft, marginTop: 2, lineHeight: 1.4 }}>{t.ttsHint}</div>
            </div>
          </button>
        </div>
      )}
      {recentThreads && recentThreads.length > 0 && (
        <div style={{ padding: '10px 18px 0 18px' }}>
          <div style={{ height: 1, background: C.hair, marginBottom: 14 }} />
          <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1.1, textTransform: 'uppercase', color: C.inkSoft, marginBottom: 8 }}>{t.recentLabel}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {recentThreads.map(entry => (
              <button
                key={entry.id}
                onClick={() => onResume(entry)}
                title={t.recentResume}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', width: '100%',
                  border: `1.5px solid ${C.hair}`, background: C.card, borderRadius: 13,
                  padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit',
                }}>
                <span style={{
                  fontSize: 10.5, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase',
                  color: C.accentDeep, background: C.accentWash, borderRadius: 6, padding: '2px 6px', flexShrink: 0,
                }}>{entry.mode === 'debug' ? T[entry.lang]?.debug || 'Debug' : T[entry.lang]?.build || 'Build'}</span>
                <span style={{
                  flex: 1, minWidth: 0, fontSize: 13.5, color: C.ink,
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                }}>{entry.preview || '…'}</span>
                <span style={{ fontSize: 11.5, color: C.inkFaint, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{timeAgo(entry.updatedAt)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={{ padding: '4px 18px 20px 18px' }}>
        <div style={{ height: 1, background: C.hair, marginBottom: 14 }} />
        <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1.1, textTransform: 'uppercase', color: C.inkSoft, marginBottom: 8 }}>{t.lang}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          {['en', 'ms', 'zh'].map(k => {
            const on = k === lang;
            return (
              <button key={k} data-lang={k} onClick={() => setLang(k)} style={{
                flex: 1, padding: '11px 4px', borderRadius: 12, cursor: 'pointer',
                border: `1.5px solid ${on ? C.accent : C.hair}`,
                background: on ? C.accentWash : C.card,
                color: on ? C.accentDeep : C.inkMid,
                fontWeight: on ? 700 : 500, fontSize: 14, fontFamily: 'inherit', transition: 'all .15s',
              }}>{T[k].name}</button>
            );
          })}
        </div>
        <div style={{ fontSize: 12, color: C.inkFaint, marginTop: 7, textAlign: 'center' }}>{t.langNote}</div>
        <button onClick={onGo} style={{
          width: '100%', marginTop: 14, padding: '16px', borderRadius: 15, border: 'none',
          background: C.accent, color: '#fff', fontSize: 17, fontWeight: 650,
          fontFamily: 'inherit', cursor: 'pointer', letterSpacing: -0.2,
          boxShadow: '0 6px 18px oklch(0.640 0.155 52 / 0.30)',
        }}>{mode === 'build' ? t.build : t.debug} →</button>
        <a href="/admin.html" style={{
          display: 'block', textAlign: 'center', marginTop: 14, fontSize: 12,
          color: C.inkFaint, textDecoration: 'none',
        }}>Admin</a>
      </div>
    </div>
  );
}

