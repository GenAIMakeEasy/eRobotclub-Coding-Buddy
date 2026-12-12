/* Renders economy mode's plain pseudocode (app/llm/economy.py's code_text)
   readably. A raw `<pre whiteSpace: pre-wrap>` looked broken in practice:
   when a long line wrapped, the continuation fell back to column 0 instead
   of staying under the line's own indentation, so e.g. a long comment's
   second half visually detached from the code it was describing. Each
   source line gets its own block with `paddingLeft` in `ch` units (exact
   for a monospace font) instead of literal leading-space characters, so a
   wrapped continuation still starts under that line's indent, not the
   left edge. Comments, function-name headers, and leading keywords
   (if/elif/else/call/wait) get light styling — this is pattern-matching
   pseudocode by convention, not a real parser, so it only needs to
   recognize the small vocabulary app/skills/render.py's own prompts ask
   teachers to write in. */
function CodeBlock({ text }) {
  const KEYWORD = /^(if|elif|else|call|wait while|wait)\b/;
  const HEADER = /^[A-Za-z_][\w.]*:$/;
  const lines = (text || '').split('\n');
  return (
    <div style={{
      padding: '12px 14px', borderRadius: 12, background: C.appBg, border: `1px solid ${C.hair}`,
      fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace', fontSize: 13, lineHeight: 1.65,
    }}>
      {lines.map((line, i) => {
        const indent = /^ */.exec(line)[0].length;
        const content = line.slice(indent);
        if (!content) return <div key={i} style={{ height: 8 }} />;
        const isComment = content.startsWith('#');
        const isHeader = indent === 0 && HEADER.test(content);
        const kw = !isComment && !isHeader && KEYWORD.exec(content);
        return (
          <div key={i} style={{
            paddingLeft: indent + 'ch', marginTop: isHeader && i > 0 ? 10 : 0,
            whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            color: isComment ? C.inkFaint : C.ink,
            fontStyle: isComment ? 'italic' : 'normal',
          }}>
            {isHeader ? (
              <span style={{ color: C.accentDeep, fontWeight: 700 }}>{content}</span>
            ) : kw ? (
              <React.Fragment>
                <span style={{ color: C.accentDeep, fontWeight: 650 }}>{kw[0]}</span>
                {content.slice(kw[0].length)}
              </React.Fragment>
            ) : content}
          </div>
        );
      })}
    </div>
  );
}

/* Economy mode's answer (app/llm/economy.py): a matched skill-doc served
   directly, with no LLM call PER REQUEST -- `economy.render` is a save-time
   render (app/skills/demo.py, a coach's one-time action) of this skill's
   own reference program as real ProgramBlock JSON, the exact same shape
   ScreenAnswer's `renderTree` already uses, so BlockPanel renders it
   identically to a live Build answer. Falls back to the plain-pseudocode
   CodeBlock only for a skill saved before this existed (or whose render
   attempt failed) -- `economy.render` empty either way. The follow-up box
   is the escape hatch into a real AI call, WITH this skill still attached
   as context server-side (app/api/main.py's economy branch on /ask). */
function ScreenEconomyAnswer({ lang, setLang, economy, onAskAnother, onFollowUp }) {
  const t = T[lang];
  const [followUpText, setFollowUpText] = useState('');
  const sendFollowUp = () => { if (followUpText.trim()) { onFollowUp(followUpText.trim()); setFollowUpText(''); } };

  return (
    <div style={{ background: C.card, minHeight: '100vh', minHeight: '100dvh' }}>
      <div style={{ padding: '10px 16px 6px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{
          fontSize: 12, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase',
          color: C.accentDeep, background: C.accentWash, padding: '3px 9px', borderRadius: 6,
        }}>{t.build}</span>
        <span style={{
          fontSize: 12, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase',
          color: C.inkSoft, background: C.appBg, border: `1px solid ${C.hair}`, padding: '3px 9px', borderRadius: 6,
        }}>{t.economyBadge} · {economy.skill_name}</span>
        <span style={{ flex: 1 }} />
        <LangPicker lang={lang} setLang={setLang} />
      </div>

      <BotSays mood="happy" text={t.botAgree} style={{ padding: '6px 16px 0 16px' }} />

      <div style={{ padding: '10px 16px 7px 16px' }}>
        <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1.1, textTransform: 'uppercase', color: C.inkSoft, marginBottom: 2 }}>{t.summary}</div>
        <div style={{ fontSize: 14.5, lineHeight: 1.42, color: C.ink }}>{economy.message}</div>
      </div>

      <div style={{ padding: '0 16px 8px 16px' }}>
        <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1.1, textTransform: 'uppercase', color: C.inkSoft, marginBottom: 6 }}>{t.sampleCode}</div>
        {economy.render && economy.render.length > 0 ? (
          <BlockPanel tree={economy.render} bg={C.card} t={t} stepped />
        ) : (
          <CodeBlock text={economy.code_text} />
        )}
      </div>

      <div style={{ padding: '8px 16px 18px 16px' }}>
        <div style={{ marginTop: 9, borderTop: `1px solid ${C.hairSoft}`, paddingTop: 8 }}>
          <EngNote text={t.engNote} />
        </div>

        <div style={{ marginTop: 14, padding: '12px 13px', borderRadius: 13, background: C.appBg, border: `1.5px solid ${C.hair}` }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.inkSoft, marginBottom: 8 }}>{t.followUpLabel}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              value={followUpText}
              onChange={(e) => setFollowUpText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') sendFollowUp(); }}
              placeholder={t.replyPlaceholder}
              style={{
                flex: 1, padding: '11px 12px', borderRadius: 11, border: `1.5px solid ${C.hair}`,
                fontSize: 14, fontFamily: 'inherit', background: C.card, color: C.ink, outline: 'none',
              }}
            />
            <button onClick={sendFollowUp} disabled={!followUpText.trim()} style={{
              padding: '0 16px', borderRadius: 11, border: 'none',
              background: followUpText.trim() ? C.accent : C.hair, color: followUpText.trim() ? '#fff' : C.inkFaint,
              fontSize: 14, fontWeight: 650, fontFamily: 'inherit', cursor: followUpText.trim() ? 'pointer' : 'default',
            }}>{t.send}</button>
          </div>
        </div>

        <button onClick={onAskAnother} style={{
          width: '100%', marginTop: 10, padding: '14px', borderRadius: 13, border: `1.5px solid ${C.hair}`,
          background: C.appBg, color: C.ink, fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
        }}>{t.askAnother}</button>
      </div>
    </div>
  );
}

