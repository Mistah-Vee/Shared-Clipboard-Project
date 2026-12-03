import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';

const app = express();
const server = http.createServer(app);
const PORT = Number(process.env.PORT) || 3000;

app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});