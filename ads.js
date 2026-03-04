/**
 * /api/ads.js
 * GET  → zwraca listę wszystkich aktywnych ogłoszeń
 * POST → tworzy nowe ogłoszenie i rozsyła event przez Pusher
 */

import { Redis } from '@upstash/redis';
import Pusher from 'pusher';
import { randomUUID } from 'crypto';

const redis = new Redis({
  url:   process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const pusher = new Pusher({
  appId:   process.env.PUSHER_APP_ID,
  key:     process.env.PUSHER_KEY,
  secret:  process.env.PUSHER_SECRET,
  cluster: process.env.PUSHER_CLUSTER,
  useTLS:  true,
});

const ADS_KEY    = 'br:ads';
const AD_TTL_SEC = 60 * 60 * 6; // ogłoszenia wygasają po 6 godzinach

function sanitize(val, max = 256) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .slice(0, max)
    .trim();
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // ── GET: zwróć listę ogłoszeń ──────────────────────────────────────────────
  if (req.method === 'GET') {
    try {
      // Pobierz wszystkie klucze ogłoszeń z sorted set (score = timestamp)
      const adIds = await redis.zrange(ADS_KEY, 0, -1, { rev: true });

      if (!adIds || adIds.length === 0) {
        return res.status(200).json({ ads: [] });
      }

      // Pobierz dane każdego ogłoszenia
      const pipeline = redis.pipeline();
      adIds.forEach(id => pipeline.get(`br:ad:${id}`));
      const results = await pipeline.exec();

      const ads = results
        .map(r => {
          try { return typeof r === 'string' ? JSON.parse(r) : r; }
          catch { return null; }
        })
        .filter(Boolean);

      return res.status(200).json({ ads });
    } catch (err) {
      console.error('[GET /api/ads]', err);
      return res.status(500).json({ error: 'Błąd serwera.' });
    }
  }

  // ── POST: utwórz ogłoszenie ────────────────────────────────────────────────
  if (req.method === 'POST') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Nieprawidłowy JSON.' }); }
      }

      const { nick, server, power, boss, charClass, difficulty, slots, note } = body || {};

      if (!nick || !server || !boss) {
        return res.status(400).json({ error: 'Wymagane pola: nick, server, boss.' });
      }

      const ad = {
        id:         randomUUID(),
        nick:       sanitize(nick, 32),
        server:     sanitize(server, 32),
        power:      Number(power) || null,
        boss:       sanitize(boss, 64),
        charClass:  sanitize(charClass, 32),
        difficulty: sanitize(difficulty, 32),
        slots:      sanitize(slots, 32),
        note:       sanitize(note, 200),
        createdAt:  Date.now(),
      };

      // Zapisz w Redis z TTL
      await redis.set(`br:ad:${ad.id}`, JSON.stringify(ad), { ex: AD_TTL_SEC });
      // Dodaj do sorted set (score = timestamp dla sortowania)
      await redis.zadd(ADS_KEY, { score: ad.createdAt, member: ad.id });
      // Ustaw TTL na sorted set (odnów)
      await redis.expire(ADS_KEY, AD_TTL_SEC * 2);

      // Roześlij event przez Pusher
      await pusher.trigger('party-finder', 'ad-posted', ad);

      return res.status(201).json({ ad });
    } catch (err) {
      console.error('[POST /api/ads]', err);
      return res.status(500).json({ error: 'Błąd serwera.' });
    }
  }

  return res.status(405).json({ error: 'Metoda nieobsługiwana.' });
}
