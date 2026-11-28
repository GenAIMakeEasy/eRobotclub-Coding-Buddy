let token = sessionStorage.getItem('admin_token');

const el = (id) => document.getElementById(id);
// `#status` lives inside `#settingsPanel`, which stays `display: none`
// until AFTER a successful login -- a login failure written there was
// invisible, not just easy to miss (caught live: "the message box for
// wrong password [is on the] wrong page"). `#loginStatus` is the same
// look, but sits inside `#loginPanel` itself so it's actually visible
// for the two failures that can happen before login ever succeeds.
const showStatus = (msg, ok, targetId = 'status') => {
  const s = el(targetId);
  s.textContent = msg;
  s.className = 'status ' + (ok ? 'ok' : 'err');
};
const showLoginStatus = (msg, ok) => showStatus(msg, ok, 'loginStatus');

// "Is this actually running today's edit?" -- a LaunchAgent auto-restarts
// on crash, so "the server responds" was never proof it reflects a recent
// code change. started_at + code_fingerprint (config.py, computed once at
// import) together answer that: this timestamp jumping to "just now" after
// you restart is what proves the restart actually happened, and the
// fingerprint is something you can literally compare against a value
// quoted back to you after a fix, if it's ever in doubt. No login
// required -- /health is public, same as the rest of the app.
async function loadServerStatus() {
  try {
    const res = await fetch('/health');
    const h = await res.json();
    const ageSeconds = Date.now() / 1000 - h.started_at;
    const ageText = ageSeconds < 90 ? Math.round(ageSeconds) + 's ago'
      : ageSeconds < 3600 ? Math.round(ageSeconds / 60) + 'm ago'
      : Math.round(ageSeconds / 3600) + 'h ago';
    const freshClass = ageSeconds < 900 ? 'fresh' : '';
    el('serverStatus').innerHTML =
      `Server started <span class="${freshClass}">${ageText}</span> &middot; ` +
      `code fingerprint <code>${h.code_fingerprint}</code>`;
  } catch (e) {
    el('serverStatus').textContent = 'Could not reach the server.';
  }
}
loadServerStatus();

el('loginBtn').addEventListener('click', async () => {
  const password = el('password').value;
  try {
    const res = await fetch('/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) { showLoginStatus('Wrong password, or admin login is not configured.', false); return; }
    const body = await res.json();
    token = body.token;
    sessionStorage.setItem('admin_token', token);
    el('loginPanel').style.display = 'none';
    el('settingsPanel').style.display = 'block';
    await loadSettings();
  } catch (e) {
    showLoginStatus('Could not reach the server.', false);
  }
});

async function loadSettings() {
  const res = await fetch('/admin/settings', { headers: { Authorization: 'Bearer ' + token } });
  if (!res.ok) { showStatus('Session expired, please log in again.', false); return; }
  const s = await res.json();
  el('openrouterModel').value = s.openrouter_model;
  syncOpenrouterSelectFromText();
  el('openrouterKeyStatus').textContent = s.openrouter_api_key_set ? 'A key is currently set.' : 'No key set yet.';
  el('elevenlabsKeyStatus').textContent = s.elevenlabs_api_key_set ? 'A key is currently set.' : 'No key set yet — voice replies will silently stay off.';
  el('elevenlabsVoiceId').value = s.elevenlabs_voice_id;
  syncElevenlabsVoiceSelectFromText();
}

// The dropdown is a quick-picker for the models actually verified live
// against this app's real pipeline (see the option labels); the text
// input underneath is still the real source of truth for what gets saved,
// so a model not in the list can still be typed in directly via "Custom".
function syncOpenrouterSelectFromText() {
  const select = el('openrouterModelSelect');
  const current = el('openrouterModel').value.trim();
  const known = Array.from(select.options).some(o => o.value === current);
  select.value = known ? current : '__custom__';
  el('openrouterModel').readOnly = known;
}
el('openrouterModelSelect').addEventListener('change', () => {
  const select = el('openrouterModelSelect');
  if (select.value === '__custom__') {
    el('openrouterModel').readOnly = false;
    el('openrouterModel').focus();
  } else {
    el('openrouterModel').value = select.value;
    el('openrouterModel').readOnly = true;
  }
});

// Same quick-picker-over-a-real-text-field pattern as the OpenRouter
// model select above.
function syncElevenlabsVoiceSelectFromText() {
  const select = el('elevenlabsVoiceSelect');
  const current = el('elevenlabsVoiceId').value.trim();
  const known = Array.from(select.options).some(o => o.value === current);
  select.value = known ? current : '__custom__';
  el('elevenlabsVoiceId').readOnly = known;
}
el('elevenlabsVoiceSelect').addEventListener('change', () => {
  const select = el('elevenlabsVoiceSelect');
  if (select.value === '__custom__') {
    el('elevenlabsVoiceId').readOnly = false;
    el('elevenlabsVoiceId').focus();
  } else {
    el('elevenlabsVoiceId').value = select.value;
    el('elevenlabsVoiceId').readOnly = true;
  }
});

el('saveBtn').addEventListener('click', async () => {
  const payload = {
    openrouter_model: el('openrouterModel').value.trim() || null,
    openrouter_api_key: el('openrouterKey').value.trim() || null,
    elevenlabs_api_key: el('elevenlabsKey').value.trim() || null,
    elevenlabs_voice_id: el('elevenlabsVoiceId').value.trim() || null,
  };
  const res = await fetch('/admin/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    showStatus(body.detail || 'Save failed.', false);
    return;
  }
  el('openrouterKey').value = '';
  el('elevenlabsKey').value = '';
  showStatus('Saved and applied — now running ' + body.openrouter_model + '.', true);
  await loadSettings();
});

el('restartBtn').addEventListener('click', async () => {
  if (!confirm('Restart the server now? Any student mid-request will be dropped with no warning to them.')) return;
  await attemptRestart(false);
});

async function attemptRestart(force) {
  const statusEl = el('restartStatus');
  el('restartBtn').disabled = true;
  try {
    const res = await fetch('/admin/restart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ force }),
    });
    if (res.status === 409) {
      const body = await res.json().catch(() => ({}));
      el('restartBtn').disabled = false;
      if (confirm((body.detail || 'Requests are still in progress.') + '\n\nRestart anyway?')) {
        await attemptRestart(true);
      }
      return;
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      showStatus(body.detail || 'Restart failed.', false, 'restartStatus');
      el('restartBtn').disabled = false;
      return;
    }
  } catch (e) {
    showStatus('Could not reach the server.', false, 'restartStatus');
    el('restartBtn').disabled = false;
    return;
  }
  await waitForRestart();
}

// Polls /health, same source loadServerStatus() already trusts, until
// started_at moves to a fresh value -- the server responding again isn't
// proof the restart actually happened (a request could land in the brief
// window before the process re-execs), only a NEW started_at is.
async function waitForRestart() {
  const before = await currentStartedAt();
  let elapsed = 0;
  const render = () => {
    statusEl().className = 'status progress';
    statusEl().innerHTML = `<span class="spinner"></span><span>Restarting… (${elapsed}s)</span>`;
  };
  render();
  const ticker = setInterval(() => { elapsed += 1; render(); }, 1000);
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1000));
    const now = await currentStartedAt();
    if (now !== null && now !== before) {
      clearInterval(ticker);
      showStatus('Restarted — running fresh code now.', true, 'restartStatus');
      el('restartBtn').disabled = false;
      loadServerStatus();
      return;
    }
  }
  clearInterval(ticker);
  showStatus('Still not back after 60s — check the Terminal window.', false, 'restartStatus');
  el('restartBtn').disabled = false;
}

function statusEl() { return el('restartStatus'); }

async function currentStartedAt() {
  try {
    const res = await fetch('/health');
    if (!res.ok) return null;
    const h = await res.json();
    return h.started_at;
  } catch (e) {
    return null;  // expected during the brief window the process is restarting
  }
}

// Coming back from a sub-page (levels/prompts/skills) with a still-valid
// login: skip the login form. A rejected/expired token falls back to it.
(async function restoreLogin() {
  if (!token) return;
  try {
    const res = await fetch('/admin/settings', { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) { token = null; sessionStorage.removeItem('admin_token'); return; }
    el('loginPanel').style.display = 'none';
    el('settingsPanel').style.display = 'block';
    await loadSettings();
  } catch (e) { /* server unreachable: leave the login form showing */ }
})();
