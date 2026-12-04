import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  createRoom,
  getActiveRoom,
  addItemToRoom,
  editItemInRoom,
  deleteItemFromRoom,
  purgeExpiredRooms,
} from './roomStore';

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(process.cwd(), 'public')));

// Health check endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

// Create a new room
app.post('/api/rooms', (req: Request, res: Response) => {
  const { nickname, expiryHours } = req.body || {};
  const room = createRoom(String(nickname || 'Guest'), Number(expiryHours) || 24);
  res.status(201).json({
    secret: room.secret,
    expiresAt: room.expiresAt,
  });
});

// Join an existing room
app.post('/api/rooms/join', (req: Request, res: Response) => {
  const secret = String(req.body?.secret || '');
  const room = getActiveRoom(secret);

  if (!room) {
    res.status(404).json({ error: 'Room not found or has expired.' });
    return;
  }

  res.json({
    secret: room.secret,
    expiresAt: room.expiresAt,
  });
});

// Upload a file or image and broadcast it to the active room
app.post('/api/rooms/:secret/files', (req: Request, res: Response) => {
  const secret = String(req.params.secret || '');
  const { sender, senderId, fileName, mimeType, fileSize, dataUrl } = req.body || {};

  if (!fileName || !dataUrl || typeof dataUrl !== 'string') {
    res.status(400).json({ error: 'Invalid file payload.' });
    return;
  }

  const item = addItemToRoom(
    secret,
    String(sender || 'Guest'),
    String(senderId || ''),
    dataUrl,
    'file',
    {
      fileName: String(fileName),
      mimeType: String(mimeType || 'application/octet-stream'),
      fileSize: Number(fileSize) || 0,
    }
  );

  if (!item) {
    res.status(404).json({ error: 'Room not found or has expired.' });
    return;
  }

  const normalizedSecret = secret.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const payload = JSON.stringify({ type: 'item', item });
  roomClients.get(normalizedSecret)?.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  });

  res.status(201).json({ item });
});

// Track active WebSocket connections per room secret
const wss = new WebSocketServer({ server });
const roomClients = new Map<string, Set<WebSocket>>();

wss.on('connection', (ws: WebSocket) => {
  let joinedSecret: string | null = null;

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());

      // Subscribe socket to a valid active room
      if (msg.type === 'join') {
        const room = getActiveRoom(String(msg.secret || ''));
        if (!room) {
          ws.send(JSON.stringify({ type: 'error', message: 'Room not found or expired.' }));
          return;
        }
        joinedSecret = room.secret;
        if (!roomClients.has(joinedSecret)) {
          roomClients.set(joinedSecret, new Set());
        }
        roomClients.get(joinedSecret)!.add(ws);
        ws.send(JSON.stringify({ type: 'history', items: room.items }));
        return;
      }

      // Broadcast a new shared item to everyone in the room
      if (msg.type === 'share' && joinedSecret) {
        const content = String(msg.content || '').trim();
        const sender = String(msg.sender || 'Guest').trim();
        const senderId = String(msg.senderId || '').trim();
        if (!content || !senderId) return;

        const item = addItemToRoom(joinedSecret, sender, senderId, content, 'text');
        if (!item) {
          ws.send(JSON.stringify({ type: 'error', message: 'Room has expired.' }));
          return;
        }

        const payload = JSON.stringify({ type: 'item', item });
        roomClients.get(joinedSecret)?.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(payload);
          }
        });
      }

      // Edit an existing text item owned by this sender
      if (msg.type === 'edit' && joinedSecret) {
        const itemId = String(msg.itemId || '').trim();
        const senderId = String(msg.senderId || '').trim();
        const content = String(msg.content || '').trim();
        if (!itemId || !senderId || !content) return;

        const updated = editItemInRoom(joinedSecret, itemId, senderId, content);
        if (!updated) {
          ws.send(JSON.stringify({ type: 'error', message: 'Unable to edit item.' }));
          return;
        }

        const payload = JSON.stringify({ type: 'item_updated', item: updated });
        roomClients.get(joinedSecret)?.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(payload);
          }
        });
      }

      // Delete an existing item owned by this sender
      if (msg.type === 'delete' && joinedSecret) {
        const itemId = String(msg.itemId || '').trim();
        const senderId = String(msg.senderId || '').trim();
        if (!itemId || !senderId) return;

        const deleted = deleteItemFromRoom(joinedSecret, itemId, senderId);
        if (!deleted) {
          ws.send(JSON.stringify({ type: 'error', message: 'Unable to delete item.' }));
          return;
        }

        const payload = JSON.stringify({ type: 'item_deleted', itemId });
        roomClients.get(joinedSecret)?.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(payload);
          }
        });
      }
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid message format.' }));
    }
  });

  ws.on('close', () => {
    if (joinedSecret && roomClients.has(joinedSecret)) {
      roomClients.get(joinedSecret)!.delete(ws);
      if (roomClients.get(joinedSecret)!.size === 0) {
        roomClients.delete(joinedSecret);
      }
    }
  });
});

// Sweep expired rooms every 30 seconds and notify active clients
setInterval(() => {
  const expiredSecrets = purgeExpiredRooms();
  for (const secret of expiredSecrets) {
    const clients = roomClients.get(secret);
    if (!clients) continue;

    const notice = JSON.stringify({ type: 'expired', message: 'This room has expired.' });
    clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(notice);
        client.close();
      }
    });
    roomClients.delete(secret);
  }
}, 30_000);

// Return JSON errors instead of HTML when payloads exceed limits
app.use((err: { type?: string }, _req: Request, res: Response, next: () => void) => {
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: 'File exceeds the 10 MB upload limit.' });
    return;
  }
  next();
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});