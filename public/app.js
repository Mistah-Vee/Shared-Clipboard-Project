// Generate or restore a persistent per-device identity token
function getClientId() {
  let id = localStorage.getItem('sc_client_id');
  if (!id) {
    id = crypto.randomUUID
      ? crypto.randomUUID()
      : `cid-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem('sc_client_id', id);
  }
  return id;
}

// Clean 16x16 stroke SVG icons for item actions
const ICONS = {
  copy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  edit: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
  download: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
};

// Application state
const state = {
  secret: null,
  socket: null,
  isJoining: false,
  clientId: getClientId(),
  nickname: localStorage.getItem('sc_nickname') || `Guest-${Math.floor(100 + Math.random() * 900)}`,
  expiryHours: Number(localStorage.getItem('sc_expiry')) || 24,
};

// Cached DOM elements matched to public/index.html
const els = {
  views: document.querySelectorAll('.view-section'),
  navLinks: document.querySelectorAll('.nav-item'),
  navRoom: document.getElementById('nav-room'),
  errorBanner: document.getElementById('error-banner'),
  serverStatus: document.getElementById('server-status'),
  identityHint: document.getElementById('active-identity-hint'),
  createBtn: document.getElementById('create-room-btn'),
  joinForm: document.getElementById('join-form'),
  secretInput: document.getElementById('room-secret'),
  activeSecret: document.getElementById('active-secret'),
  leaveBtn: document.getElementById('leave-btn'),
  sendForm: document.getElementById('send-form'),
  textInput: document.getElementById('text-input'),
  fileInput: document.getElementById('file-input'),
  itemsList: document.getElementById('items-list'),
  prefNickname: document.getElementById('pref-nickname'),
  prefExpiry: document.getElementById('pref-expiry'),
  savePrefsBtn: document.getElementById('save-prefs-btn'),
};

// Show or hide global error alert
function showError(message = '') {
  if (!message) {
    els.errorBanner.textContent = '';
    els.errorBanner.classList.add('is-hidden');
    return;
  }
  els.errorBanner.textContent = message;
  els.errorBanner.classList.remove('is-hidden');
}

// Switch active workspace view (.view-section + .is-hidden)
function switchView(viewId) {
  showError('');
  els.views.forEach((v) => v.classList.toggle('is-hidden', v.id !== viewId));
  els.navLinks.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.target === viewId));
}

// Update identity hint text on lobby card
function updateIdentityHint() {
  if (els.identityHint) {
    els.identityHint.textContent = `Joining as ${state.nickname} • ${state.expiryHours}h default expiry`;
  }
}

// Verify backend health on load
async function checkServerHealth() {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error();
    els.serverStatus.textContent = 'Server: ok';
  } catch {
    els.serverStatus.textContent = 'Server: offline';
  }
}

// Helper: create an icon button or link with accessible label and hover tooltip
function createIconAction({ tag = 'button', icon, label, extraClass = '' }) {
  const el = document.createElement(tag);
  if (tag === 'button') el.type = 'button';
  el.className = `icon-btn ${extraClass}`.trim();
  el.setAttribute('aria-label', label);
  el.dataset.tooltip = label;
  el.innerHTML = icon;
  return el;
}

// Render or update a single shared item card safely
function renderItemCard(item, existingCard = null) {
  const empty = els.itemsList.querySelector('.empty-state');
  if (empty) empty.remove();

  const isOwner = item.senderId === state.clientId;
  const card = existingCard || document.createElement('article');
  card.className = 'item-card';
  card.dataset.itemId = item.id;
  card.innerHTML = '';

  const meta = document.createElement('div');
  meta.className = 'item-meta';

  const senderInfo = document.createElement('span');
  const timeStr = new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const editedTag = item.edited ? ' (edited)' : '';
  senderInfo.textContent = `${item.sender}${isOwner ? ' (You)' : ''} • ${timeStr}${editedTag}`;

  const actions = document.createElement('div');
  actions.className = 'item-actions';

  if (item.type === 'file') {
    const downloadBtn = createIconAction({
      tag: 'a',
      icon: ICONS.download,
      label: 'Download file',
    });
    downloadBtn.href = item.content;
    downloadBtn.download = item.fileName || 'shared-file';
    actions.append(downloadBtn);
  } else {
    const copyBtn = createIconAction({
      icon: ICONS.copy,
      label: 'Copy text',
    });
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(item.content);
      copyBtn.innerHTML = ICONS.check;
      copyBtn.dataset.tooltip = 'Copied!';
      copyBtn.classList.add('is-success');
      setTimeout(() => {
        copyBtn.innerHTML = ICONS.copy;
        copyBtn.dataset.tooltip = 'Copy text';
        copyBtn.classList.remove('is-success');
      }, 1500);
    });
    actions.append(copyBtn);

    if (isOwner) {
      const editBtn = createIconAction({
        icon: ICONS.edit,
        label: 'Edit text',
      });
      editBtn.addEventListener('click', () => openInlineEditor(card, item));
      actions.append(editBtn);
    }
  }

  if (isOwner) {
    const delBtn = createIconAction({
      icon: ICONS.trash,
      label: 'Delete item',
      extraClass: 'btn-danger-ghost',
    });
    delBtn.addEventListener('click', () => {
      if (!state.socket || state.socket.readyState !== WebSocket.OPEN) return;
      state.socket.send(JSON.stringify({
        type: 'delete',
        itemId: item.id,
        senderId: state.clientId,
      }));
    });
    actions.append(delBtn);
  }

  meta.append(senderInfo, actions);
  card.append(meta);

  if (item.type === 'file' && item.mimeType?.startsWith('image/')) {
    const img = document.createElement('img');
    img.src = item.content;
    img.alt = item.fileName || 'Shared image';
    img.className = 'item-image';
    card.append(img);
  } else if (item.type === 'file') {
    const box = document.createElement('div');
    box.className = 'file-attachment';
    const kb = Math.max(1, Math.round((item.fileSize || 0) / 1024));
    box.textContent = `📄 ${item.fileName} (${kb} KB)`;
    card.append(box);
  } else {
    const body = document.createElement('pre');
    body.className = 'item-body';
    body.textContent = item.content;
    card.append(body);
  }

  if (!existingCard) {
    els.itemsList.prepend(card);
  }
}

// Replace card body with inline textarea editor for owned text items
function openInlineEditor(card, item) {
  const existingBody = card.querySelector('.item-body');
  if (!existingBody || card.querySelector('.edit-box')) return;

  const box = document.createElement('div');
  box.className = 'edit-box';

  const textarea = document.createElement('textarea');
  textarea.rows = 3;
  textarea.value = item.content;

  const row = document.createElement('div');
  row.className = 'item-actions';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn btn-blue copy-btn';
  saveBtn.textContent = 'Save';
  saveBtn.addEventListener('click', () => {
    const updated = textarea.value.trim();
    if (!updated || !state.socket || state.socket.readyState !== WebSocket.OPEN) return;
    state.socket.send(JSON.stringify({
      type: 'edit',
      itemId: item.id,
      senderId: state.clientId,
      content: updated,
    }));
  });

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-secondary copy-btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => renderItemCard(item, card));

  row.append(saveBtn, cancelBtn);
  box.append(textarea, row);
  existingBody.replaceWith(box);
  textarea.focus();
}

// Cleanly close any existing WebSocket without triggering reconnects
function disconnectRoomSocket() {
  const old = state.socket;
  state.socket = null;
  if (old) old.close();
}

// Connect WebSocket and subscribe to the active room
function connectRoomSocket(secret) {
  disconnectRoomSocket();
  els.itemsList.innerHTML = '<p class="empty-state">No items shared yet.</p>';

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}`);
  state.socket = ws;

  ws.addEventListener('open', () => {
    if (state.socket !== ws) return;
    els.serverStatus.textContent = 'Server: ok';
    ws.send(JSON.stringify({ type: 'join', secret }));
  });

  ws.addEventListener('message', (event) => {
    if (state.socket !== ws) return;
    const data = JSON.parse(event.data);

    if (data.type === 'history') {
      els.itemsList.innerHTML = '';
      if (data.items.length === 0) {
        els.itemsList.innerHTML = '<p class="empty-state">No items shared yet.</p>';
      } else {
        data.items.forEach((item) => renderItemCard(item));
      }
    } else if (data.type === 'item') {
      renderItemCard(data.item);
    } else if (data.type === 'item_updated') {
      const card = els.itemsList.querySelector(`[data-item-id="${data.item.id}"]`);
      if (card) renderItemCard(data.item, card);
    } else if (data.type === 'item_deleted') {
      const card = els.itemsList.querySelector(`[data-item-id="${data.itemId}"]`);
      if (card) card.remove();
      if (!els.itemsList.querySelector('.item-card')) {
        els.itemsList.innerHTML = '<p class="empty-state">No items shared yet.</p>';
      }
    } else if (data.type === 'expired' || data.type === 'error') {
      state.secret = null;
      disconnectRoomSocket();
      els.activeSecret.textContent = '------';
      switchView('lobby-view');
      showError(data.message);
    }
  });

  ws.addEventListener('close', () => {
    if (state.socket === ws && state.secret === secret) {
      els.serverStatus.textContent = 'Reconnecting...';
      setTimeout(() => {
        if (state.socket === ws && state.secret === secret) {
          connectRoomSocket(secret);
        }
      }, 2000);
    }
  });
}

// Send text item to room
els.sendForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const content = els.textInput.value.trim();
  if (!content || !state.socket || state.socket.readyState !== WebSocket.OPEN) return;

  state.socket.send(JSON.stringify({
    type: 'share',
    sender: state.nickname,
    senderId: state.clientId,
    content,
  }));
  els.textInput.value = '';
});

// Shared helper to upload a File object to the active room
function uploadFile(file) {
  if (!file || !state.secret) return;

  if (file.size > 10 * 1024 * 1024) {
    showError('File is too large. Maximum allowed size is 10 MB.');
    return;
  }

  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const res = await fetch(`/api/rooms/${state.secret}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: state.nickname,
          senderId: state.clientId,
          fileName: file.name,
          mimeType: file.type,
          fileSize: file.size,
          dataUrl: reader.result,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to upload file.');
    } catch (err) {
      showError(err.message);
    }
  };
  reader.readAsDataURL(file);
}

// Upload via Attach File button
els.fileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  uploadFile(file);
  els.fileInput.value = '';
});

// Support drag-and-drop file upload anywhere in the window
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (file && state.secret) uploadFile(file);
});

// Helper: format 8-char code as XXXX-XXXX
function formatSecret(code) {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

// Create a Room
els.createBtn.addEventListener('click', async () => {
  showError('');
  try {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: state.nickname, expiryHours: state.expiryHours }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not create room.');

    state.secret = data.secret;
    els.activeSecret.textContent = formatSecret(data.secret);
    connectRoomSocket(data.secret);
    switchView('room-view');
  } catch (err) {
    showError(err.message);
  }
});

// Shared helper to validate and enter a room
async function joinRoom(rawSecret) {
  const clean = rawSecret.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length !== 8 || state.isJoining) return;

  state.isJoining = true;
  showError('');
  try {
    const res = await fetch('/api/rooms/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: clean, nickname: state.nickname }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Invalid or expired room code.');

    state.secret = data.secret;
    els.activeSecret.textContent = formatSecret(data.secret);
    els.secretInput.value = '';
    connectRoomSocket(data.secret);
    switchView('room-view');
  } catch (err) {
    showError(err.message);
  } finally {
    state.isJoining = false;
  }
}

// Auto-format XXXX-XXXX and auto-check when 8 characters are entered
els.secretInput.addEventListener('input', (e) => {
  const raw = e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8);
  e.target.value = raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;

  if (raw.length === 8) {
    joinRoom(raw);
  } else {
    showError('');
  }
});

// Fallback if user presses Enter or clicks Join Room
els.joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  joinRoom(els.secretInput.value);
});

// Leave active room
els.leaveBtn.addEventListener('click', () => {
  state.secret = null;
  disconnectRoomSocket();
  els.activeSecret.textContent = '------';
  switchView('lobby-view');
});

// Sidebar navigation
els.navLinks.forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.target;
    if (target === 'room-view' && !state.secret) {
      showError('Create or join a room first.');
      return;
    }
    switchView(target);
  });
});

// Save preferences
els.savePrefsBtn.addEventListener('click', () => {
  const name = els.prefNickname.value.trim();
  if (name) {
    state.nickname = name;
    localStorage.setItem('sc_nickname', name);
  }
  state.expiryHours = Number(els.prefExpiry.value) || 24;
  localStorage.setItem('sc_expiry', String(state.expiryHours));
  updateIdentityHint();
  switchView('lobby-view');
});

// Initialize preferences UI & server health
els.prefNickname.value = state.nickname;
els.prefExpiry.value = String(state.expiryHours);
updateIdentityHint();
checkServerHealth();
