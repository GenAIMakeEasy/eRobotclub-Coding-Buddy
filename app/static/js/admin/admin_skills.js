let token = sessionStorage.getItem('admin_token');
const el = (id) => document.getElementById(id);
const showStatus = (id, msg, ok) => {
  const s = el(id);
  s.textContent = msg;
  s.className = 'status ' + (ok ? 'ok' : 'err');
};

function emptySkill() {
  return { id: '', name: '', triggers: [], intro: '', functions: [] };
}
let editingIsNew = true;

/* A small, dependency-free renderer for the SAME render_tree()-shaped JSON
   (app/schema/render.py) the real React app's BlockPanel/CBlock components
   consume -- this page has no React, so it's not the same code, but it
   reads the same node shape ({p, cat, conds, c, body, elseBody, bad,
   badMessages}) and the same category hues index.html's own CAT table
   uses, so a coach previewing here sees something recognizably close to
   what a student's screen actually shows, not just a guess at it. */
const CAT_HUES = { Control: 275, Variable: 68, Sensing: 310, Motion: 196, Calculation: 150, Function: 340, Screen: 245, Sound: 105 };
function catColor(name) {
  const h = CAT_HUES[name] ?? CAT_HUES.Control;
  return {
    fill: `oklch(0.800 0.105 ${h})`, ink: `oklch(0.290 0.075 ${h})`,
    slot: `oklch(0.955 0.020 ${h})`, slotEdge: `oklch(0.640 0.070 ${h})`,
  };
}
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function blkPartHtml(part, node, c) {
  const kind = part[0];
  if (kind === 't') return `<span>${escapeHtml(part[1])}</span>`;
  if (kind === 'd' || kind === 'v') {
    return `<span class="blk-pill" style="background:${c.slot}; border:1px solid ${c.slotEdge};">${escapeHtml(part[1])}</span>`;
  }
  if (kind === 'g') return `<span style="opacity:.6;">⚙</span>`;
  if (kind === 'cond') {
    const cond = (node.conds || [])[part[1]];
    return cond ? renderBlkNode(cond) : '';
  }
  return '';
}
function isIfThenNode(n) {
  // Same check CBlock itself uses (index.html): a rendered if/then's
  // first part is the gear-icon marker.
  return !!(n.p && n.p[0] && n.p[0][0] === 'g');
}

function renderBlkNode(node) {
  // Flatten an if/elif/.../else chain to the SAME indentation for every
  // branch -- porting CBlock's own chain-fusing logic (index.html),
  // which the real student app already renders with. Without this, each
  // elif read as one level MORE nested than the one before it
  // (technically true to the raw `elseBody` structure, but reads as
  // deeply nested code instead of a normal flat if/elif/else) -- exactly
  // what a coach flagged as hard to see.
  const chain = [node];
  while (true) {
    const last = chain[chain.length - 1];
    if (last.elseBody && last.elseBody.length === 1 && last.elseBody[0].c && isIfThenNode(last.elseBody[0])) {
      chain.push(last.elseBody[0]);
    } else break;
  }
  const tailElse = chain[chain.length - 1].elseBody; // a real else, or undefined
  const c0 = catColor(chain[0].cat);
  const anyBad = chain.some((seg) => seg.bad);

  let html = '<div style="margin-bottom:4px;">';
  html += `<div style="border-radius:9px; background:${anyBad ? 'oklch(0.963 0.026 25)' : c0.fill}; `
    + `${anyBad ? 'border:2px solid oklch(0.600 0.180 25);' : ''}">`;
  chain.forEach((seg, i) => {
    const c = catColor(seg.cat);
    const parts = (seg.p || []).map((p) => blkPartHtml(p, seg, c)).join(' ');
    if (i > 0) html += `<div style="margin:2px 9px 3px 9px; border-top:1.5px dashed ${c.slotEdge};"></div>`;
    html += `<div class="blk-row" style="color:${c.ink};">${parts}</div>`;
    if (seg.bad && seg.badMessages && seg.badMessages.length) {
      html += `<div class="blk-bad-note">${seg.badMessages.map(escapeHtml).join(' · ')}</div>`;
    }
    if (seg.c) {
      html += `<div class="blk-body" style="border-left-color:${c.fill};">${(seg.body || []).map(renderBlkNode).join('')}</div>`;
    }
  });
  if (tailElse && tailElse.length) {
    html += `<div class="blk-else-label" style="color:${c0.ink};">else</div>`;
    html += `<div class="blk-body" style="border-left-color:${c0.fill};">${tailElse.map(renderBlkNode).join('')}</div>`;
  }
  html += '</div></div>';
  return html;
}
function renderBlockTree(tree) {
  return (tree || []).map(renderBlkNode).join('');
}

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
    await refreshList();
  } catch (e) {
    showStatus('loginStatus', 'Could not reach the server.', false);
  }
});

async function refreshList() {
  const res = await api('/admin/skills');
  if (!res.ok) return;
  const skills = await res.json();
  const list = el('list');
  list.innerHTML = '';
  if (!skills.length) {
    list.innerHTML = '<div class="hint">No skills yet — add the first one below.</div>';
  }
  for (const s of skills) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="card-row">
        <h3>${s.name}</h3>
        <span class="muted">${s.functions.length} function${s.functions.length === 1 ? '' : 's'}</span>
        <button class="pill-btn" data-edit="${s.id}">Edit</button>
        <button class="pill-btn danger" data-delete="${s.id}">Delete</button>
      </div>`;
    card.querySelector('[data-edit]').addEventListener('click', () => openEditor(s));
    card.querySelector('[data-delete]').addEventListener('click', () => deleteSkill(s.id, s.name));
    list.appendChild(card);
  }
}

async function deleteSkill(id, name) {
  if (!confirm(`Delete the "${name}" skill? This can't be undone.`)) return;
  const res = await api(`/admin/skills/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (res.ok) await refreshList();
}

function makeFunctionRow(container, fn) {
  const row = document.createElement('div');
  row.className = 'fn-block';
  row.innerHTML = `
    <div class="fn-head">
      <input type="text" placeholder="function name, e.g. line_trace" data-f="name" value="${(fn.name || '').replace(/"/g, '&quot;')}" />
      <button type="button" class="fn-remove">×</button>
    </div>
    <textarea class="code" data-f="body" rows="8" placeholder="if IR3 < IR and IR4 > IR:
  stop Right motor
  rotate Left clockwise
elif IR3 > IR and IR4 < IR:
  stop Left motor
  rotate Right counterclockwise
else:
  move Forward">${fn.body || ''}</textarea>
    <div class="hint" style="margin-top:8px;">Usage instructions — shown directly to the student in Economy mode (no AI involved), so write it for them, not for the assistant.</div>
    <input type="text" placeholder="e.g. Adjust IR and SPEED for your own track before running." data-f="usage_note" value="${(fn.usage_note || '').replace(/"/g, '&quot;')}" style="margin-top:6px;" />`;
  row.querySelector('.fn-remove').addEventListener('click', () => row.remove());
  container.appendChild(row);
  return row;
}

function readFunctions(container) {
  return [...container.querySelectorAll('.fn-block')]
    .map(r => ({
      name: r.querySelector('[data-f=name]').value.trim(),
      body: r.querySelector('[data-f=body]').value,
      usage_note: r.querySelector('[data-f=usage_note]').value.trim(),
    }))
    .filter(f => f.name);
}

document.querySelectorAll('[data-add]').forEach(btn => {
  btn.addEventListener('click', () => makeFunctionRow(el('functionsList'), {}));
});

function openEditor(skill) {
  editingIsNew = !skill.id;
  el('editorTitle').textContent = editingIsNew ? 'New skill' : `Edit: ${skill.name}`;
  el('f_id').value = skill.id || '';
  el('f_id').disabled = !editingIsNew;
  el('f_name').value = skill.name || '';
  el('f_triggers').value = (skill.triggers || []).join(', ');
  el('f_intro').value = skill.intro || '';

  el('functionsList').innerHTML = '';
  (skill.functions || []).forEach(fn => makeFunctionRow(el('functionsList'), fn));

  el('editorStatus').className = 'status';
  el('draftStatus').className = 'status';
  el('draftImage').value = '';
  el('draftNote').value = '';
  el('previewBox').style.display = 'none';
  el('editor').style.display = 'block';
  el('editor').scrollIntoView({ behavior: 'smooth' });
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',').pop());
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

el('draftBtn').addEventListener('click', async () => {
  const file = el('draftImage').files[0];
  if (!file) { showStatus('draftStatus', 'Choose a photo first.', false); return; }
  const hasContent = el('f_name').value.trim() || el('f_intro').value.trim()
    || readFunctions(el('functionsList')).length;
  if (hasContent && !confirm('This will replace the name, intro, triggers, and functions currently in the editor with the AI draft. Continue?')) {
    return;
  }
  el('draftBtn').disabled = true;
  // A single, unqueued fetch that can legitimately take a while (a real
  // vision-model call, ~10-60s+, occasionally a bare retry on top of that
  // -- see /admin/skills/draft-from-image) -- a static "drafting…" message
  // with no visible motion reads as stuck the moment it runs past a few
  // seconds. The spinner plus a ticking elapsed count are both signals a
  // coach can check against their own sense of how long it's been, the
  // same reasoning as index.html's polling screen.
  const statusEl = el('draftStatus');
  let elapsed = 0;
  const renderProgress = () => {
    statusEl.className = 'status progress';
    statusEl.innerHTML = `<span class="spinner"></span><span>Reading the photo and drafting… (${elapsed}s)</span>`;
  };
  renderProgress();
  const ticker = setInterval(() => { elapsed += 1; renderProgress(); }, 1000);
  try {
    const image_base64 = await fileToBase64(file);
    const res = await api('/admin/skills/draft-from-image', {
      method: 'POST',
      body: JSON.stringify({ image_base64, note: el('draftNote').value.trim() }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      showStatus('draftStatus', body.detail || 'Could not draft from that photo.', false);
      return;
    }
    el('f_name').value = body.name || '';
    el('f_intro').value = body.intro || '';
    el('f_triggers').value = (body.triggers || []).join(', ');
    el('functionsList').innerHTML = '';
    (body.functions || []).forEach(fn => makeFunctionRow(el('functionsList'), fn));
    showStatus('draftStatus', 'Drafted below — review and edit before saving.', true);
  } catch (e) {
    showStatus('draftStatus', 'Could not reach the server.', false);
  } finally {
    clearInterval(ticker);
    el('draftBtn').disabled = false;
  }
});

el('newBtn').addEventListener('click', () => openEditor(emptySkill()));
el('cancelBtn').addEventListener('click', () => { el('editor').style.display = 'none'; });

el('saveBtn').addEventListener('click', async () => {
  const id = el('f_id').value.trim();
  if (!/^[a-z0-9-]+$/.test(id)) {
    showStatus('editorStatus', 'Skill id must be lowercase letters, numbers, and hyphens only.', false);
    return;
  }
  const functions = readFunctions(el('functionsList'));
  if (!functions.length) {
    showStatus('editorStatus', 'Add at least one function.', false);
    return;
  }
  const payload = {
    id,
    name: el('f_name').value.trim() || id,
    triggers: el('f_triggers').value.split(',').map(t => t.trim()).filter(Boolean),
    intro: el('f_intro').value.trim(),
    functions,
  };

  // The save now includes a real render pass (app/skills/demo.py, one AI
  // call so Economy mode never needs one per student) -- same "is it dead"
  // risk as the draft-with-AI call, same fix: a spinner plus a ticking
  // elapsed count instead of a flat "Saving…" with no visible progress.
  const editorStatusEl = el('editorStatus');
  let elapsed = 0;
  const renderSaveProgress = () => {
    editorStatusEl.className = 'status progress';
    editorStatusEl.innerHTML = `<span class="spinner"></span><span>Saving and rendering the block preview… (${elapsed}s)</span>`;
  };
  renderSaveProgress();
  const ticker = setInterval(() => { elapsed += 1; renderSaveProgress(); }, 1000);
  el('saveBtn').disabled = true;

  let res, body;
  try {
    res = await api('/admin/skills', { method: 'POST', body: JSON.stringify(payload) });
    body = await res.json().catch(() => ({}));
  } finally {
    clearInterval(ticker);
    el('saveBtn').disabled = false;
  }

  if (!res.ok) {
    showStatus('editorStatus', body.detail || 'Save failed.', false);
    return;
  }
  showStatus('editorStatus', 'Saved.', true);
  if (body.preview) {
    el('previewAi').textContent = body.preview.ai_context;
    el('previewMsg').textContent = body.preview.student_message;
    if (body.preview.student_render && body.preview.student_render.length) {
      el('previewCode').innerHTML = renderBlockTree(body.preview.student_render);
    } else {
      el('previewCode').innerHTML = `<pre class="blk-fallback">${escapeHtml(body.preview.student_code)}</pre>`;
    }
    el('previewBox').style.display = 'block';
  }
  await refreshList();
});

(async function init() {
  if (!token) { showLogin(); return; }
  try {
    const res = await api('/admin/skills');
    if (!res.ok) { showLogin(); return; }
    el('loginCard').style.display = 'none';
    el('app').style.display = 'block';
    await refreshList();
  } catch (e) {
    showLogin();
  }
})();
