import crypto from 'crypto';

// Extensible item model ready for future file/image support
export type ItemType = 'text' | 'file';

export interface SharedItem {
  id: string;
  type: ItemType;
  sender: string;
  content: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  createdAt: string;
}

export interface Room {
  secret: string;
  creatorName: string;
  createdAt: number;
  expiresAt: number;
  items: SharedItem[];
}

const MAX_EXPIRY_HOURS = 168; // 7 days max per SRS
const rooms = new Map<string, Room>();

// Generate an easy-to-share 8-character uppercase secret
function generateSecret(): string {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

export function createRoom(creatorName: string, expiryHours: number): Room {
  const safeHours = Math.min(Math.max(Number(expiryHours) || 24, 1), MAX_EXPIRY_HOURS);
  const now = Date.now();
  let secret = generateSecret();

  while (rooms.has(secret)) {
    secret = generateSecret();
  }

  const room: Room = {
    secret,
    creatorName: creatorName.trim(),
    createdAt: now,
    expiresAt: now + safeHours * 60 * 60 * 1000,
    items: [],
  };

  rooms.set(secret, room);
  return room;
}

// Returns the active room or null if invalid/expired
export function getActiveRoom(secret: string): Room | null {
  const normalized = secret.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const room = rooms.get(normalized);

  if (!room) return null;

  if (Date.now() >= room.expiresAt) {
    rooms.delete(normalized);
    return null;
  }

  return room;
}

// Append a new shared text or file item to an active room
export function addItemToRoom(
  secret: string,
  sender: string,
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
    content,
    ...(fileMeta ? fileMeta : {}),
    createdAt: new Date().toISOString(),
  };

  room.items.push(item);
  return item;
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

  return expired;
}