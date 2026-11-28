/* ============================================================================
   App shell — the real navigation flow and network plumbing.
   ========================================================================== */
/* Restores an in-progress "thread" or "answer" screen across an accidental
   page reload -- a student mid-way through a multi-phase build losing
   everything to a stray refresh (or the browser reloading the tab after
   it was backgrounded a while) was a real, reported gap. sessionStorage,
   not localStorage: it survives exactly a reload/refresh of THIS tab,
   which is the actual failure mode being fixed, and clears itself once
   the tab is closed -- a genuinely NEW visit later (or a different
   student on a shared device) shouldn't silently resume someone else's
   half-built program. Deliberately narrow to 'thread'/'answer', the two
   screens with real accumulated substance worth restoring -- 'queue' has
   no job_id saved to resume polling against, so a refresh mid-request
   just restarts from 'entry', which is a far cheaper loss than an entire
   conversation. */
/* Ceilings on how long the queue screen will keep polling before calling a
   request dead. Two values, because the two waits mean different things:
   "running" means the model is actually working on it -- OPENROUTER_TIMEOUT_
   SECONDS (app/config.py) is 180s per call, retried once on unparseable
   JSON, so the backend's own real worst case is ~360s, not the ~120s this
   comment used to claim (stale after that timeout was raised from 60s ->
   180s). Caught live: the real request log shows genuine SUCCESSES up to
   280s for the line-tracing skill specifically (a large six-branch
   program, slow to generate on any model -- not a stuck request), which
   the old 180s ceiling here would have already given up on and shown
   "timed out" for, while the server was still working and about to
   succeed. "queued" means real students are ahead in the line --
   legitimately long in a busy class, so it gets a much more forgiving
   ceiling. */
const RUNNING_CEILING_MS = 420000;  // 7 min -- past the backend's ~360s real worst case
const QUEUED_CEILING_MS = 900000;   // 15 min -- a full class queued ahead is not an error

const SESSION_STATE_KEY = 'rblock_session_state';
function loadSessionState() {
  try {
    const raw = sessionStorage.getItem(SESSION_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.screen !== 'thread' && parsed.screen !== 'answer') return null;
    return parsed;
  } catch (e) {
    return null;
  }
}
function saveSessionState(state) {
  try {
    if (state.screen === 'thread' || state.screen === 'answer') {
      sessionStorage.setItem(SESSION_STATE_KEY, JSON.stringify(state));
    } else {
      sessionStorage.removeItem(SESSION_STATE_KEY);
    }
  } catch (e) {}
}

/* A small revisitable history, separate from the sessionStorage restore
   above -- that one is scoped to surviving an accidental reload of THIS
   tab and clears the moment the tab closes. This is the opposite case: a
   student closes the tab (or the browser) entirely and comes back later
   wanting to see a conversation from earlier, or compare it against a
   newer one. localStorage, not sessionStorage, specifically because it's
   meant to outlive the tab. Capped at 3, oldest dropped first -- enough to
   glance back at recent work without turning into an unbounded, never-
   cleared log of everything a shared classroom device has ever been asked
   (this device has no login, so "who does this history belong to" has no
   good answer past a handful of recent items anyway). */
const RECENT_THREADS_KEY = 'rblock_recent_threads';
const MAX_RECENT_THREADS = 3;
function loadRecentThreads() {
  try {
    const raw = localStorage.getItem(RECENT_THREADS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}
function saveRecentThread(entry) {
  try {
    const list = loadRecentThreads().filter(e => e.id !== entry.id);
    list.unshift(entry);
    localStorage.setItem(RECENT_THREADS_KEY, JSON.stringify(list.slice(0, MAX_RECENT_THREADS)));
    return list.slice(0, MAX_RECENT_THREADS);
  } catch (e) {
    return loadRecentThreads();
  }
}
// Short, language-agnostic units (5m / 3h / 2d) -- same convention used
// across most apps regardless of UI language, so this doesn't need its own
// three-way translation like the rest of the app's visible text.
function timeAgo(ms) {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return 'now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

