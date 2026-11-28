let token = sessionStorage.getItem('admin_token');
const el = (id) => document.getElementById(id);
const showStatus = (id, msg, ok) => {
  const s = el(id);
  s.textContent = msg;
  s.className = 'status ' + (ok ? 'ok' : 'err');
};

async function api(path, opts) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...(opts && opts.headers) },
  });
  if (res.status === 401) { showLogin(); throw new Error('unauthorized'); }
  return res;
}

function showLogin() {
  token = null;
  sessionStorage.removeItem('admin_token');
  el('loginCard').style.display = 'block';
  el('app').style.display = 'none';
}

el('loginBtn').addEventListener('click', async () => {
  const password = el('password').value;
  try {
    const res = await fetch('/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) { showStatus('loginStatus', 'Wrong password, or admin login is not configured.', false); return; }
    const body = await res.json();
    token = body.token;
    sessionStorage.setItem('admin_token', token);
    el('loginCard').style.display = 'none';
    el('app').style.display = 'block';
    await loadPrompts();
  } catch (e) {
    showStatus('loginStatus', 'Could not reach the server.', false);
  }
});

// One entry per field this admin page exposes -- `key` matches the
// PromptsResponse/PromptsUpdate field names in app/api/main.py exactly, so
// building the request body is a straight object literal, no per-field
// special-casing.
const FIELDS = [
  { key: 'system_template', title: 'System template', desc: 'The base instructions -- block rules, JSON schema shape, tone. Must contain {mode_label}, {language}, {mode_extra}, and {directory_context} exactly once each.' },
  { key: 'build_extra', title: 'Build extra', desc: 'Appended only for Build requests -- the ask -> confirm -> phase-by-phase coaching flow.' },
  { key: 'debug_extra', title: 'Debug extra', desc: 'Appended only for Debug requests -- when to ask a clarifying question, how to state the fault.' },
];

let current = null; // last loaded PromptsResponse

function fieldHtml(f) {
  return `
    <div class="card" id="card_${f.key}">
      <div class="card-row">
        <h3>${f.title}</h3>
        <span class="badge" id="badge_${f.key}"></span>
      </div>
      <div class="hint">${f.desc}</div>
      <textarea id="ta_${f.key}" spellcheck="false"></textarea>
      <div class="hint" id="defaultNote_${f.key}" style="margin-top:6px;"></div>
      <div class="btn-row">
        <button class="pill-btn" data-reset="${f.key}">Reset to default</button>
        <button class="pill-btn primary" data-set-default="${f.key}">Set as default</button>
        <button class="pill-btn" data-restore-original="${f.key}" style="display:none;">Restore original (undo all customization)</button>
      </div>
      <div class="status" id="fieldStatus_${f.key}"></div>
    </div>`;
}
el('fields').innerHTML = FIELDS.map(fieldHtml).join('');

function renderField(f, body) {
  el(`ta_${f.key}`).value = body[f.key];
  const badge = el(`badge_${f.key}`);
  const isDefault = body[`${f.key}_is_default`];
  badge.textContent = isDefault ? 'default' : 'customized';
  badge.className = 'badge ' + (isDefault ? 'default' : 'custom');
  // "Reset to default" goes back to a TEAM'S OWN saved default once one has
  // been set via "Set as default" -- not necessarily the original text
  // this app shipped with -- so say which one plainly rather than let
  // "default" read as a stronger promise than it is.
  const hasCustomDefault = body[`default_${f.key}_is_custom`];
  el(`defaultNote_${f.key}`).textContent = hasCustomDefault
    ? '"Reset to default" goes back to your own saved default below, not the original text this app shipped with.'
    : '"Reset to default" goes back to the original text this app shipped with.';
  el(`fields`).querySelector(`[data-restore-original="${f.key}"]`).style.display = hasCustomDefault ? '' : 'none';
}

async function loadPrompts() {
  const res = await api('/admin/prompts');
  if (!res.ok) return;
  current = await res.json();
  FIELDS.forEach((f) => renderField(f, current));
}

document.querySelectorAll('[data-reset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.reset;
    el(`ta_${key}`).value = current[`default_${key}`];
    // Reset takes effect on the NEXT save, same as any other edit -- an
    // empty-string sentinel here would already match what the backend
    // treats as "reset", but showing the real default text (rather than
    // a blank box) is clearer about what "reset" actually means before
    // committing to it.
  });
});

// Unlike Reset (which just fills the textarea, staged for the next Save),
// "Set as default" acts immediately on its own field only -- it promotes
// EXACTLY what's in the box right now, so waiting for a batched "Save all"
// click would leave it ambiguous whether it promoted the old server text
// or an unsaved edit sitting in a DIFFERENT field's textarea.
document.querySelectorAll('[data-set-default]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const key = btn.dataset.setDefault;
    const text = el(`ta_${key}`).value;
    if (!confirm(`Save this as the new default for "${key.replace('_', ' ')}"?\n\n"Reset to default" will go back to THIS text from now on, not the original.`)) {
      return;
    }
    btn.disabled = true;
    try {
      const res = await api('/admin/prompts', {
        method: 'POST',
        body: JSON.stringify({ [key]: text, [`${key}_set_as_default`]: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showStatus(`fieldStatus_${key}`, body.detail || 'Failed to set as default.', false);
        return;
      }
      current = body;
      FIELDS.forEach((f) => renderField(f, current));
      showStatus(`fieldStatus_${key}`, 'Saved as the new default.', true);
    } catch (e) {
      showStatus(`fieldStatus_${key}`, 'Could not reach the server.', false);
    } finally {
      btn.disabled = false;
    }
  });
});

// Only visible once a field has its own custom default (renderField hides
// it otherwise) -- clears BOTH layers back to None, so "Reset to default"
// reaches the ORIGINAL shipped text again, not stuck on a custom default
// with no way back except hand-editing data/prompts.json.
document.querySelectorAll('[data-restore-original]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const key = btn.dataset.restoreOriginal;
    if (!confirm(`Undo ALL customization for "${key.replace('_', ' ')}" and go back to the original text this app shipped with?`)) {
      return;
    }
    btn.disabled = true;
    try {
      const res = await api('/admin/prompts', {
        method: 'POST',
        body: JSON.stringify({ [`${key}_restore_original`]: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showStatus(`fieldStatus_${key}`, body.detail || 'Failed to restore.', false);
        return;
      }
      current = body;
      FIELDS.forEach((f) => renderField(f, current));
      showStatus(`fieldStatus_${key}`, 'Restored to the original text.', true);
    } catch (e) {
      showStatus(`fieldStatus_${key}`, 'Could not reach the server.', false);
    } finally {
      btn.disabled = false;
    }
  });
});

el('saveBtn').addEventListener('click', async () => {
  // Only send fields that actually changed from what was last loaded --
  // an admin editing just one textarea shouldn't risk re-submitting (and
  // re-validating) the other two untouched ones. A field reset all the
  // way back to the real default is sent as "" (the backend's reset
  // sentinel), not the default text itself, so it's stored as `None`
  // (matching a fresh install) rather than a "customized" copy of the
  // default that happens to read identically.
  const payload = {};
  for (const f of FIELDS) {
    const value = el(`ta_${f.key}`).value;
    if (value === current[f.key]) continue; // unchanged
    payload[f.key] = value.trim() === current[`default_${f.key}`].trim() ? '' : value;
  }
  if (Object.keys(payload).length === 0) {
    showStatus('status', 'Nothing changed.', true);
    return;
  }
  el('saveBtn').disabled = true;
  try {
    const res = await api('/admin/prompts', { method: 'POST', body: JSON.stringify(payload) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      showStatus('status', body.detail || 'Save failed.', false);
      return;
    }
    current = body;
    FIELDS.forEach((f) => renderField(f, current));
    showStatus('status', 'Saved and applied — takes effect on the next question, no restart needed.', true);
  } catch (e) {
    showStatus('status', 'Could not reach the server.', false);
  } finally {
    el('saveBtn').disabled = false;
  }
});

(async function init() {
  if (!token) { showLogin(); return; }
  try {
    const res = await api('/admin/prompts');
    if (!res.ok) { showLogin(); return; }
    el('loginCard').style.display = 'none';
    el('app').style.display = 'block';
    await loadPrompts();
  } catch (e) {
    showLogin();
  }
})();
