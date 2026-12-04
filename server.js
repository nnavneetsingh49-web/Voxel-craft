const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const SAVE_FILE = path.join(__dirname, 'world_blocks.json');

let rooms = {};
try {
  if (fs.existsSync(SAVE_FILE)) rooms = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
} catch (e) { rooms = {}; }

function saveRoomsSoon() {
  clearTimeout(saveRoomsSoon._t);
  saveRoomsSoon._t = setTimeout(() => {
    try { fs.writeFileSync(SAVE_FILE, JSON.stringify(rooms)); } catch (e) {}
  }, 2000);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8'
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const fileMap = {
    '/': 'index.html',
    '/index.html': 'index.html',
    '/manifest.json': 'manifest.json',
    '/sw.js': 'sw.js',
    '/privacy-policy.html': 'privacy-policy.html'
  };
  const target = fileMap[urlPath] || 'index.html';
  const ext = path.extname(target);
  fs.readFile(path.join(__dirname, target), (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  ws.roomCode = null;
  ws.username = null;
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    if (msg.type === 'join') {
      ws.roomCode = String(msg.code || 'PUBLIC');
      ws.username = String(msg.user || 'Player');
      if (!rooms[ws.roomCode]) rooms[ws.roomCode] = [];
      if (rooms[ws.roomCode].length > 0) {
        ws.send(JSON.stringify({ type: 'sync_blocks', blocks: rooms[ws.roomCode], user: '__server__' }));
      }
      return;
    }
    if (!ws.roomCode) return;
    if (msg.type === 'block') {
      if (!rooms[ws.roomCode]) rooms[ws.roomCode] = [];
      rooms[ws.roomCode].push({ dim: msg.dim, x: msg.x, y: msg.y, z: msg.z, id: msg.id });
      if (rooms[ws.roomCode].length > 20000) rooms[ws.roomCode].shift();
      saveRoomsSoon();
    }
    const payload = JSON.stringify(msg);
    wss.clients.forEach((client) => {
      if (client !== ws && client.readyState === 1 && client.roomCode === ws.roomCode) {
        client.send(payload);
      }
    });
  });
  ws.on('close', () => {
    if (ws.roomCode && ws.username) {
      const leaveMsg = JSON.stringify({ type: 'leave', user: ws.username });
      wss.clients.forEach((client) => {
        if (client !== ws && client.readyState === 1 && client.roomCode === ws.roomCode) client.send(leaveMsg);
      });
    }
  });
});

server.listen(PORT, () => console.log('VoxelCraft running on port', PORT));
