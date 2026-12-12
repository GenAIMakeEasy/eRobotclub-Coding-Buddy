/* ============================================================================
   The bot: a small drawn face that sits left of what it says, so a student
   feels someone is with them. Moods: happy, thinking, agree, disagree.
   Animation lives in css/app.css (.bot-*), which also turns it off for
   anyone who asked their device for reduced motion.
   ========================================================================== */
function BotFace({ mood = 'happy', size = 52, still = false }) {
  const ink = 'oklch(0.300 0.030 260)';
  const line = { fill: 'none', stroke: ink, strokeWidth: 3.5, strokeLinecap: 'round' };
  const eyes = {
    happy: <React.Fragment><circle className="bot-eye" cx="23" cy="32" r="4.5" fill={ink} /><circle className="bot-eye" cx="41" cy="32" r="4.5" fill={ink} /></React.Fragment>,
    thinking: <React.Fragment><circle className="bot-look" cx="25" cy="29" r="4" fill={ink} /><circle className="bot-look" cx="43" cy="29" r="4" fill={ink} /></React.Fragment>,
    agree: <React.Fragment><path d="M18 33 q5 -7 10 0" {...line} /><path d="M36 33 q5 -7 10 0" {...line} /></React.Fragment>,
    disagree: <React.Fragment><path d="M18 27 l10 4" {...line} /><path d="M46 27 l-10 4" {...line} /><circle cx="23" cy="35" r="3.5" fill={ink} /><circle cx="41" cy="35" r="3.5" fill={ink} /></React.Fragment>,
  };
  const mouth = {
    happy: <path d="M22 43 q10 10 20 0" {...line} />,
    thinking: <path d="M26 47 h12" {...line} />,
    agree: <path d="M21 42 q11 13 22 0 z" fill={ink} />,
    disagree: <path d="M23 49 q9 -8 18 0" {...line} />,
  };
  const known = eyes[mood] ? mood : 'happy';
  return (
    <svg className={still ? 'bot' : `bot bot-${known}`} width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`bot ${known}`} data-mood={known} style={{ flexShrink: 0 }}>
      <line x1="32" y1="12" x2="32" y2="5" stroke={ink} strokeWidth="3" />
      <circle className="bot-light" cx="32" cy="5" r="3.5" fill={known === 'disagree' ? C.danger : C.accent} />
      <rect x="7" y="12" width="50" height="46" rx="16" fill={known === 'disagree' ? C.dangerWash : C.accentWash} stroke={ink} strokeWidth="3" />
      {eyes[known]}
      {mouth[known]}
      {known === 'thinking' && [0, 1, 2].map(i => <circle key={i} className="bot-dot" style={{ animationDelay: `${i * 0.2}s` }} cx={52 + i * 4.5} cy={14 - i * 4} r={1.6 + i * 0.5} fill={ink} />)}
    </svg>
  );
}

/* Text that appears a few characters at a time. The full text is laid out
   underneath (invisible) so the bubble does not grow while typing; a tap
   shows it all at once. Array.from keeps Chinese characters whole. */
function TypedText({ text }) {
  const chars = Array.from(text);
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [shown, setShown] = useState(still ? chars.length : 0);
  useEffect(() => {
    if (still) { setShown(Array.from(text).length); return; }
    setShown(0);
    const total = Array.from(text).length;
    const timer = setInterval(() => setShown(n => {
      if (n >= total) { clearInterval(timer); return n; }
      return n + 1;
    }), 35);
    return () => clearInterval(timer);
  }, [text]);
  return (
    <span onClick={() => setShown(chars.length)} aria-label={text} style={{ display: 'grid' }}>
      <span aria-hidden="true" style={{ gridArea: '1 / 1', visibility: 'hidden' }}>{text}</span>
      <span aria-hidden="true" data-typed="true" style={{ gridArea: '1 / 1' }}>{chars.slice(0, shown).join('')}</span>
    </span>
  );
}

function BotSays({ mood, text, typed = false, style }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, ...style }}>
      <BotFace mood={mood} />
      <div style={{
        flex: 1, minWidth: 0, background: C.card, border: `1px solid ${C.hair}`, borderRadius: '16px 16px 16px 4px',
        padding: '10px 14px', fontSize: 15, lineHeight: 1.45, color: C.ink,
      }}>
        {typed ? <TypedText text={text} /> : text}
      </div>
    </div>
  );
}
