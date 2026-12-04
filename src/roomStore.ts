import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type ItemType = 'text' | 'file';

export interface SharedItem {
  id: string;
  type: ItemType;
  sender: string;
  senderId: string;
  content: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  edited?: boolean;
  createdAt: string;
}

export interface Room {
  secret: string;
  createdBy: string;
  createdAt: number;
  expiresAt: number;
  items: SharedItem[];
}

const rooms = new Map<string, Room>();
const DATA_FILE = path.join(process.cwd(), 'data', 'rooms.json');

// Persist active rooms to disk so server restarts don't wipe sessions
function saveRoomsToDisk(): void {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(Array.from(rooms.entries())), 'utf-8');
}

// Restore non-expired rooms on server startup
function loadRoomsFromDisk(): void {
  if (!fs.existsSync(DATA_FILE)) return;
  try {
    const entries: [string, Room][] = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    const now = Date.now();
    for (const [secret, room] of entries) {
      if (now < room.expiresAt) rooms.set(secret, room);
    }
  } catch {
    // Ignore corrupted cache file on startup
  }
}

loadRoomsFromDisk();

// Generate a random 8-character uppercase hex secret
function generateSecret(): string {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

// Create a new active room with a bounded expiry (1h to 7d)
export function createRoom(nickname: string, expiryHours: number): Room {
  const safeHours = Math.min(Math.max(expiryHours || 24, 1), 168);
  let secret = generateSecret();
  while (rooms.has(secret)) {
    secret = generateSecret();
  }

  const now = Date.now();
  const room: Room = {
    secret,
    createdBy: nickname.trim() || 'Guest',
    createdAt: now,
    expiresAt: now + safeHours * 60 * 60 * 1000,
    items: [],
  };

  rooms.set(secret, room);
  saveRoomsToDisk();
  return room;
}

// Returns the active room or null if invalid/expired
export function getActiveRoom(secret: string): Room | null {
  const normalized = secret.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const room = rooms.get(normalized);

  if (!room) return null;

  if (Date.now() >= room.expiresAt) {
    rooms.delete(normalized);
    saveRoomsToDisk();
    return null;
  }

  return room;
}

// Append a new shared text or file item to an active room
export function addItemToRoom(
  secret: string,
  sender: string,
  senderId: string,
  content: string,
  type: ItemType = 'text',
  fileMeta?: { fileName: string; mimeType: string; fileSize: number }
): SharedItem | null {
  const room = getActiveRoom(secret);
  if (!room) return null;

  const item: SharedItem = {
    id: crypto.randomBytes(8).toString('hex'),
    type,
    sender: sender.trim() || 'Guest',
    senderId: senderId.trim(),
    content,
    ...(fileMeta ? fileMeta : {}),
    createdAt: new Date().toISOString(),
  };

  room.items.push(item);
  saveRoomsToDisk();
  return item;
}

// Edit a text item if requested by its original sender
export function editItemInRoom(
  secret: string,
  itemId: string,
  senderId: string,
  newContent: string
): SharedItem | null {
  const room = getActiveRoom(secret);
  if (!room) return null;

  const item = room.items.find((i) => i.id === itemId);
  if (!item || item.type !== 'text' || item.senderId !== senderId) return null;

  item.content = newContent;
  item.edited = true;
  saveRoomsToDisk();
  return item;
}

// Delete an item if requested by its original sender
export function deleteItemFromRoom(
  secret: string,
  itemId: string,
  senderId: string
): boolean {
  const room = getActiveRoom(secret);
  if (!room) return false;

  const idx = room.items.findIndex((i) => i.id === itemId);
  if (idx === -1 || room.items[idx].senderId !== senderId) return false;

  room.items.splice(idx, 1);
  saveRoomsToDisk();
  return true;
}

// Remove expired rooms and return their secrets
export function purgeExpiredRooms(): string[] {
  const now = Date.now();
  const expired: string[] = [];

  for (const [secret, room] of rooms.entries()) {
    if (now >= room.expiresAt) {
      rooms.delete(secret);
      expired.push(secret);
    }
  }

  if (expired.length > 0) saveRoomsToDisk();
  return expired;
}