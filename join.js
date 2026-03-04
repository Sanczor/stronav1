/**
 * /api/join.js
 * POST { adId, adAuthorPusherSocketId, joinerNick, adBoss, adNick }
 *
 * Triggeruje event "join-request" na private channel autora ogłoszenia,
 * umożliwiając otwarcie czatu między dwoma graczami.
 */

import Pusher from 'pusher';
import { randomUUID } from 'crypto';

const pusher = new Pusher({
  appId:   process.env.PUSHER_APP_ID,
  key:     process.env.PUSHER_KEY,
  secret:  process.env.PUSHER_SECRET,
  cluster: process.env.PUSHER_CLUSTER,
  useTLS:  true,
});

function sanitize(val, max = 256) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/</g, '&lt;').replace(/>/g, '&gt;').slice(0, max).trim();
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')    return res.status(405).json({ error: 'Method not allowed' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Bad JSON' }); }
  }

  const {
    adId,
    adAuthorSocketId, // Pusher socket_id autora ogłoszenia
    joinerNick,
    joinerSocketId,
    adBoss,
    adNick,
  } = body || {};

  if (!adId || !adAuthorSocketId || !joinerNick || !joinerSocketId) {
    return res.status(400).json({ error: 'Brak wymaganych pól.' });
  }

  // Unikalne id czatu — deterministyczne z obu socket_id
  const chatId = randomUUID();

  // Nazwa private channel dla czatu między tymi dwoma graczami
  // Każdy z nich będzie mógł subskrybować ten kanał po autoryzacji
  const chatChannel = `private-chat-${chatId}`;

  const payload = {
    chatId,
    chatChannel,
    adId:       sanitize(adId, 64),
    adBoss:     sanitize(adBoss, 64),
    adNick:     sanitize(adNick, 32),
    joinerNick: sanitize(joinerNick, 32),
    joinerSocketId,
  };

  try {
    // Wyślij powiadomienie do kanału autora ogłoszenia
    // Używamy "client-" prefix żeby triggerować z serwera na private channel
    await pusher.trigger(`private-user-${adAuthorSocketId}`, 'join-request', payload);

    return res.status(200).json({ chatId, chatChannel });
  } catch (err) {
    console.error('[POST /api/join]', err);
    return res.status(500).json({ error: 'Błąd serwera.' });
  }
}
