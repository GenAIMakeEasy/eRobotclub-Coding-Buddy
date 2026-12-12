/* Hex/Stmt/CBlock are pure renderers of R Block's visual grammar -- no
   done/next/tap state (BlockPanel below decides how much of the tree to
   show). */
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
    <div className={node.hl ? 'step-new' : undefined} style={{ position: 'relative' }}>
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
const _isIfThen = (n) => !!(n.c && n.p && n.p[0] && n.p[0][0] === 'g');
/* An if and every else-if hanging off it, outermost first. */
function _ifChain(node) {
  const chain = [node];
  while (true) {
    const last = chain[chain.length - 1];
    if (last.elseBody && last.elseBody.length === 1 && _isIfThen(last.elseBody[0])) {
      chain.push(last.elseBody[0]);
    } else return chain;
  }
}
function CBlock({ node, bg }) {
  const chain = _ifChain(node);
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
              <div className={seg.hl ? 'step-new' : undefined}>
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
              </div>
            </React.Fragment>
          );
        })}
        {tailElse && (
          <React.Fragment>
            {divider}
            <div className={chain[chain.length - 1].elseHl ? 'step-new' : undefined}>
            <div style={{ padding: '5px 9px 5px 9px', display: 'flex', alignItems: 'center' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: c0.ink, letterSpacing: -0.1 }}>else</span>
            </div>
            <div style={{ marginLeft: 11, background: bg, padding: '2px 0 2px 4px' }}>
              <Nodes list={tailElse} bg={bg} />
            </div>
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

/* ---- Showing a program one part at a time ----------------------------------
   The AI sends the whole program; the app splits it where a student would
   pause while building it: each if / else-if / else branch is one part, and
   plain blocks that sit together are one part. A loop appears together with
   its first part, so a student is never shown an empty Forever or Repeat. */
function _planSteps(tree) {
  const stepOf = {};
  let total = 0;
  const walk = (list) => {
    let plain = false; // still inside a run of plain blocks
    list.forEach(n => {
      if (_isIfThen(n)) {
        const chain = _ifChain(n);
        chain.forEach(seg => { stepOf[seg.id] = ++total; });
        const last = chain[chain.length - 1];
        if (last.elseBody && last.elseBody.length) stepOf[`${last.id}:else`] = ++total;
        plain = false;
      } else if (n.c && n.body && n.body.length) {
        stepOf[n.id] = total + 1;
        walk(n.body);
        if (n.elseBody) walk(n.elseBody);
        plain = false;
      } else {
        if (!plain) total += 1;
        stepOf[n.id] = total;
        plain = true;
      }
    });
  };
  walk(tree);
  return { stepOf, total };
}
/* The program as far as part `k`, with part `k` marked for highlighting. */
function _treeUpTo(list, stepOf, k) {
  return list.filter(n => stepOf[n.id] <= k).map(n => {
    if (_isIfThen(n)) {
      const chain = _ifChain(n);
      const shown = chain.filter(seg => stepOf[seg.id] <= k);
      const last = chain[chain.length - 1];
      const elseStep = stepOf[`${last.id}:else`];
      const showElse = elseStep <= k;
      let built;
      for (let i = shown.length - 1; i >= 0; i--) {
        built = {
          ...shown[i],
          hl: stepOf[shown[i].id] === k,
          elseBody: built ? [built] : (showElse ? last.elseBody : undefined),
          elseHl: !built && elseStep === k,
        };
      }
      return built;
    }
    if (n.c && n.body && n.body.length) {
      return { ...n, body: _treeUpTo(n.body, stepOf, k), elseBody: n.elseBody && _treeUpTo(n.elseBody, stepOf, k) };
    }
    return { ...n, hl: stepOf[n.id] === k };
  });
}
function _hasBad(list) {
  return (list || []).some(n => n.bad || _hasBad(n.body) || _hasBad(n.elseBody) || _hasBad(n.conds));
}

/* The short line read with each part; the blocks themselves are on screen. */
function _partLine(k, total, t) {
  if (k === 1) return t.sayFirst;
  if (k === total) return t.sayLast;
  return k === 2 ? t.sayThen : t.sayNext;
}
/* Whether BlockPanel will reveal this program in parts. */
function hasParts(tree) {
  return !!tree && _planSteps(tree).total > 1 && !_hasBad(tree);
}

/* A plain display of every top-level section (e.g. a whole Forever{...}
   structure, or a single statement) -- no tap-to-mark-done per block. With
   `stepped`, the program is revealed one part at a time (see above). A program
   with faulty blocks is always shown whole, so no fault stays hidden.
   With "Voice replies" on, each new part gets a short spoken line. Part 1's is
   added to the reply's own voice line (app.jsx).
   `onAllShown` fires once the whole program is on screen. */
function BlockPanel({ tree, bg, t, stepped, onAllShown }) {
  const [at, setAt] = useState({ tree, k: 1, all: false });
  const voice = React.useContext(VoiceContext);
  const boxRef = useRef(null);
  const { stepOf, total } = _planSteps(tree);
  const active = !!stepped && total > 1 && !_hasBad(tree);
  const cur = at.tree === tree ? at : { k: 1, all: false };
  const k = active ? Math.min(cur.k, total) : total;
  const done = !active || cur.all || k >= total;
  const shownTree = active && !cur.all ? _treeUpTo(tree, stepOf, k) : tree;

  // Spoken from the tap itself, so the browser allows the sound.
  const showNext = () => {
    setAt({ tree, k: k + 1, all: false });
    if (voice) speak(_partLine(k + 1, total, t), { cache: true });
  };

  useEffect(() => { if (done && onAllShown) onAllShown(); }, [done, tree]);
  // Bring the newly added part into view after "Next part".
  useEffect(() => {
    if (!active || cur.all || k < 2 || !boxRef.current) return;
    const el = boxRef.current.querySelector('.step-new');
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [k]);

  return (
    <div ref={boxRef} style={{ padding: '2px 14px 2px 14px' }}>
      {shownTree.map(section => (
        <div key={section.id} style={{ marginBottom: 10 }}>
          {section.c ? <CBlock node={section} bg={bg} /> : <Stmt node={section} />}
        </div>
      ))}
      {active && !cur.all && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '4px 0 8px 0' }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: C.inkSoft, flex: 1 }} aria-live="polite">
            {t.partLabel.replace('{n}', k).replace('{total}', total)}
          </span>
          {k < total && (
            <React.Fragment>
              <button onClick={() => setAt({ tree, k, all: true })} style={{
                border: 'none', background: 'none', color: C.inkSoft, fontSize: 13, fontFamily: 'inherit',
                textDecoration: 'underline', cursor: 'pointer',
              }}>{t.showAll}</button>
              <button onClick={showNext} style={{
                padding: '10px 18px', borderRadius: 11, border: 'none', background: C.accent, color: '#fff',
                fontSize: 14.5, fontWeight: 650, fontFamily: 'inherit', cursor: 'pointer',
              }}>{t.nextPart} →</button>
            </React.Fragment>
          )}
        </div>
      )}
    </div>
  );
}
