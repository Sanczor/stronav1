/**
 * Broken Ranks Party Finder — Server
 * Node.js + WebSocket (ws library) + HTTP static file server
 *
 * Start: node server.js
 * Default port: 3000 (override with PORT env var)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { v4: uuidv4 } = require('uuid');

const PORT = process.env.PORT || 3000;

// ─── IN-MEMORY STATE ───────────────────────────────────────────────────────────
// ads: Map<adId, adObject>
// chats: Map<chatId, { adId, authorSocketId, joinerSocketId, messages[] }>
// sockets: Map<socketId, ws>

const ads = new Map();
const chats = new Map();
const sockets = new Map();

// ─── HTTP SERVER ───────────────────────────────────────────────────────────────
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.ico':  'image/x-icon',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.svg':  'image/svg+xml',
};

const httpServer = http.createServer((req, res) => {
  let filePath = path.join(__dirname, 'public',
    req.url === '/' ? 'index.html' : req.url
  );

  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'text/plain';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});

// ─── WEBSOCKET SERVER ──────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server: httpServer });

function send(ws, payload) {
  if (ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(payload, excludeSocketId = null) {
  sockets.forEach((ws, id) => {
    if (id !== excludeSocketId) send(ws, payload);
  });
}

function broadcastAll(payload) {
  sockets.forEach((ws) => send(ws, payload));
}

wss.on('connection', (ws) => {
  const socketId = uuidv4();
  sockets.set(socketId, ws);
  console.log(`[+] Client connected: ${socketId} | Total: ${sockets.size}`);

  // Send initial state: all current ads
  send(ws, {
    type: 'INIT',
    socketId,
    ads: Array.from(ads.values()),
    onlineCount: sockets.size,
  });

  // Notify everyone of new online count
  broadcastAll({ type: 'ONLINE_COUNT', count: sockets.size });

  // ── MESSAGE HANDLER ──
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      // ── POST NEW AD ──────────────────────────────────────────────────────
      case 'POST_AD': {
        const ad = {
          id: uuidv4(),
          authorSocketId: socketId,
          nick: sanitize(msg.nick, 32),
          server: sanitize(msg.server, 32),
          power: Number(msg.power) || null,
          boss: sanitize(msg.boss, 64),
          charClass: sanitize(msg.charClass, 32),
          difficulty: sanitize(msg.difficulty, 32),
          slots: sanitize(msg.slots, 32),
          note: sanitize(msg.note, 200),
          createdAt: Date.now(),
        };
        ads.set(ad.id, ad);
        console.log(`[AD] Posted by ${ad.nick} — ${ad.boss} on ${ad.server}`);
        broadcastAll({ type: 'AD_POSTED', ad });
        break;
      }

      // ── DELETE AD ────────────────────────────────────────────────────────
      case 'DELETE_AD': {
        const ad = ads.get(msg.adId);
        if (!ad) break;
        if (ad.authorSocketId !== socketId) {
          send(ws, { type: 'ERROR', message: 'Nie możesz usunąć cudzego ogłoszenia.' });
          break;
        }
        ads.delete(msg.adId);
        // Close related chats
        chats.forEach((chat, chatId) => {
          if (chat.adId === msg.adId) {
            const authorWs = sockets.get(chat.authorSocketId);
            const joinerWs = sockets.get(chat.joinerSocketId);
            const closeMsg = { type: 'CHAT_CLOSED', chatId, reason: 'Ogłoszenie zostało usunięte.' };
            send(authorWs, closeMsg);
            send(joinerWs, closeMsg);
            chats.delete(chatId);
          }
        });
        broadcastAll({ type: 'AD_DELETED', adId: msg.adId });
        break;
      }

      // ── JOIN REQUEST ─────────────────────────────────────────────────────
      case 'JOIN_REQUEST': {
        const ad = ads.get(msg.adId);
        if (!ad) {
          send(ws, { type: 'ERROR', message: 'Ogłoszenie już nie istnieje.' });
          break;
        }
        if (ad.authorSocketId === socketId) {
          send(ws, { type: 'ERROR', message: 'Nie możesz dołączyć do własnego ogłoszenia.' });
          break;
        }

        // Check if chat already exists between these two for this ad
        let existingChat = null;
        chats.forEach((c) => {
          if (c.adId === msg.adId && c.joinerSocketId === socketId) existingChat = c;
        });
        if (existingChat) {
          send(ws, { type: 'CHAT_OPENED', chat: existingChat, isNew: false });
          break;
        }

        const chatId = uuidv4();
        const joinerNick = sanitize(msg.joinerNick, 32) || 'Nieznajomy';
        const chat = {
          id: chatId,
          adId: msg.adId,
          adBoss: ad.boss,
          adNick: ad.nick,
          joinerNick,
          authorSocketId: ad.authorSocketId,
          joinerSocketId: socketId,
          messages: [],
        };
        chats.set(chatId, chat);

        console.log(`[CHAT] ${joinerNick} wants to join ${ad.nick}'s group (${ad.boss})`);

        // Open chat for joiner
        send(ws, { type: 'CHAT_OPENED', chat, isNew: true });

        // Notify author
        const authorWs = sockets.get(ad.authorSocketId);
        send(authorWs, {
          type: 'JOIN_NOTIFICATION',
          chatId,
          adId: msg.adId,
          joinerNick,
          adBoss: ad.boss,
          chat,
        });
        break;
      }

      // ── CHAT MESSAGE ─────────────────────────────────────────────────────
      case 'CHAT_MESSAGE': {
        const chat = chats.get(msg.chatId);
        if (!chat) break;
        // verify sender is part of chat
        if (chat.authorSocketId !== socketId && chat.joinerSocketId !== socketId) break;

        const isAuthor = chat.authorSocketId === socketId;
        const senderNick = sanitize(msg.nick, 32);
        const msgObj = {
          id: uuidv4(),
          chatId: msg.chatId,
          senderNick,
          isAuthor,
          text: sanitize(msg.text, 500),
          time: Date.now(),
        };
        chat.messages.push(msgObj);

        // Send to both participants
        const authorWs = sockets.get(chat.authorSocketId);
        const joinerWs = sockets.get(chat.joinerSocketId);
        const envelope = { type: 'CHAT_MESSAGE', message: msgObj };
        send(authorWs, envelope);
        send(joinerWs, envelope);
        break;
      }

      // ── CLOSE CHAT ───────────────────────────────────────────────────────
      case 'CLOSE_CHAT': {
        const chat = chats.get(msg.chatId);
        if (!chat) break;
        if (chat.authorSocketId !== socketId && chat.joinerSocketId !== socketId) break;
        const otherSocketId = chat.authorSocketId === socketId
          ? chat.joinerSocketId : chat.authorSocketId;
        const otherWs = sockets.get(otherSocketId);
        send(otherWs, { type: 'CHAT_CLOSED', chatId: msg.chatId, reason: 'Rozmówca zamknął czat.' });
        chats.delete(msg.chatId);
        break;
      }

      default:
        break;
    }
  });

  // ── DISCONNECT ──
  ws.on('close', () => {
    sockets.delete(socketId);
    console.log(`[-] Client disconnected: ${socketId} | Total: ${sockets.size}`);
    broadcastAll({ type: 'ONLINE_COUNT', count: sockets.size });
    // Note: ads persist after disconnect intentionally so players can reconnect
  });

  ws.on('error', (err) => {
    console.error(`[WS ERROR] ${socketId}:`, err.message);
  });
});

// ─── HELPERS ──────────────────────────────────────────────────────────────────
function sanitize(val, maxLen = 256) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .slice(0, maxLen)
    .trim();
}

// ─── START ────────────────────────────────────────────────────────────────────
httpServer.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════════════════╗
║   Broken Ranks Party Finder — Server Running     ║
║   http://localhost:${PORT}                          ║
╚══════════════════════════════════════════════════╝
  `);
});
