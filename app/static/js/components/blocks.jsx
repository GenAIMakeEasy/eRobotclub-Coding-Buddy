/* Hex/Stmt/CBlock are pure renderers of R Block's visual grammar -- no
   done/next/tap state at all (BlockPanel below just displays the tree;
   progress is tracked at the phase level instead, via
   phase_number/phase_total, advanced by "Ready for the next phase"). */
function Hex({ node, bg }) {
  const c = catOf(node.cat);
  const hex = 'polygon(9px 0, calc(100% - 9px) 0, 100% 50%, calc(100% - 9px) 100%, 9px 100%, 0 50%)';
  const badRing = node.bad ? `0 0 0 2px ${C.danger}` : 'none';
  return (
    <span style={{ display: 'inline-block', maxWidth: '100%' }}>
      <span style={{
        display: 'inline-block', maxWidth: '100%', minWidth: 0, clipPath: hex,
        fontSize: 0, lineHeight: 0, verticalAlign: 'middle', boxShadow: badRing,
      }}>
        <span style={{
          display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 4,
          background: node.bad ? C.dangerWash : c.fill, clipPath: hex,
          padding: '4px 13px 5px 13px', maxWidth: '100%',
        }}>
          <Parts p={node.p} c={c} conds={(node.conds || []).map((cn, i) => <Hex key={i} node={cn} />)} />
          <CatTag name={node.cat} c={c} />
        </span>
      </span>
      <BadNote messages={node.badMessages} />
    </span>
  );
}
function Stmt({ node }) {
  const c = catOf(node.cat);
  return (
    <div style={{ position: 'relative' }}>
      <div style={{
        background: node.bad ? C.dangerWash : c.fill,
        border: node.bad ? `2px solid ${C.danger}` : 'none',
        borderRadius: 8, padding: node.bad ? '4px 8px 5px 8px' : '5px 9px 6px 9px',
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4,
        userSelect: 'none', position: 'relative', zIndex: 2,
      }}>
        <Parts p={node.p} c={c} />
        <CatTag name={node.cat} c={c} />
      </div>
      {!node.bad && (
        <div style={{
          position: 'absolute', left: 14, bottom: -3, width: 13, height: 5,
          background: c.fill, borderRadius: '0 0 4px 4px', zIndex: 1,
        }} />
      )}
      <BadNote messages={node.badMessages} />
    </div>
  );
}
/* An "if" whose ONLY else content is another "if" is a linear if/elif/
   .../else chain, not real nesting (see render.py's containment-note
   docstring) -- but drawing it as a literal nested card, indented further
   right per branch, reads as a staircase and was flagged as looking like
   "a nested loop inside the else case" when it's actually flat, mutually-
   exclusive branches. This walks that link chain up front so every
   branch's condition renders at the SAME indent inside one shared card,
   the way a flat if/elif/elif/else chain actually reads. R Block's real
   containment shape (what's validated and sent to the robot) is
   completely untouched -- only how the chain is drawn changes. */
// Every chain segment after the first is still, underneath, a real "if
// then" ProgramBlock with its own literal "if"/"then" text tokens (that's
// what's validated and sent to the robot) -- but the ACTUAL R+ app never
// draws it that way: it fuses each later branch into one "else if
// [condition]" line, no repeated "then", not even a separate "else" label
// row (confirmed against a real screenshot of the app's own block canvas,
// which reads "if ... then" / "else if ..." / "else if ..." / "else", all
// as one shared block, not restated headers). Strips the leading gear/
// "if" and the trailing "then" text tokens and prepends "else if" as one
// fused keyword instead, so the drawing matches what a student actually
// sees on their own device, not just our own internal data shape.
function _elifHeaderParts(seg) {
  const rest = seg.p.filter(part => {
    if (part[0] === 'g') return false;
    if (part[0] === 't' && ['if', 'then'].includes(part[1].trim().toLowerCase())) return false;
    return true;
  });
  return [['t', 'else if'], ...rest];
}
function CBlock({ node, bg }) {
  const isIfThen = (n) => !!(n.p && n.p[0] && n.p[0][0] === 'g');
  const chain = [node];
  while (true) {
    const last = chain[chain.length - 1];
    if (last.elseBody && last.elseBody.length === 1 && last.elseBody[0].c && isIfThen(last.elseBody[0])) {
      chain.push(last.elseBody[0]);
    } else break;
  }
  const tailElse = chain[chain.length - 1].elseBody; // a real else, or undefined
  const anyBad = chain.some(seg => seg.bad);
  const c0 = catOf(chain[0].cat);
  // A thin divider is enough of a seam once the header itself reads
  // "else if"/"else" -- the earlier pill-badge design was compensating for
  // a header that still said a bare, disconnected "if ... then" again.
  const divider = (
    <div style={{ margin: '2px 9px 3px 9px', borderTop: `1.5px dashed ${C.hairSoft}` }} />
  );
  return (
    <div style={{ position: 'relative', marginBottom: 2 }}>
      <div style={{
        background: anyBad ? C.dangerWash : c0.fill,
        border: anyBad ? `2px solid ${C.danger}` : 'none',
        borderRadius: 9, paddingBottom: 9, position: 'relative', zIndex: 2,
      }}>
        {chain.map((seg, i) => {
          const c = catOf(seg.cat);
          const condEls = (seg.conds || []).map((cn, k) => <Hex key={k} node={cn} />);
          return (
            <React.Fragment key={seg.id}>
              {i > 0 && divider}
              <div style={{
                padding: '5px 9px 6px 9px', borderRadius: 9,
                display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, userSelect: 'none',
              }}>
                <Parts p={i === 0 ? seg.p : _elifHeaderParts(seg)} c={c} conds={condEls} />
                <CatTag name={seg.cat} c={c} />
              </div>
              <BadNote messages={seg.badMessages} />
              <div style={{ marginLeft: 11, background: bg, padding: '2px 0 2px 4px' }}>
                <Nodes list={seg.body || []} bg={bg} />
              </div>
            </React.Fragment>
          );
        })}
        {tailElse && (
          <React.Fragment>
            {divider}
            <div style={{ padding: '5px 9px 5px 9px', display: 'flex', alignItems: 'center' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: c0.ink, letterSpacing: -0.1 }}>else</span>
            </div>
            <div style={{ marginLeft: 11, background: bg, padding: '2px 0 2px 4px' }}>
              <Nodes list={tailElse} bg={bg} />
            </div>
          </React.Fragment>
        )}
      </div>
      {!anyBad && (
        <div style={{
          position: 'absolute', left: 16, bottom: -3, width: 15, height: 5,
          background: c0.fill, borderRadius: '0 0 4px 4px', zIndex: 1,
        }} />
      )}
    </div>
  );
}
function Nodes({ list, bg }) {
  return list.map(n => (
    <div key={n.id} style={{ marginBottom: 2 }}>
      {n.c ? <CBlock node={n} bg={bg} /> : <Stmt node={n} />}
    </div>
  ));
}

/* A plain, non-interactive display of every top-level section (e.g. a
   whole Forever{...} structure, or a single statement) — deliberately no
   tap-to-mark-done state anymore. Progress is tracked at the phase level
   instead (ScreenThread's own header shows "Phase N of Total", advanced
   by the "Ready for next phase" button), not per block: tapping
   individual blocks turned out to be an interaction nobody wanted to
   actually use, on top of already having been through several rounds of
   simplification this session (dim-on-done, the vertical progress rail,
   line-level tracking were each removed in turn before this). */
function BlockPanel({ tree, bg }) {
  return (
    <div style={{ padding: '2px 14px 2px 14px' }}>
      {tree.map(section => (
        <div key={section.id} style={{ marginBottom: 10 }}>
          {section.c ? <CBlock node={section} bg={bg} /> : <Stmt node={section} />}
        </div>
      ))}
    </div>
  );
}

