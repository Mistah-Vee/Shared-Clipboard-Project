const SESSION_TTL_MS = 5 * 60 * 1000; // 5-minute reload grace window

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

// Tasteful, understated palette for per-user borders
const SENDER_PALETTE = [
  '#5b8def', // Slate Blue
  '#4ead8b', // Sage Emerald
  '#d49a45', // Warm Ochre
  '#9678d3', // Dusty Violet
  '#d96b78', // Muted Rose
  '#45a8b8', // Calm Teal
  '#cc7a52', // Terracotta
  '#68a86b', // Soft Moss
  '#b874b5', // Dusty Mauve
  '#6e85b7', // Steel Indigo
];

// Deterministically map any senderId to a consistent signature color across devices
function getSenderColor(senderId = '') {
  let hash = 0;
  for (let i = 0; i < senderId.length; i++) {
    hash = (hash * 31 + senderId.charCodeAt(i)) >>> 0;
  }
  return SENDER_PALETTE[hash % SENDER_PALETTE.length];
}

// Save or refresh active room session timestamp for 5-minute reload recovery
function saveActiveSession(secret) {
  if (!secret) {
    localStorage.removeItem('sc_active_session');
    return;
  }
  localStorage.setItem(
    'sc_active_session',
    JSON.stringify({ secret, lastActiveAt: Date.now() })
  );
}

// Read active room session if still within the 5-minute activity window
function getValidActiveSession() {
  try {
    const raw = localStorage.getItem('sc_active_session');
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session?.secret || Date.now() - session.lastActiveAt > SESSION_TTL_MS) {
      localStorage.removeItem('sc_active_session');
      return null;
    }
    return session.secret;
  } catch {
    localStorage.removeItem('sc_active_session');
    return null;
  }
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
  errorBanner: document.getElementById('error-banner'),
  toastContainer: document.getElementById('toast-container'),
  serverStatus: document.getElementById('server-status'),
  identityHint: document.getElementById('active-identity-hint'),

  // Trigger buttons & modals
  openCreateModalBtn: document.getElementById('open-create-modal-btn'),
  openJoinModalBtn: document.getElementById('open-join-modal-btn'),
  createModal: document.getElementById('create-modal'),
  joinModal: document.getElementById('join-modal'),
  closeModalBtns: document.querySelectorAll('[data-close-modal]'),

  // Create modal controls
  createForm: document.getElementById('create-form'),
  createNickname: document.getElementById('create-nickname'),
  createExpiry: document.getElementById('create-expiry'),
  createSubmitBtn: document.getElementById('create-submit-btn'),

  // Join modal controls
  joinForm: document.getElementById('join-form'),
  joinNickname: document.getElementById('join-nickname'),
  joinSubmitBtn: document.getElementById('join-submit-btn'),
  otpGrid: document.getElementById('otp-grid'),
  otpBoxes: Array.from(document.querySelectorAll('.otp-box')),

  // Active room controls
  activeSecret: document.getElementById('active-secret'),
  copySecretBtn: document.getElementById('copy-secret-btn'),
  copySecretIcon: document.getElementById('copy-secret-icon'),
  leaveBtn: document.getElementById('leave-btn'),
  sendForm: document.getElementById('send-form'),
  textInput: document.getElementById('text-input'),
  fileInput: document.getElementById('file-input'),
  itemsList: document.getElementById('items-list'),
};

// Persist nickname & expiry choices
function savePreferences({ nickname, expiryHours }) {
  if (nickname && nickname.trim()) {
    state.nickname = nickname.trim();
    localStorage.setItem('sc_nickname', state.nickname);
  }
  if (expiryHours) {
    state.expiryHours = Number(expiryHours) || 24;
    localStorage.setItem('sc_expiry', String(state.expiryHours));
  }
  updateIdentityHint();
}

// Show a smooth floating toast notification at bottom-right
function showToast(message, type = 'info', duration = 2400) {
  if (!els.toastContainer || !message) return null;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const dot = document.createElement('span');
  dot.className = 'toast-dot';

  const text = document.createElement('span');
  text.textContent = message;

  toast.append(dot, text);
  els.toastContainer.append(toast);

  requestAnimationFrame(() => toast.classList.add('is-visible'));

  const dismiss = () => {
    toast.classList.remove('is-visible');
    setTimeout(() => toast.remove(), 240);
  };

  if (duration > 0) {
    setTimeout(dismiss, duration);
  }
  return { element: toast, textEl: text, dismiss };
}

// Show error via bottom toast (keeping legacy banner hidden)
function showError(message = '') {
  if (els.errorBanner) {
    els.errorBanner.textContent = '';
    els.errorBanner.classList.add('is-hidden');
  }
  if (message) {
    showToast(message, 'error', 3200);
  }
}

// Modal Open / Close Helpers
function openModal(modalEl, focusTarget = null) {
  if (!modalEl) return;
  modalEl.classList.remove('is-hidden');
  requestAnimationFrame(() => {
    modalEl.classList.add('is-visible');
    if (focusTarget) {
      focusTarget.focus();
      if (typeof focusTarget.select === 'function') focusTarget.select();
    }
  });
}

function closeModal(modalEl) {
  if (!modalEl || modalEl.classList.contains('is-hidden')) return;
  modalEl.classList.remove('is-visible');
  setTimeout(() => modalEl.classList.add('is-hidden'), 200);
}

// Switch active workspace view (.view-section + .is-hidden)
function switchView(viewId) {
  els.views.forEach((v) => v.classList.toggle('is-hidden', v.id !== viewId));
  els.navLinks.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.target === viewId));
}

// Update identity hint text on lobby footer
function updateIdentityHint() {
  if (els.identityHint) {
    els.identityHint.textContent = `Ready as ${state.nickname}`;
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


// Map file extension / MIME type to a crisp icon, short label, and muted accent color
function getFileTypeMeta(fileName = "", mimeType = "") {
  const ext = (fileName.split(".").pop() || "").toLowerCase();
  if (ext === "pdf" || mimeType.includes("pdf")) {
    return { label: "PDF", accent: "#e06c75", kind: "PDF Document" };
  }
  if (["doc", "docx", "rtf", "odt"].includes(ext) || mimeType.includes("word")) {
    return { label: "DOCX", accent: "#5b8def", kind: "Word Document" };
  }
  if (["ppt", "pptx", "key", "odp"].includes(ext) || mimeType.includes("presentation")) {
    return { label: "PPTX", accent: "#d98245", kind: "Presentation" };
  }
  if (["xls", "xlsx", "csv", "ods"].includes(ext) || mimeType.includes("spreadsheet")) {
    return { label: "XLSX", accent: "#4ead8b", kind: "Spreadsheet" };
  }
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) {
    return { label: "ZIP", accent: "#c69a45", kind: "Compressed Archive" };
  }
  if (["mp3", "wav", "ogg", "m4a"].includes(ext) || mimeType.startsWith("audio/")) {
    return { label: "AUDIO", accent: "#9678d3", kind: "Audio File" };
  }
  if (["mp4", "mov", "webm", "mkv"].includes(ext) || mimeType.startsWith("video/")) {
    return { label: "VIDEO", accent: "#d96b78", kind: "Video File" };
  }
  if (["txt", "md", "json", "js", "ts", "py", "html", "css"].includes(ext)) {
    return { label: ext.toUpperCase(), accent: "#45a8b8", kind: "Text / Code File" };
  }
  return { label: (ext || "FILE").slice(0, 4).toUpperCase(), accent: "#8e95a2", kind: "Attachment" };
}

// Render or update a single shared item card safely with per-user signature color
function renderItemCard(item, existingCard = null) {
  const empty = els.itemsList.querySelector('.empty-state');
  if (empty) empty.remove();

  const isOwner = item.senderId === state.clientId;
  const senderColor = getSenderColor(item.senderId);
  const card = existingCard || document.createElement('article');
  card.className = `item-card${isOwner ? ' is-own' : ''}`;
  card.style.setProperty('--sender-color', senderColor);
  card.dataset.itemId = item.id;
  card.innerHTML = '';

  const meta = document.createElement('div');
  meta.className = 'item-meta';

  const senderInfo = document.createElement('span');
  const senderName = document.createElement('span');
  senderName.className = 'sender-name';
  senderName.textContent = `${item.sender}${isOwner ? ' (You)' : ''}`;

  const timeStr = new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const editedTag = item.edited ? ' (edited)' : '';
  senderInfo.append(senderName, document.createTextNode(` • ${timeStr}${editedTag}`));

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
      saveActiveSession(state.secret);
      copyBtn.innerHTML = ICONS.check;
      copyBtn.dataset.tooltip = 'Copied!';
      copyBtn.classList.add('is-success');
      showToast('Copied to clipboard', 'success', 1500);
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
      saveActiveSession(state.secret);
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
    const metaInfo = getFileTypeMeta(item.fileName, item.mimeType);
    const kb = Math.max(1, Math.round((item.fileSize || 0) / 1024));
    const sizeText = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;

    const tile = document.createElement('div');
    tile.className = 'file-preview-tile';

    const badge = document.createElement('div');
    badge.className = 'file-type-badge';
    badge.style.setProperty('--file-accent', metaInfo.accent);
    badge.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg><span>${metaInfo.label}</span>`;

    const details = document.createElement('div');
    details.className = 'file-preview-meta';

    const nameEl = document.createElement('div');
    nameEl.className = 'file-preview-name';
    nameEl.textContent = item.fileName || 'Shared file';

    const subEl = document.createElement('div');
    subEl.className = 'file-preview-sub';
    subEl.textContent = `${metaInfo.kind} • ${sizeText}`;

    details.append(nameEl, subEl);
    tile.append(badge, details);
    card.append(tile);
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
    saveActiveSession(state.secret);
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
    saveActiveSession(secret);
    ws.send(JSON.stringify({ type: 'join', secret }));
  });

  ws.addEventListener('message', (event) => {
    if (state.socket !== ws) return;
    const data = JSON.parse(event.data);
    saveActiveSession(secret);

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
      saveActiveSession(null);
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

  saveActiveSession(state.secret);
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

  saveActiveSession(state.secret);
  const uploadingToast = showToast(`Uploading ${file.name}...`, 'info', 0);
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
      uploadingToast?.dismiss();
      showToast(`Shared ${file.name}`, 'success', 2000);
    } catch (err) {
      uploadingToast?.dismiss();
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

// OTP Box Helpers
function getOtpCode() {
  return els.otpBoxes.map((b) => b.value.trim().toUpperCase()).join('');
}

function resetOtpBoxes({ clearValues = false, focusFirst = false } = {}) {
  els.otpGrid?.classList.remove('is-shake');
  els.otpBoxes.forEach((box) => {
    box.disabled = false;
    box.classList.remove('is-verifying', 'is-valid', 'is-invalid');
    if (clearValues) box.value = '';
  });
  if (focusFirst && els.otpBoxes[0]) {
    els.otpBoxes[0].focus();
  }
}

function fillOtpFromString(raw, startIndex = 0) {
  const chars = raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().split('');
  let idx = startIndex;
  for (const ch of chars) {
    if (idx >= els.otpBoxes.length) break;
    els.otpBoxes[idx].value = ch;
    idx += 1;
  }
  const nextFocus = Math.min(idx, els.otpBoxes.length - 1);
  els.otpBoxes[nextFocus]?.focus();

  const fullCode = getOtpCode();
  if (fullCode.length === 8) {
    joinRoom(fullCode);
  }
}

// Animate the 8 boxes sequentially turning green border-only (~1.4s cascade)
function animateOtpSuccess() {
  return new Promise((resolve) => {
    els.otpBoxes.forEach((box, i) => {
      setTimeout(() => {
        box.classList.remove('is-verifying');
        box.classList.add('is-valid');
      }, i * 140);
    });
    setTimeout(resolve, els.otpBoxes.length * 140 + 380);
  });
}

// Animate all 8 boxes turning red border-only + shaking on invalid code
function animateOtpInvalid() {
  return new Promise((resolve) => {
    els.otpGrid?.classList.add('is-shake');
    els.otpBoxes.forEach((box) => {
      box.classList.remove('is-verifying');
      box.classList.add('is-invalid');
    });
    setTimeout(() => {
      resetOtpBoxes({ clearValues: true, focusFirst: true });
      resolve();
    }, 950);
  });
}

// Wire keyboard & paste events on all 8 OTP boxes
els.otpBoxes.forEach((box, idx) => {
  box.addEventListener('input', (e) => {
    const clean = e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!clean) {
      e.target.value = '';
      return;
    }
    if (clean.length > 1) {
      fillOtpFromString(clean, idx);
      return;
    }
    e.target.value = clean;
    if (idx < els.otpBoxes.length - 1) {
      els.otpBoxes[idx + 1].focus();
    }
    const fullCode = getOtpCode();
    if (fullCode.length === 8) {
      joinRoom(fullCode);
    }
  });

  box.addEventListener('keydown', (e) => {
    if (e.key === 'Backspace' && !box.value && idx > 0) {
      els.otpBoxes[idx - 1].value = '';
      els.otpBoxes[idx - 1].focus();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      els.otpBoxes[idx - 1].focus();
    } else if (e.key === 'ArrowRight' && idx < els.otpBoxes.length - 1) {
      e.preventDefault();
      els.otpBoxes[idx + 1].focus();
    }
  });

  box.addEventListener('paste', (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData || window.clipboardData).getData('text');
    fillOtpFromString(pasted, idx);
  });

  box.addEventListener('focus', () => box.select());
});

// Open Create Room Modal
els.openCreateModalBtn.addEventListener('click', () => {
  els.createNickname.value = state.nickname;
  els.createExpiry.value = String(state.expiryHours);
  openModal(els.createModal, els.createNickname);
});

// Open Join Room Modal
els.openJoinModalBtn.addEventListener('click', () => {
  els.joinNickname.value = state.nickname;
  resetOtpBoxes({ clearValues: true });
  const hasCustomName = Boolean(localStorage.getItem('sc_nickname'));
  openModal(els.joinModal, hasCustomName ? els.otpBoxes[0] : els.joinNickname);
});

// Close Modals via X button, backdrop click, or Escape key
els.closeModalBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    closeModal(document.getElementById(btn.dataset.closeModal));
  });
});

[els.createModal, els.joinModal].forEach((modal) => {
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal(modal);
  });
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeModal(els.createModal);
    closeModal(els.joinModal);
  }
});

// Submit Create Room Modal with visible Dots1 wave animation (~1.1s)
els.createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.isJoining) return;

  const chosenName = els.createNickname.value.trim();
  if (!chosenName) {
    showError('Please enter a display nickname.');
    els.createNickname.focus();
    return;
  }

  savePreferences({
    nickname: chosenName,
    expiryHours: els.createExpiry.value,
  });

  state.isJoining = true;
  els.createSubmitBtn.disabled = true;
  const originalHtml = els.createSubmitBtn.innerHTML;
  els.createSubmitBtn.innerHTML = '<span>Creating</span> <span class="dots1" aria-hidden="true"><span></span><span></span><span></span><span></span></span>';
  const startedAt = Date.now();

  try {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: state.nickname, expiryHours: state.expiryHours }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not create room.');

    const formatted = formatSecret(data.secret);
    const minAnimationMs = Math.max(0, 1100 - (Date.now() - startedAt));

    await new Promise((r) => setTimeout(r, minAnimationMs));

    closeModal(els.createModal);
    state.secret = data.secret;
    saveActiveSession(data.secret);
    els.activeSecret.textContent = formatted;
    connectRoomSocket(data.secret);
    switchView('room-view');
    showToast(`Room ${formatted} ready!`, 'success', 2200);
  } catch (err) {
    showError(err.message);
  } finally {
    state.isJoining = false;
    els.createSubmitBtn.disabled = false;
    els.createSubmitBtn.innerHTML = originalHtml;
  }
});

// Shared helper to validate and enter a room (silent on reload recovery, border cascade on manual join)
async function joinRoom(rawSecret, { silent = false } = {}) {
  const clean = rawSecret.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length !== 8 || state.isJoining) return;

  if (!silent) {
    const chosenName = els.joinNickname.value.trim();
    if (!chosenName) {
      showError('Please enter a display nickname first.');
      els.joinNickname.focus();
      return;
    }
    savePreferences({ nickname: chosenName });
  }

  state.isJoining = true;
  const formatted = formatSecret(clean);

  if (!silent) {
    els.joinSubmitBtn.disabled = true;
    els.otpBoxes.forEach((b) => {
      b.disabled = true;
      b.classList.add('is-verifying');
    });
  }

  try {
    const res = await fetch('/api/rooms/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: clean, nickname: state.nickname }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Invalid or expired room code.');

    if (!silent) {
      await animateOtpSuccess();
      resetOtpBoxes({ clearValues: true });
      closeModal(els.joinModal);
    }

    state.secret = data.secret;
    saveActiveSession(data.secret);
    els.activeSecret.textContent = formatted;
    connectRoomSocket(data.secret);
    switchView('room-view');

    if (silent) {
      showToast(`Restored room ${formatted}`, 'info', 1800);
    } else {
      showToast('Joined room successfully!', 'success', 2200);
    }
  } catch (err) {
    saveActiveSession(null);
    switchView("lobby-view");
    if (!silent) {
      showError(err.message);
      await animateOtpInvalid();
    }
  } finally {
    state.isJoining = false;
    els.joinSubmitBtn.disabled = false;
  }
}

// Join Modal manual submit fallback
els.joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = getOtpCode();
  if (code.length < 8) {
    showError('Enter all 8 characters of the room code.');
    els.otpBoxes.find((b) => !b.value)?.focus();
    return;
  }
  joinRoom(code);
});


// One-tap copy room secret pill
els.copySecretBtn?.addEventListener("click", async () => {
  if (!state.secret) return;
  const formatted = formatSecret(state.secret);
  await navigator.clipboard.writeText(formatted);
  saveActiveSession(state.secret);
  els.copySecretBtn.classList.add("is-copied");
  if (els.copySecretIcon) els.copySecretIcon.textContent = "✓";
  showToast(`Copied ${formatted} to clipboard`, "success", 1700);
  setTimeout(() => {
    els.copySecretBtn.classList.remove("is-copied");
    if (els.copySecretIcon) els.copySecretIcon.textContent = "⧉";
  }, 1500);
});

// Leave active room explicitly (clears reload recovery token)
els.leaveBtn.addEventListener('click', () => {
  const leftCode = els.activeSecret.textContent;
  state.secret = null;
  saveActiveSession(null);
  disconnectRoomSocket();
  els.activeSecret.textContent = '------';
  switchView('lobby-view');
  showToast(`Left room ${leftCode}`, 'info', 2000);
});

// 2-Tab Sidebar Navigation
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

// Initialize identity hint, server health, and silent 5-minute reload recovery
updateIdentityHint();
checkServerHealth();

const recentSecret = getValidActiveSession();
if (recentSecret) {
  els.activeSecret.textContent = formatSecret(recentSecret);
  switchView("room-view");
  document.documentElement.classList.remove("is-restoring");
  joinRoom(recentSecret, { silent: true });
}
