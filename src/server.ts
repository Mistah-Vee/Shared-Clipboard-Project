import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { createRoom, getActiveRoom, addItemToRoom, purgeExpiredRooms } from './roomStore';

const app = express();
const server = http.createServer(app);
const PORT = Number(process.env.PORT) || 3000;

app.use(express.static(path.join(__dirname, '..', 'public')));
// app.use(express.json());
app.use(express.json({ limit: '15mb' }));

   // Create a new temporary room
   app.post('/api/rooms', (req: Request, res: Response) => {
     const creatorName = String(req.body?.nickname || 'Guest').trim() || 'Guest';
     const expiryHours = Number(req.body?.expiryHours) || 24;
     const room = createRoom(creatorName, expiryHours);

     res.status(201).json({
       secret: room.secret,
       expiresAt: room.expiresAt,
       items: room.items,
     });
   });
   // Upload a file or image and broadcast it to the active room
      app.post('/api/rooms/:secret/files', (req: Request, res: Response) => {
        const secret = String(req.params.secret || '');
        const { sender, fileName, mimeType, fileSize, dataUrl } = req.body || {};
   
        if (!fileName || !dataUrl || typeof dataUrl !== 'string') {
          res.status(400).json({ error: 'Invalid file payload.' });
          return;
        }
   
        const item = addItemToRoom(secret, String(sender || 'Guest'), dataUrl, 'file', {
          fileName: String(fileName),
          mimeType: String(mimeType || 'application/octet-stream'),
          fileSize: Number(fileSize) || 0,
        });
   
        if (!item) {
          res.status(404).json({ error: 'Room not found or has expired.' });
          return;
        }
   
        const payload = JSON.stringify({ type: 'item', item });
        roomClients.get(secret.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())?.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(payload);
          }
        });
   
        res.status(201).json({ item });
      });
 
   // Validate secret and join an existing room
   app.post('/api/rooms/join', (req: Request, res: Response) => {
     const secret = String(req.body?.secret || '').trim();
     const nickname = String(req.body?.nickname || '').trim();

     if (!secret || !nickname) {
       res.status(400).json({ error: 'Room secret and nickname are required.' });
       return;
     }

     const room = getActiveRoom(secret);
     if (!room) {
       res.status(404).json({ error: 'Room not found or has expired.' });
       return;
     }

     res.json({
       secret: room.secret,
       expiresAt: room.expiresAt,
       items: room.items,
     });
   });

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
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
        if (!content) return;

        const item = addItemToRoom(joinedSecret, sender, content, 'text');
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