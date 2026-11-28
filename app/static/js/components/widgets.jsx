function ProgressHeader({ label, doneCount, total, hint }) {
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  return (
    <div style={{
      position: 'sticky', top: 0, zIndex: 20,
      background: 'oklch(0.995 0.002 90 / 0.95)', backdropFilter: 'blur(12px)',
      borderBottom: `1px solid ${C.hair}`, padding: '8px 16px 8px 16px',
    }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.9, textTransform: 'uppercase', color: C.inkMid }}>{label}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 26, fontWeight: 250, letterSpacing: -1, color: C.accentDeep, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{doneCount}</span>
        <span style={{ fontSize: 14, fontWeight: 400, color: C.inkSoft }}>/ {total}</span>
      </div>
      <div style={{ height: 4, background: C.hairSoft, borderRadius: 999, marginTop: 6, overflow: 'hidden' }}>
        <div style={{ width: pct + '%', height: '100%', background: C.accent, borderRadius: 999, transition: 'width .2s ease' }} />
      </div>
      {hint && <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 5, lineHeight: 1.3 }}>{hint}</div>}
    </div>
  );
}
function LangPicker({ lang, setLang }) {
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      {['en', 'ms', 'zh'].map(k => (
        <button key={k} data-lang={k} onClick={() => setLang(k)} style={{
          padding: '4px 9px', borderRadius: 7, cursor: 'pointer', fontFamily: 'inherit',
          border: `1px solid ${k === lang ? C.accent : C.hair}`,
          background: k === lang ? C.accentWash : 'transparent',
          color: k === lang ? C.accentDeep : C.inkSoft,
          fontSize: 12, fontWeight: k === lang ? 700 : 500,
        }}>{T[k].code}</button>
      ))}
    </div>
  );
}
function EngNote({ text }) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <div style={{
        fontFamily: MONO, fontSize: 12, fontWeight: 700, color: C.inkMid,
        border: `1px solid ${C.hair}`, borderRadius: 4, padding: '0px 5px', flexShrink: 0,
      }}>EN</div>
      <div style={{ fontSize: 12, color: C.inkSoft, lineHeight: 1.4 }}>{text}</div>
    </div>
  );
}
function PhotoThumb({ src, size = 58 }) {
  if (src) {
    return <img src={src} style={{ width: size, height: size, borderRadius: 10, objectFit: 'cover', border: `1px solid ${C.hair}`, flexShrink: 0 }} />;
  }
  return (
    <div style={{
      width: size, height: size, borderRadius: 10, flexShrink: 0,
      background: 'repeating-linear-gradient(45deg, oklch(0.905 0.010 78) 0 6px, oklch(0.945 0.008 78) 6px 12px)',
      border: `1px solid ${C.hair}`, display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="oklch(0.560 0.014 62)" strokeWidth="1.6">
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <circle cx="12" cy="12" r="3.2" />
        <path d="M8 5l1.4-2h5.2L16 5" />
      </svg>
    </div>
  );
}

