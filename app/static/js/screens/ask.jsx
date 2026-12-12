function ScreenAsk({ lang, setLang, mode, tts, levels, level, setLevel, onBack, onSubmit }) {
  const t = T[lang];
  const greeting = mode === 'debug' ? t.greetDebug : t.greetBuild;
  // The start of a conversation: greet once per arrival, again if the language changes.
  useEffect(() => { if (tts) speak(greeting, { cache: true }); }, [greeting, tts]);
  const [question, setQuestion] = useState('');
  const [photo, setPhoto] = useState(null); // { dataUrl, base64, name, size }
  const fileRef = useRef(null);

  const handleFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const base64 = dataUrl.split(',')[1];
      setPhoto({ dataUrl, base64, name: file.name, size: file.size });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div style={{ background: C.appBg, minHeight: '100vh', minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <div style={{
        padding: '12px 16px', borderBottom: `1px solid ${C.hair}`, background: C.card,
        display: 'flex', alignItems: 'center', gap: 10,
      }}>
        <button onClick={onBack} style={{ border: 'none', background: 'none', fontSize: 20, color: C.inkSoft, cursor: 'pointer', padding: 0, lineHeight: 1 }}>‹</button>
        <span style={{
          fontSize: 12, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase',
          color: C.accentDeep, background: C.accentWash, padding: '3px 9px', borderRadius: 6,
        }}>{mode === 'build' ? t.build : t.debug}</span>
        <span style={{ flex: 1 }} />
        <LangPicker lang={lang} setLang={setLang} />
      </div>

      <div style={{ padding: '22px 16px 0 16px', flex: 1 }}>
        <BotSays mood="happy" text={greeting} typed style={{ marginBottom: 16 }} />
        <div style={{ fontSize: 24, fontWeight: 300, letterSpacing: -0.6, color: C.ink, lineHeight: 1.25 }}>{t.askQ}</div>

        {levels.length > 0 && (
          <select
            data-level="select"
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            style={{
              marginTop: 14, width: '100%', padding: '11px 12px', borderRadius: 12,
              border: `1px solid ${C.hair}`, background: C.card, color: C.ink,
              fontSize: 15, fontFamily: 'inherit',
            }}>
            <option value="">Level…</option>
            {levels.map(lv => <option key={lv.id} value={lv.id}>{lv.name}</option>)}
          </select>
        )}

        <div style={{
          marginTop: 16, background: C.card, border: `1px solid ${C.hair}`,
          borderRadius: 16, padding: '14px 14px 12px 14px', boxShadow: '0 2px 10px oklch(0.2 0 0 / 0.035)',
        }}>
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t.askPlaceholder}
            rows={4}
            style={{
              width: '100%', border: 'none', outline: 'none', resize: 'none',
              fontSize: 15.5, lineHeight: 1.55, color: C.ink, fontFamily: 'inherit',
              background: 'transparent', minHeight: 92, padding: 0,
            }}
          />
          <div style={{ height: 1, background: C.hairSoft, margin: '10px -14px 10px -14px' }} />

          {photo ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
              <PhotoThumb src={photo.dataUrl} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: C.ink }}>{t.attached}</div>
                <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {photo.name} · {(photo.size / 1024).toFixed(0)} KB
                </div>
              </div>
              <button data-photo="off" onClick={() => setPhoto(null)} style={{
                border: `1px solid ${C.hair}`, background: 'transparent', color: C.inkMid,
                fontSize: 13, fontWeight: 600, padding: '6px 11px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
              }}>{t.remove}</button>
            </div>
          ) : (
            <button data-photo="on" onClick={() => fileRef.current && fileRef.current.click()} style={{
              display: 'flex', alignItems: 'center', gap: 11, width: '100%',
              border: `1.5px dashed ${C.hair}`, background: 'transparent',
              borderRadius: 12, padding: '11px 12px', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
            }}>
              <div style={{
                width: 34, height: 34, borderRadius: 9, background: 'oklch(0.955 0.006 78)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={C.inkMid} strokeWidth="2" strokeLinecap="round">
                  <path d="M12 6v12M6 12h12" />
                </svg>
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: C.ink }}>{t.addPhoto}</div>
                <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 1 }}>{t.photoHint}</div>
              </div>
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
                 onChange={(e) => handleFile(e.target.files[0])} />
        </div>

        <div style={{ marginTop: 14, background: 'oklch(0.972 0.006 80)', border: `1px solid ${C.hairSoft}`, borderRadius: 12, padding: '10px 12px' }}>
          <EngNote text={t.engNote} />
        </div>
      </div>

      <div style={{ padding: '0 16px 22px 16px', display: 'flex', gap: 10, alignItems: 'center' }}>
        <button
          disabled={!question.trim()}
          onClick={() => onSubmit({ question: question.trim(), imageBase64: photo ? photo.base64 : null })}
          style={{
            flex: 1, padding: '16px', borderRadius: 15, border: 'none',
            background: question.trim() ? C.accent : C.hair,
            color: question.trim() ? '#fff' : C.inkFaint, fontSize: 17, fontWeight: 650,
            fontFamily: 'inherit', cursor: question.trim() ? 'pointer' : 'default',
            boxShadow: question.trim() ? '0 6px 18px oklch(0.640 0.155 52 / 0.30)' : 'none',
          }}>{t.go} →</button>
        <MicButton lang={lang} value={question} setValue={setQuestion} size={52} />
      </div>
    </div>
  );
}

