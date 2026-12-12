function ScreenAnswer({ lang, setLang, mode, answer, renderTree, errors, latencySeconds, fallbackNotice, priorPhases, onAskAnother, onFollowUp }) {
  const t = T[lang];
  const [followUpText, setFollowUpText] = useState('');
  const hasErrors = (errors || []).length > 0;
  const sendFollowUp = () => { if (followUpText.trim()) { onFollowUp(followUpText.trim()); setFollowUpText(''); } };
  const isDebug = mode === 'debug';

  // Speaking happens once, inline, at the moment this turn actually
  // arrives (App()'s sendToServer) -- not here. A mount-triggered effect
  // here would re-speak on every mount of this screen, including
  // revisiting a saved/resumed conversation, re-billing ElevenLabs for
  // content the student already heard the first time.

  return (
    <div style={{ background: C.card, minHeight: '100vh', minHeight: '100dvh' }}>
      <div style={{ padding: '10px 16px 6px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{
          fontSize: 12, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase',
          color: isDebug ? C.danger : C.accentDeep,
          background: isDebug ? C.dangerWash : C.accentWash, padding: '3px 9px', borderRadius: 6,
        }}>{isDebug ? t.debug : t.build}</span>
        <span style={{ flex: 1 }} />
        {latencySeconds != null && (
          <span style={{ fontSize: 11.5, color: C.inkFaint, fontVariantNumeric: 'tabular-nums' }}>{formatLatency(latencySeconds)}</span>
        )}
        <LangPicker lang={lang} setLang={setLang} />
      </div>

      <TurnErrorNote errors={errors} />
      <FallbackNotice text={fallbackNotice} />

      {/* See PhaseHistory's own comment -- without this, every earlier
          Build phase (variables, functions, ...) disappeared the moment
          the LAST phase came back as `kind: "complete"`, since this
          screen used to only ever render that final turn's own blocks. */}
      {!isDebug && priorPhases && priorPhases.length > 0 && (
        <div style={{ padding: '0 16px' }}>
          <PhaseHistory entries={priorPhases} t={t} activeLast={false} />
        </div>
      )}

      <BotSays
        mood={hasErrors ? 'disagree' : isDebug ? 'agree' : 'happy'}
        text={hasErrors ? t.botDisagree : isDebug ? t.botAgree : t.botHappy}
        style={{ padding: '0 16px 10px 16px' }} />

      {isDebug && answer.fault && (
        <div style={{ padding: '0 16px 8px 16px' }}>
          <div style={{ background: C.dangerWash, border: `1px solid ${C.dangerEdge}`, borderRadius: 13, padding: '7px 12px 8px 12px' }}>
            <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase', color: C.danger, marginRight: 7 }}>{t.wrong}</span>
            {/* RichText, not plain text -- the model now writes point-by-point
                explanations (bullets) by default; plain text rendered a
                literal "* point one * point two" wall of text instead of an
                actual list. */}
            <RichText text={answer.fault} style={{ display: 'inline', fontSize: 14, lineHeight: 1.42, color: 'oklch(0.330 0.075 30)' }} />
          </div>
        </div>
      )}
      {!isDebug && (
        <div style={{ padding: '0 16px 7px 16px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1.1, textTransform: 'uppercase', color: C.inkSoft, marginBottom: 2 }}>{t.summary}</div>
          <RichText text={answer.message} style={{ fontSize: 14.5, lineHeight: 1.42, color: C.ink }} />
        </div>
      )}

      <div style={{ padding: '0 16px 4px 16px', fontSize: 12, fontWeight: 700, letterSpacing: 0.9, textTransform: 'uppercase', color: C.inkMid }}>{t.program}</div>

      <BlockPanel tree={renderTree} bg={C.card} t={t} stepped />

      <div style={{ padding: '8px 16px 18px 16px' }}>
        {answer.note && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 0.9, textTransform: 'uppercase', color: C.inkFaint, marginTop: 2, flexShrink: 0 }}>{t.note}</div>
            <div style={{ fontSize: 14, color: C.inkMid, lineHeight: 1.45 }}>{answer.note}</div>
          </div>
        )}
        <div style={{ marginTop: 9, borderTop: `1px solid ${C.hairSoft}`, paddingTop: 8 }}>
          <EngNote text={t.engNote} />
        </div>

        {/* A reply box is always available here, not just "start over" --
            this matters most exactly when the answer came back broken
            (hasErrors: empty blocks, a confused message), so a student is
            never stuck with no way forward except the entry screen. */}
        <div style={{ marginTop: 14, padding: '12px 13px', borderRadius: 13, background: hasErrors ? C.dangerWash : C.appBg, border: `1.5px solid ${hasErrors ? C.dangerEdge : C.hair}` }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: hasErrors ? C.danger : C.inkSoft, marginBottom: 8 }}>
            {hasErrors ? t.followUpAfterError : t.followUpLabel}
          </div>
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

