/* ============================================================================
   ScreenThread — an in-progress Build conversation: the vendored skill's
   ask -> confirm -> phase-by-phase protocol (ollo-r-block-assistant.md).
   `entries` is the transcript so far (oldest first); the last entry is
   always the pending assistant turn (kind "ask" or "phase") the student is
   replying to. `kind: "ask"` shows a free-text reply box. `kind: "phase"`
   shows this phase's blocks (same tap-to-mark-done panel as the final
   answer) plus a one-tap confirm button, with a small text field as an
   escape hatch for "actually, wait — ...".
   ========================================================================== */
/* Every earlier phase of an in-progress (or just-finished) Build
   conversation, in order -- shared by ScreenThread (the phase still being
   worked through) and ScreenAnswer (a `kind: "complete"` turn closed the
   thread). Caught live: once a conversation's LAST turn is `complete`,
   the app switches straight to ScreenAnswer, which only ever rendered
   THAT turn's own `blocks` -- since a `complete` turn's blocks are often
   just its own small remainder (or genuinely empty, see pipeline.py's own
   note: "blocks may be empty if every block is already placed"), every
   EARLIER phase's blocks (the variables, the functions -- the actual bulk
   of the program) simply vanished from view the moment the build
   finished, even though they were still fully visible one turn earlier
   in ScreenThread. Rendering this same history in both places closes
   that gap. `activeLast`: true only for ScreenThread's still-open thread,
   where the final entry is the CURRENT phase and gets the placement
   hint/progress bar; false for ScreenAnswer, where every entry here is
   already-finished history and the actual current content is the
   `complete` answer rendered separately, right after this. */
function PhaseHistory({ entries, t, activeLast, onAllShown }) {
  return entries.map((e, i) => {
    const isThisPhase = e.role === 'assistant' && e.kind === 'phase' && e.render && e.render.length > 0;
    const isCurrentPhase = activeLast && i === entries.length - 1;
    const thisHasPhaseNumbers = isThisPhase && e.phase_number != null && e.phase_total != null;
    return (
      <div key={i} style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: e.role === 'student' ? C.inkFaint : C.accentDeep, marginBottom: 3 }}>
          {e.role === 'student' ? '—' : t.greet}
        </div>
        {e.role === 'student' ? (
          <div style={{ fontSize: 14, color: C.inkMid, lineHeight: 1.45, fontWeight: 400 }}>{e.content}</div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            {/* Only the turn being worked on moves; earlier faces stay still. */}
            <BotFace size={44} still={!isCurrentPhase}
              mood={(e.errors || []).length ? 'disagree' : e.kind === 'ask' ? 'happy' : 'agree'} />
            <div style={{ flex: 1, minWidth: 0 }}>
              {(e.errors || []).length > 0 && <div style={{ fontSize: 14, color: C.danger, marginBottom: 4 }}>{t.botDisagree}</div>}
              <RichText text={e.content} style={{ fontSize: 16, color: C.ink, lineHeight: 1.45, fontWeight: 450 }} />
            </div>
          </div>
        )}
        {isThisPhase && (
          <React.Fragment>
            {isCurrentPhase && thisHasPhaseNumbers ? (
              <ProgressHeader label={t.program} doneCount={e.phase_number} total={e.phase_total} hint={t.phaseHint} />
            ) : thisHasPhaseNumbers ? (
              <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', color: C.inkFaint, margin: '6px 0 2px 0' }}>
                {t.phaseLabel.replace('{n}', e.phase_number).replace('{total}', e.phase_total)}
              </div>
            ) : null}
            <div style={{ height: 6 }} />
            <BlockPanel tree={e.render} bg={C.card} t={t} stepped={isCurrentPhase}
              onAllShown={isCurrentPhase ? onAllShown : undefined} />
          </React.Fragment>
        )}
      </div>
    );
  });
}

function ScreenThread({ lang, setLang, mode, entries, onReply, onAskAnother }) {
  const t = T[lang];
  const [reply, setReply] = useState('');
  const last = entries[entries.length - 1];
  const isPhase = last.kind === 'phase';
  // "Ready for the next phase" waits until every part of this one is on screen.
  const [shownFor, setShownFor] = useState(null);
  const allShown = !(last.render && last.render.length) || shownFor === last;

  // Speaking (both "ask" and "phase" turns -- never the blocks
  // themselves) happens once, inline, at the moment a turn actually
  // arrives (App()'s sendToServer) -- not via a mount-triggered effect
  // here. That pattern used to re-speak on every mount of this screen,
  // including resuming a saved/in-progress thread from sessionStorage or
  // the Recent list, re-billing ElevenLabs for a question the student
  // already heard once.

  // The model sometimes chooses kind="phase" but omits the phase numbers --
  // a real structural miss (app/schema/validate.py catches it: "kind=phase
  // requires phase_number and phase_total") that server-side validation
  // flags but can't attach to any single block, since it's a fault in the
  // turn itself. Degrade gracefully here rather than rendering "null of
  // null" -- the turn-level error banner below is what actually surfaces it.
  const hasPhaseNumbers = isPhase && last.phase_number != null && last.phase_total != null;
  const phaseLabel = hasPhaseNumbers
    ? t.phaseLabel.replace('{n}', last.phase_number).replace('{total}', last.phase_total)
    : null;

  const send = (text) => {
    if (!text.trim()) return;
    onReply(text.trim());
    setReply('');
  };

  // Mid-thread (an open ask/phase turn, before a final answer) had NO way
  // back to the entry screen -- ScreenAnswer's own "Ask another question"
  // button only exists once a thread is already finished. A student stuck
  // partway through, or wanting to abandon this and start over, had no
  // path except closing the tab. Confirms first: unlike ScreenAnswer's
  // button (nothing left to lose, the answer's already delivered), this
  // discards real in-progress conversation state.
  const startOver = () => {
    if (window.confirm(t.discardThreadConfirm)) onAskAnother();
  };

  return (
    <div style={{ background: C.appBg, minHeight: '100vh', minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <div style={{
        padding: '12px 16px', borderBottom: `1px solid ${C.hair}`, background: C.card,
        display: 'flex', alignItems: 'center', gap: 10,
      }}>
        <button onClick={startOver} title={t.askAnother} style={{ border: 'none', background: 'none', fontSize: 20, color: C.inkSoft, cursor: 'pointer', padding: 0, lineHeight: 1 }}>‹</button>
        <span style={{
          fontSize: 12, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase',
          color: C.accentDeep, background: C.accentWash, padding: '3px 9px', borderRadius: 6,
        }}>{mode === 'build' ? t.build : t.debug}{phaseLabel ? ` · ${phaseLabel}` : ''}</span>
        <span style={{ flex: 1 }} />
        {last.latencySeconds != null && (
          <span style={{ fontSize: 11.5, color: C.inkFaint, fontVariantNumeric: 'tabular-nums' }}>{formatLatency(last.latencySeconds)}</span>
        )}
        <LangPicker lang={lang} setLang={setLang} />
      </div>

      <div style={{ padding: '16px 16px 0 16px', flex: isPhase ? '0 0 auto' : 1 }}>
        <PhaseHistory entries={entries} t={t} activeLast={true} onAllShown={() => setShownFor(last)} />
      </div>

      <TurnErrorNote errors={last.errors} />
      <FallbackNotice text={last.fallbackNotice} />

      <div style={{ padding: '10px 16px 22px 16px', marginTop: isPhase ? 0 : 'auto' }}>
        {isPhase && allShown ? (
          <React.Fragment>
            <button onClick={() => send(t.readyNextMessage)} style={{
              width: '100%', padding: '16px', borderRadius: 15, border: 'none',
              background: C.accent, color: '#fff', fontSize: 16, fontWeight: 650,
              fontFamily: 'inherit', cursor: 'pointer', boxShadow: '0 6px 18px oklch(0.640 0.155 52 / 0.30)',
            }}>{t.readyNext} →</button>
            <div style={{ fontSize: 12, color: C.inkSoft, textAlign: 'center', margin: '10px 0 6px 0' }}>{t.orTypeInstead}</div>
          </React.Fragment>
        ) : null}
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') send(reply); }}
            placeholder={t.replyPlaceholder}
            style={{
              flex: 1, minWidth: 0, padding: '13px 14px', borderRadius: 13, border: `1.5px solid ${C.hair}`,
              fontSize: 15, fontFamily: 'inherit', background: C.card, color: C.ink, outline: 'none',
            }}
          />
          <MicButton lang={lang} value={reply} setValue={setReply} />
          <button onClick={() => send(reply)} disabled={!reply.trim()} style={{
            padding: '0 18px', borderRadius: 13, border: 'none',
            background: reply.trim() ? C.accent : C.hair, color: reply.trim() ? '#fff' : C.inkFaint,
            fontSize: 15, fontWeight: 650, fontFamily: 'inherit', cursor: reply.trim() ? 'pointer' : 'default',
          }}>{t.send}</button>
        </div>
      </div>
    </div>
  );
}

