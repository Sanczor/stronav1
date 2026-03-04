/**
 * /api/ads/[id].js
 * DELETE → usuwa ogłoszenie po id i rozsyła event przez Pusher
 *
 * Uwaga: Vercel nie ma sesji ani autentykacji — usuwać może każdy znający id.
 * W wersji produkcyjnej należy dodać token autoryzacyjny.
 */

import { Redis } from '@upstash/redis';
import Pusher from 'pusher';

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

const ADS_KEY = 'br:ads';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  if (req.method !== 'DELETE') {
    return res.status(405).json({ error: 'Metoda nieobsługiwana.' });
  }

  const { id } = req.query;

  if (!id || typeof id !== 'string') {
    return res.status(400).json({ error: 'Brak id ogłoszenia.' });
  }

  try {
    await redis.del(`br:ad:${id}`);
    await redis.zrem(ADS_KEY, id);
    await pusher.trigger('party-finder', 'ad-deleted', { adId: id });
    return res.status(200).json({ deleted: id });
  } catch (err) {
    console.error('[DELETE /api/ads/[id]]', err);
    return res.status(500).json({ error: 'Błąd serwera.' });
  }
}
