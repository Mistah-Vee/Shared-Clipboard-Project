// Client session state
const state = {
  secret: null,
  socket: null,
  nickname:
    localStorage.getItem("sc_nickname") ||
    `Guest-${Math.floor(100 + Math.random() * 900)}`,
  expiryHours: Number(localStorage.getItem("sc_expiry")) || 24,
};

// Cached DOM elements
const els = {
  serverStatus: document.getElementById("server-status"),
  errorBanner: document.getElementById("error-banner"),
  identityHint: document.getElementById("active-identity-hint"),
  navButtons: document.querySelectorAll(".nav-item"),
  views: document.querySelectorAll(".view-section"),
  createBtn: document.getElementById("create-room-btn"),
  joinForm: document.getElementById("join-form"),
  secretInput: document.getElementById("room-secret"),
  activeSecret: document.getElementById("active-secret"),
  leaveBtn: document.getElementById("leave-btn"),
  sendForm: document.getElementById("send-form"),
  textInput: document.getElementById("text-input"),
  fileInput: document.getElementById('file-input'),
  itemsList: document.getElementById("items-list"),
  prefNickname: document.getElementById("pref-nickname"),
  prefExpiry: document.getElementById("pref-expiry"),
  savePrefsBtn: document.getElementById("save-prefs-btn"),
};

// Helper: show or clear errors
function showError(msg) {
  if (!msg) {
    els.errorBanner.textContent = "";
    els.errorBanner.classList.add("is-hidden");
    return;
  }
  els.errorBanner.textContent = msg;
  els.errorBanner.classList.remove("is-hidden");
}

// Helper: switch active workspace view
function switchView(targetId) {
  showError("");
  els.views.forEach((v) => v.classList.toggle("is-hidden", v.id !== targetId));
  els.navButtons.forEach((btn) =>
    btn.classList.toggle("is-active", btn.dataset.target === targetId),
  );
}

// Sync preference inputs and identity hint
function syncPreferencesUI() {
  els.prefNickname.value = state.nickname;
  els.prefExpiry.value = String(state.expiryHours);
  els.identityHint.textContent = `Joining as ${state.nickname} (${state.expiryHours}h default)`;
}

// Check server health
fetch("/api/health")
  .then((res) => res.json())
  .then((data) => {
    els.serverStatus.textContent = `Server: ${data.status}`;
  })
  .catch(() => {
    els.serverStatus.textContent = "Server unreachable";
  });

// Navigation rail clicks
els.navButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.dataset.target === "room-view" && !state.secret) {
      showError("Create or join a room first before opening the Room tab.");
      return;
    }
    switchView(btn.dataset.target);
  });
});

// Save Settings preferences
els.savePrefsBtn.addEventListener("click", () => {
  const newName = els.prefNickname.value.trim();
  if (newName) {
    state.nickname = newName;
    localStorage.setItem("sc_nickname", newName);
  }
  state.expiryHours = Number(els.prefExpiry.value) || 24;
  localStorage.setItem("sc_expiry", String(state.expiryHours));
  syncPreferencesUI();
  switchView("lobby-view");
});

// Helper: format 8-char code as XXXX-XXXX
function formatSecret(code) {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

// Render a single shared text, image, or file card safely
   function renderItemCard(item) {
     const empty = els.itemsList.querySelector('.empty-state');
     if (empty) empty.remove();

     const card = document.createElement('article');
     card.className = 'item-card';

     const meta = document.createElement('div');
     meta.className = 'item-meta';

     const senderInfo = document.createElement('span');
     const timeStr = new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
     senderInfo.textContent = `${item.sender} • ${timeStr}`;

     const actionBtn = document.createElement(item.type === 'file' ? 'a' : 'button');
     actionBtn.className = 'btn btn-secondary copy-btn';

     if (item.type === 'file') {
       actionBtn.textContent = 'Download';
       actionBtn.href = item.content;
       actionBtn.download = item.fileName || 'shared-file';
     } else {
       actionBtn.type = 'button';
       actionBtn.textContent = 'Copy';
       actionBtn.addEventListener('click', async () => {
         await navigator.clipboard.writeText(item.content);
         actionBtn.textContent = 'Copied!';
         setTimeout(() => (actionBtn.textContent = 'Copy'), 1500);
       });
     }

     meta.append(senderInfo, actionBtn);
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

     els.itemsList.prepend(card);
   }

   // Connect WebSocket and subscribe to the active room
   function connectRoomSocket(secret) {
     if (state.socket) state.socket.close();
     els.itemsList.innerHTML = '<p class="empty-state">No items shared yet.</p>';
   
     const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
     const ws = new WebSocket(`${proto}//${location.host}`);
     state.socket = ws;
   
     ws.addEventListener('open', () => {
       els.serverStatus.textContent = 'Server: ok';
       ws.send(JSON.stringify({ type: 'join', secret }));
     });
   
     ws.addEventListener('message', (event) => {
       const data = JSON.parse(event.data);
       if (data.type === 'history') {
         els.itemsList.innerHTML = '';
         if (data.items.length === 0) {
           els.itemsList.innerHTML = '<p class="empty-state">No items shared yet.</p>';
         } else {
           data.items.forEach(renderItemCard);
         }
       } else if (data.type === 'item') {
         renderItemCard(data.item);
       } else if (data.type === 'expired') {
         state.secret = null;
         state.socket = null;
         els.activeSecret.textContent = '------';
         switchView('lobby-view');
         showError(data.message);
       } else if (data.type === 'error') {
         showError(data.message);
       }
     });
   
     ws.addEventListener('close', () => {
       if (state.secret === secret) {
         els.serverStatus.textContent = 'Reconnecting...';
         setTimeout(() => {
           if (state.secret === secret) connectRoomSocket(secret);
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
       content,
     }));
     els.textInput.value = '';
   });

   // Upload an image or file to the active room
      els.fileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file || !state.secret) return;
   
        if (file.size > 10 * 1024 * 1024) {
          showError('File is too large. Maximum allowed size is 10 MB.');
          els.fileInput.value = '';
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
          } finally {
            els.fileInput.value = '';
          }
        };
        reader.readAsDataURL(file);
      });

// Create a Room
els.createBtn.addEventListener("click", async () => {
  showError("");
  try {
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nickname: state.nickname,
        expiryHours: state.expiryHours,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not create room.");

    state.secret = data.secret;
    els.activeSecret.textContent = formatSecret(data.secret);
    connectRoomSocket(data.secret);
    switchView("room-view");
  } catch (err) {
    showError(err.message);
  }
});

// Shared helper to validate and enter a room
async function joinRoom(rawSecret) {
  const clean = rawSecret.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (clean.length !== 8) return;

  showError("");
  try {
    const res = await fetch("/api/rooms/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: clean, nickname: state.nickname }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Invalid or expired room code.");

    state.secret = data.secret;
    els.activeSecret.textContent = formatSecret(data.secret);
    els.secretInput.value = "";
    connectRoomSocket(data.secret);
    switchView("room-view");
  } catch (err) {
    showError(err.message);
  }
}

// Auto-format XXXX-XXXX and auto-check when 8 characters are entered
els.secretInput.addEventListener("input", (e) => {
  const raw = e.target.value
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 8);
  e.target.value = raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;

  if (raw.length === 8) {
    joinRoom(raw);
  } else {
    showError("");
  }
});

// Fallback if user presses Enter or clicks Join Room
els.joinForm.addEventListener("submit", (e) => {
  e.preventDefault();
  joinRoom(els.secretInput.value);
});

// Leave active room
els.leaveBtn.addEventListener('click', () => {
       if (state.socket) state.socket.close();
       state.socket = null;
       state.secret = null;
       els.activeSecret.textContent = '------';
       switchView('lobby-view');
     });

syncPreferencesUI();
