let token = sessionStorage.getItem('admin_token');
let levels = [];
let directory = [];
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

function render() {
  const list = el('list');
  list.innerHTML = '';
  levels.forEach((lv, i) => {
    const card = document.createElement('div');
    card.className = 'card';
    const row = document.createElement('div');
    row.className = 'row';
    const name = document.createElement('input');
    name.type = 'text'; name.placeholder = 'Level name, e.g. Beginner'; name.value = lv.name; name.maxLength = 60;
    name.addEventListener('input', () => { lv.name = name.value; });
    const del = document.createElement('button');
    del.className = 'pill-btn danger'; del.textContent = 'Remove';
    del.addEventListener('click', () => { levels.splice(i, 1); render(); });
    row.append(name, del);
    const prompt = document.createElement('textarea');
    prompt.placeholder = 'Prompt added for this level, e.g. "The student is a beginner: use the simplest blocks, one idea per phase."';
    prompt.value = lv.prompt;
    prompt.addEventListener('input', () => { lv.prompt = prompt.value; });
    card.append(row, prompt);
    if (directory.length) {
      const wrap = document.createElement('div');
      wrap.className = 'checks';
      const lab = document.createElement('div');
      lab.className = 'hint'; lab.style.margin = '10px 0 0 0';
      lab.textContent = 'Directory context for this level (none = automatic). Pick from the existing keys:';
      const valid = directory.map((d) => d.key).filter((k) => k.trim());
      lv.directory_keys = (lv.directory_keys || []).filter((k) => valid.includes(k));
      lv.directory_keys.forEach((k) => {
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.append(k + ' ');
        const x = document.createElement('button');
        x.type = 'button'; x.textContent = '×';
        x.addEventListener('click', () => { lv.directory_keys = lv.directory_keys.filter((v) => v !== k); render(); });
        chip.append(x);
        wrap.append(chip);
      });
      const sel = document.createElement('select');
      const ph = document.createElement('option');
      ph.value = ''; ph.textContent = '+ Add key…';
      sel.append(ph);
      valid.forEach((k) => {
        const o = document.createElement('option');
        o.value = k; o.textContent = k;
        o.disabled = lv.directory_keys.includes(k);  // already chosen: greyed out
        sel.append(o);
      });
      sel.addEventListener('change', () => {
        if (sel.value) { lv.directory_keys.push(sel.value); render(); }
      });
      wrap.append(sel);
      card.append(lab, wrap);
    }
    list.append(card);
  });
}

function renderDirectory() {
  const box = el('dirList');
  box.innerHTML = '';
  directory.forEach((d, i) => {
    const card = document.createElement('div');
    card.className = 'card';
    const row = document.createElement('div');
    row.className = 'row';
    const key = document.createElement('input');
    key.type = 'text'; key.placeholder = 'Key, e.g. Motion'; key.value = d.key; key.maxLength = 60;
    key.addEventListener('input', () => {
      levels.forEach((lv) => { lv.directory_keys = (lv.directory_keys || []).map((k) => (k === d.key ? key.value : k)); });
      d.key = key.value;
    });
    key.addEventListener('change', render);  // refresh the per-level checkboxes
    const del = document.createElement('button');
    del.className = 'pill-btn danger'; del.textContent = 'Remove';
    del.addEventListener('click', () => {
      levels.forEach((lv) => { lv.directory_keys = (lv.directory_keys || []).filter((k) => k !== d.key); });
      directory.splice(i, 1); renderDirectory(); render();
    });
    row.append(key, del);
    const value = document.createElement('textarea');
    value.className = 'mono'; value.value = d.value;
    value.placeholder = 'Text sent to the model for this key (block names, exact text, remarks…)';
    value.addEventListener('input', () => { d.value = value.value; });
    card.append(row, value);
    box.append(card);
  });
}

async function loadLevels() {
  const [res, dres] = await Promise.all([api('/admin/levels'), api('/admin/directory-context')]);
  if (!res.ok || !dres.ok) throw new Error('levels unavailable: ' + res.status + '/' + dres.status);
  levels = await res.json();
  directory = await dres.json();
  renderDirectory();
  render();
}

el('addDirBtn').addEventListener('click', () => { directory.push({ key: '', value: '' }); renderDirectory(); });
async function directoryAction(path, confirmText, saveFirst) {
  if (!confirm(confirmText)) return;
  try {
    if (saveFirst) {
      const sres = await api('/admin/directory-context', { method: 'PUT', body: JSON.stringify(directory) });
      const sbody = await sres.json().catch(() => ({}));
      if (!sres.ok) { showStatus('status', typeof sbody.detail === 'string' ? sbody.detail : 'Save failed.', false); return; }
      directory = sbody;
    }
    const res = await api(path, { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { showStatus('status', typeof body.detail === 'string' ? body.detail : 'Action failed.', false); return; }
    directory = body.entries;
    const lres = await api('/admin/levels');
    if (lres.ok) levels = await lres.json();
    renderDirectory(); render();
    showStatus('status', body.note, true);
  } catch (e) {
    if (e.message !== 'unauthorized') showStatus('status', 'Could not reach the server.', false);
  }
}
el('setDefaultBtn').addEventListener('click', () => directoryAction('/admin/directory-context/set-default',
  'Save these entries and overwrite the default copy (r-block-directory.md)? Block names may change after a restart.', true));
el('recoverBtn').addEventListener('click', () => directoryAction('/admin/directory-context/recover',
  'Replace the entries above with the default copy? Unsaved edits and added entries are lost.', false));
el('factoryBtn').addEventListener('click', () => directoryAction('/admin/directory-context/factory-reset',
  'Reset BOTH the default copy and the entries to the original factory directory? Your edits are lost.', false));
el('addBtn').addEventListener('click', () => { levels.push({ id: null, name: '', prompt: '' }); render(); });

el('saveBtn').addEventListener('click', async () => {
  el('saveBtn').disabled = true;
  try {
    // Directory first: levels are saved against the keys that now exist.
    const dres = await api('/admin/directory-context', { method: 'PUT', body: JSON.stringify(directory) });
    const dbody = await dres.json().catch(() => ({}));
    if (!dres.ok) {
      const d = dbody.detail;
      showStatus('status', typeof d === 'string' ? d : 'Save failed — every directory entry needs a unique key.', false);
      return;
    }
    directory = dbody;
    const res = await api('/admin/levels', { method: 'PUT', body: JSON.stringify(levels) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const d = body.detail;
      showStatus('status', typeof d === 'string' ? d : 'Save failed — every level needs a name.', false);
      return;
    }
    levels = body;
    renderDirectory();
    render();
    showStatus('status', 'Saved and applied — students see it on their next page load.', true);
  } catch (e) {
    showStatus('status', 'Could not reach the server.', false);
  } finally {
    el('saveBtn').disabled = false;
  }
});

el('loginBtn').addEventListener('click', async () => {
  try {
    const res = await fetch('/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: el('password').value }),
    });
    if (!res.ok) { showStatus('loginStatus', 'Wrong password, or admin login is not configured.', false); return; }
    token = (await res.json()).token;
    sessionStorage.setItem('admin_token', token);
    el('loginCard').style.display = 'none';
    el('app').style.display = 'block';
    await loadLevels();
  } catch (e) {
    showStatus('loginStatus', 'Could not reach the server.', false);
  }
});

(async function init() {
  if (!token) { showLogin(); return; }
  try {
    el('loginCard').style.display = 'none';
    el('app').style.display = 'block';
    await loadLevels();
  } catch (e) {
    // 401 already showed the login screen (api()); anything else is a real
    // error -- most likely the server hasn't been restarted since this
    // feature was added -- so say so instead of asking for a login again.
    if (token) showStatus('status', 'Could not load levels — restart the server (Admin → Restart server) so it picks up the new code.', false);
  }
})();
