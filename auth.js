/**
 * /api/pusher/auth.js
 * Autoryzacja Pusher dla private channels (czaty 1:1)
 * POST { socket_id, channel_name, nick }
 */

import Pusher from 'pusher';

const pusher = new Pusher({
  appId:   process.env.PUSHER_APP_ID,
  key:     process.env.PUSHER_KEY,
  secret:  process.env.PUSHER_SECRET,
  cluster: process.env.PUSHER_CLUSTER,
  useTLS:  true,
});

export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')    return res.status(405).json({ error: 'Method not allowed' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Bad JSON' }); }
  }

  // Obsługa form-encoded (Pusher domyślnie wysyła x-www-form-urlencoded)
  const socketId     = body.socket_id     || '';
  const channelName  = body.channel_name  || '';
  const nick         = body.nick ? String(body.nick).slice(0, 32) : 'Anonimowy';

  if (!socketId || !channelName) {
    return res.status(400).json({ error: 'Brak socket_id lub channel_name.' });
  }

  // Zezwól tylko na private-chat-* channels
  if (!channelName.startsWith('private-chat-')) {
    return res.status(403).json({ error: 'Niedozwolony kanał.' });
  }

  try {
    const userData = { user_id: socketId, user_info: { nick } };
    const auth = pusher.authorizeChannel(socketId, channelName, userData);
    return res.status(200).json(auth);
  } catch (err) {
    console.error('[/api/pusher/auth]', err);
    return res.status(500).json({ error: 'Błąd autoryzacji.' });
  }
}
