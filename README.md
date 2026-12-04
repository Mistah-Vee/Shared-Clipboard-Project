# 📋 Shared Clipboard

> **Share. Sync. Collaborate.** — Instant, zero-login cross-device clipboard rooms for sharing text, links, code snippets, images, and files in real time.

### ✨ Key Features

* **⚡ Instant Room Codes:** Create a temporary room with a single click (`XXXX-XXXX` format) or join from any phone or PC without creating an account.
* **🔄 Real-Time WebSocket Sync:** Text snippets, links, images, and attachments broadcast instantaneously across all connected devices.
* **✏️ Per-Device Ownership:** Edit or delete your own shared items inline while keeping other participants' items read-only.
* **📎 Drag-and-Drop File & Image Sharing:** Upload images (with live inline previews) or documents up to `10 MB` via button or drag-and-drop.
* **⏳ Configurable Auto-Expiry & Disk Persistence:** Set custom room lifespans (1 hour to 7 days) with automatic cleanup and disk persistence across restarts.
* **📱 Responsive Desktop & Mobile Workspace:** Clean dark workspace with a desktop sidebar and mobile bottom navigation bar.

### 🛠️ Tech Stack

* **Backend:** Node.js, TypeScript, Express 5, `ws` (WebSockets)
* **Frontend:** Vanilla HTML5, CSS3 (Responsive Grid/Flexbox), Modular JavaScript
* **Storage:** JSON disk persistence with automatic expired-room purging

### 🚀 Local Development

```bash
# 1. Install dependencies
npm install

# 2. Start development server with live reload
npm run dev

# 3. Open in your browser
# http://localhost:3000
