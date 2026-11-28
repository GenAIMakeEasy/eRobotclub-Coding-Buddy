/* ============================================================================
   Block primitives — identical to design/design-demos/approved-v2.html,
   plus a `node.bad` treatment (a real validation failure keeps its true
   shape — Stmt/CBlock/Hex — rather than being replaced, so a student can
   still see what the block WAS, just marked as structurally wrong).
   ========================================================================== */
function Pill({ v, c, dim }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 3,
      background: dim ? 'oklch(0.975 0.003 80)' : c.slot,
      border: `1px solid ${dim ? C.hairSoft : c.slotEdge}`,
      color: dim ? C.inkSoft : c.ink,
      padding: '1px 5px 1px 6px', borderRadius: 5,
      fontSize: 12.5, fontWeight: 600, lineHeight: 1.3, whiteSpace: 'nowrap',
    }}>
      {v}
      <svg width="7" height="4.5" viewBox="0 0 8 5" style={{ opacity: 0.75, flexShrink: 0 }}>
        <path d="M0.7 0.8 L4 4 L7.3 0.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </span>
  );
}
function Oval({ v, c, dim }) {
  return (
    <span style={{
      display: 'inline-block',
      background: dim ? 'transparent' : '#fff',
      border: `1.5px solid ${dim ? C.hairSoft : c.slotEdge}`,
      color: dim ? C.inkSoft : c.ink,
      padding: '0px 7px 0px 7px', borderRadius: 999,
      fontSize: 12.5, fontWeight: 700, lineHeight: 1.35, whiteSpace: 'nowrap',
      fontVariantNumeric: 'tabular-nums',
    }}>{v}</span>
  );
}
function Gear({ c }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" style={{ flexShrink: 0 }}
         fill="none" stroke={c.ink} strokeWidth="2">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.6v3M12 18.4v3M2.6 12h3M18.4 12h3M5.4 5.4l2.1 2.1M16.5 16.5l2.1 2.1M18.6 5.4l-2.1 2.1M7.5 16.5l-2.1 2.1" strokeLinecap="round" />
    </svg>
  );
}
function Parts({ p, c, dim, conds }) {
  return p.map((seg, k) => {
    const [kind, val] = seg;
    if (kind === 'g') return <Gear key={k} c={c} />;
    if (kind === 'cond') return <React.Fragment key={k}>{(conds || [])[val]}</React.Fragment>;
    if (kind === 'd') return <Pill key={k} v={val} c={c} dim={dim} />;
    if (kind === 'v') return <Oval key={k} v={val} c={c} dim={dim} />;
    return <span key={k} style={{
      color: dim ? C.inkSoft : c.ink, fontSize: 12.5, fontWeight: 600, lineHeight: 1.3, letterSpacing: -0.1,
    }}>{val}</span>;
  });
}
function CatTag({ name, c, dim }) {
  return (
    <span style={{
      fontSize: 10.5, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase',
      color: dim ? C.inkFaint : c.ink, opacity: dim ? 1 : 0.55,
      marginLeft: 'auto', paddingLeft: 6, flexShrink: 0, lineHeight: 1.4,
    }}>{name}</span>
  );
}
function BadNote({ messages }) {
  if (!messages || !messages.length) return null;
  return (
    <div style={{
      marginTop: 3, fontSize: 12, color: C.danger, lineHeight: 1.4,
      background: C.dangerWash, border: `1px solid ${C.dangerEdge}`, borderRadius: 7,
      padding: '4px 8px',
    }}>{messages.join(' · ')}</div>
  );
}
// Total time from asking to the answer landing (queue wait + generation +
// network) -- language-agnostic ("12.3s", not a translated sentence) so it
// doesn't need an entry in every T[lang] block for something this small.
// Under a minute shows one decimal (short waits are the common case and a
// whole second is coarse); a minute or more drops the decimal (nobody
// needs "1m 04.3s" precision once it's already that long).
function formatLatency(seconds) {
  if (seconds == null) return null;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}m ${s}s`;
}

/* The model writes plain-text answers with light markdown (**bold**, "* "
   bullet lines) since that's the easiest structure for it to produce
   reliably -- but rendered as a raw string, students saw literal asterisks
   and a wall of run-on text instead of an actual list. This is a tiny,
   deliberately non-general parser: bold spans and bullet lines are the only
   two things the prompts ever ask the model to use. */
function RichText({ text, style }) {
  if (!text) return null;
  const renderInline = (line, key) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
    return (
      <React.Fragment key={key}>
        {parts.map((part, i) => part.startsWith('**') && part.endsWith('**')
          ? <strong key={i}>{part.slice(2, -2)}</strong>
          : part
        )}
      </React.Fragment>
    );
  };

  // The model writes bullets inline, not on their own line -- "Here is the
  // plan: * **A**: ... * **B**: ..." with no real newline before each "*".
  // Promote every inline "single star + space" (not "**", which is bold) to
  // its own line first, so the line-based bullet grouping below still works.
  const normalized = text.replace(/\s\*(?!\*)\s+/g, '\n* ');
  const lines = normalized.split('\n');
  const blocks = [];
  let list = null; // { type: 'ul' | 'ol', items: [...] }
  lines.forEach((line, i) => {
    const bulletMatch = /^\s*[*-]\s+(.*)$/.exec(line);
    // "1. " / "1) " -- feedback asked for MORE visible structure (numbered
    // steps, not one dense paragraph); the model already writes these
    // sometimes, but they used to render as plain lines with no list
    // styling at all, no different from an un-numbered sentence.
    const numberedMatch = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const match = bulletMatch || numberedMatch;
    const type = bulletMatch ? 'ul' : 'ol';
    if (match) {
      if (!list || list.type !== type) { list = { type, items: [] }; blocks.push(list); }
      list.items.push(match[1]);
    } else {
      list = null;
      if (line.trim() || blocks.length) blocks.push(line);
    }
  });

  return (
    <div style={style}>
      {blocks.map((b, i) => (b && b.items) ? (
        React.createElement(b.type, { key: i, style: { margin: '8px 0', paddingLeft: 20 } },
          b.items.map((item, j) => <li key={j} style={{ marginBottom: 3 }}>{renderInline(item, j)}</li>))
      ) : b.trim() ? (
        <div key={i} style={{ marginBottom: 6 }}>{renderInline(b, i)}</div>
      ) : null)}
    </div>
  );
}
/* Errors whose path is [] are faults in the TURN itself (e.g. kind="phase"
   missing its phase numbers) rather than any one block, so render_tree() has
   nowhere to attach them to a node -- BadNote (used on individual blocks)
   never sees them. This is the only place they're surfaced. */
function TurnErrorNote({ errors }) {
  const turnLevel = (errors || []).filter(e => !e.path || e.path.length === 0);
  if (!turnLevel.length) return null;
  return (
    <div style={{
      margin: '0 16px 10px 16px', fontSize: 13, color: C.danger, lineHeight: 1.4,
      background: C.dangerWash, border: `1px solid ${C.dangerEdge}`, borderRadius: 10,
      padding: '8px 12px',
    }}>{turnLevel.map(e => e.message).join(' · ')}</div>
  );
}
/* Shown once per turn that was actually served by OPENROUTER_FALLBACK_MODEL
   (app/api/main.py's AnswerResponse.fallback_notice) -- an informational
   tone, not the danger styling above, since nothing went wrong for the
   student: the answer still arrived, just from a backup model. */
function FallbackNotice({ text }) {
  if (!text) return null;
  return (
    <div style={{
      margin: '0 16px 10px 16px', fontSize: 12.5, color: C.accentDeep, lineHeight: 1.4,
      background: C.accentWash, border: `1px solid ${C.accentEdge}`, borderRadius: 10,
      padding: '7px 12px',
    }}>{text}</div>
  );
}
