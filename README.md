# 📋 Shared Clipboard

**Share. Sync. Collaborate.**

A lightweight, real-time clipboard sharing application that lets you transfer text, links, code snippets, images, and files between devices through temporary rooms — without accounts, installations, or being on the same local network.

🌐 **Live Application:** [Shared Clipboard](https://shared-clipboard-6j6x.onrender.com/)

---

## ✨ Features

- **Instant Room Creation** — Create temporary sharing rooms with unique 8-character access codes (`XXXX-XXXX`).
- **Zero-Login Access** — Join rooms from any device using a room code. No registration required.
- **Real-Time Synchronization** — Changes and shared content are broadcast instantly across connected devices using WebSockets.
- **Text & Code Sharing** — Share plain text, links, notes, and code snippets between devices.
- **File & Image Sharing** — Upload images and documents up to `10 MB`, with inline image previews and downloadable attachments.
- **Per-Device Ownership** — Edit or delete your own shared items while other participants' content remains read-only.
- **Automatic Room Expiry** — Configure room lifespans from 1 hour up to 7 days, with automatic cleanup of expired rooms.
- **Persistent Storage** — Room data survives server restarts through disk-based JSON persistence.
- **Responsive Interface** — Designed for desktop and mobile, with a desktop sidebar and mobile bottom navigation.

## 🚀 Getting Started

### Using the Live Application

1. Open [Shared Clipboard](https://shared-clipboard-6j6x.onrender.com/) on your computer or mobile device.
2. Optionally, open **Settings** to configure your display nickname and default room expiry.
3. Select **Create Room** to generate a unique room access code.
4. On another device, open the application and enter the same room code under **Join Room**.
5. Start sharing content. Updates will appear across connected devices in real time.

> **Note:** The application is hosted on Render's free tier. If the server has been inactive, its first request may take approximately 30 seconds while the service wakes up.

### Running Locally

**Prerequisites**
- [Node.js](https://nodejs.org/) 
- npm (included with Node.js)

**Installation**

```bash
# Clone the repository
git clone <repository-url>

# Navigate into the project directory
cd shared-clipboard

# Install dependencies
npm install
```

**Start the development server**

```bash
npm run dev
```

Open your browser and navigate to:

```text
http://localhost:3000
```

## 🛠️ Technology Stack

| Component | Technologies |
|---|---|
| Backend | Node.js, TypeScript, Express 5 |
| Real-Time Communication | WebSockets (`ws`) |
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Layout & Responsiveness | CSS Grid, Flexbox, Media Queries |
| Storage | JSON-based disk persistence |
| Deployment | Render |

## 📱 Designed for Multiple Devices

Shared Clipboard is built around a simple idea: sharing content between devices should be effortless.

Whether you're transferring a code snippet from your phone to your computer, sharing a link with a colleague, or collaborating during a troubleshooting session, a temporary room provides a common space to exchange information.

## 🔒 Room-Based Sharing

- Rooms are accessed through unique secret codes.
- Participants do not need personal accounts.
- Shared content is available to connected room participants.
- Rooms automatically expire according to their configured lifespan.

## 📌 Project Status

**Live and deployed.**

The application is currently available for use through the hosted version. Development and improvements may continue as the project evolves.

---

*Built to make sharing between devices simpler.*
