# ⚔ Broken Ranks Party Finder — Wdrożenie na Vercel

Wyszukiwarka drużyn z real-time synchronizacją przez **Pusher Channels** i trwałym
przechowywaniem danych w **Upstash Redis**.

---

## Dlaczego Pusher + Upstash, a nie natywny WebSocket?

> **Vercel Serverless Functions nie obsługują WebSocket.**
> Funkcje serverless są bezstanowe i kończą się po obsłużeniu żądania HTTP —
> nie mogą utrzymywać trwałego połączenia.

| Warstwa | Technologia | Plan darmowy |
|---------|------------|-------------|
| Real-time (pub/sub) | **Pusher Channels** | 200 połączeń / 200k wiadomości dziennie |
| Baza danych | **Upstash Redis** | 10k żądań dziennie, 256 MB |
| Hosting frontendu + API | **Vercel** | darmowy Hobby plan |

---

## Struktura projektu

```
br-party-finder/
├── vercel.json              ← konfiguracja Vercel
├── package.json             ← zależności: pusher, @upstash/redis
├── public/
│   └── index.html           ← cały frontend (HTML/CSS/JS + Pusher SDK)
└── api/
    ├── ads.js               ← GET (lista) / POST (utwórz ogłoszenie)
    ├── ads/
    │   └── [id].js          ← DELETE ogłoszenia po id
    ├── join.js              ← POST prośba o dołączenie → Pusher event
    └── pusher/
        └── auth.js          ← autoryzacja private channels
```

---

## Krok 1 — Załóż konto Pusher

1. Wejdź na https://pusher.com i kliknij **Sign Up** (bezpłatne)
2. Utwórz nową aplikację Channels:
   - Wybierz **cluster** (np. `eu` dla Europy)
   - Wybierz `Vanilla JS` jako frontend SDK
3. Wejdź w **App Keys** i zapisz:
   - `app_id`
   - `key`
   - `secret`
   - `cluster`

---

## Krok 2 — Załóż konto Upstash Redis

1. Wejdź na https://upstash.com i kliknij **Sign Up** (bezpłatne)
2. Utwórz nową bazę **Redis**:
   - Region: `eu-west-1` (lub najbliższy)
   - Plan: Free
3. Wejdź w **REST API** i zapisz:
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`

---

## Krok 3 — Wdróż na Vercel

### Opcja A: przez Vercel CLI (najszybsza)

```bash
# 1. Zainstaluj Vercel CLI
npm install -g vercel

# 2. Wejdź do katalogu projektu
cd br-party-finder

# 3. Zaloguj się
vercel login

# 4. Deploy
vercel

# 5. Przy pytaniach:
#    - Set up and deploy? → Yes
#    - Which scope? → (wybierz swoje konto)
#    - Link to existing project? → No
#    - Project name? → br-party-finder
#    - In which directory is your code? → ./
#    - Override settings? → No
```

### Opcja B: przez GitHub

1. Wgraj projekt na GitHub
2. Wejdź na https://vercel.com/new
3. Kliknij **Import** przy swoim repozytorium
4. Vercel automatycznie wykryje konfigurację

---

## Krok 4 — Ustaw zmienne środowiskowe

W panelu Vercel → Settings → **Environment Variables** dodaj:

| Nazwa zmiennej | Wartość |
|---------------|---------|
| `PUSHER_APP_ID`   | app_id z Pusher |
| `PUSHER_KEY`      | key z Pusher |
| `PUSHER_SECRET`   | secret z Pusher |
| `PUSHER_CLUSTER`  | np. `eu` |
| `UPSTASH_REDIS_REST_URL`   | URL z Upstash |
| `UPSTASH_REDIS_REST_TOKEN` | Token z Upstash |

---

## Krok 5 — Ustaw klucze w frontend HTML

Otwórz `public/index.html` i znajdź linie:

```javascript
const PUSHER_KEY     = document.querySelector('meta[name="pusher-key"]')?.content     || 'YOUR_PUSHER_KEY';
const PUSHER_CLUSTER = document.querySelector('meta[name="pusher-cluster"]')?.content || 'eu';
```

Zastąp `'YOUR_PUSHER_KEY'` i `'eu'` swoimi wartościami:

```javascript
const PUSHER_KEY     = 'abc123xyz';   // ← Twój Pusher key (PUBLICZNY, to jest bezpieczne)
const PUSHER_CLUSTER = 'eu';          // ← Twój cluster
```

> ℹ️ `PUSHER_KEY` (klucz publiczny) jest bezpieczny do umieszczenia w frontendzie —
> jest to identyfikator aplikacji, nie klucz tajny. `PUSHER_SECRET` musi pozostać
> wyłącznie w zmiennych środowiskowych Vercel (backend).

Po zmianie zrób ponowny deploy:
```bash
vercel --prod
```

---

## Krok 6 — Włącz Client Events w Pusher

Aby czat działał (wiadomości wysyłane bezpośrednio między klientami):

1. Wejdź w panel Pusher → Twoja aplikacja → **App Settings**
2. Włącz opcję **Enable client events**
3. Kliknij **Update**

---

## Weryfikacja działania

Po deploy:
1. Otwórz `https://twoja-domena.vercel.app`
2. Wpisz nick i opublikuj ogłoszenie
3. Otwórz drugą kartę przeglądarki pod tym samym adresem
4. Ogłoszenie powinno pojawić się natychmiast w obu kartach
5. Kliknij „Dołącz do drużyny" w drugiej karcie — powiadomienie i czat powinny zadziałać

---

## Architektura real-time

```
Przeglądarka A                 Vercel API                  Przeglądarka B
     │                              │                            │
     │  POST /api/ads               │                            │
     │─────────────────────────────►│                            │
     │                              │  pusher.trigger(           │
     │                              │    'party-finder',         │
     │                              │    'ad-posted', ad)        │
     │                              │──────────────────────────► Pusher
     │  ◄──────────────────────────────────────────────────────  │
     │  ◄── event 'ad-posted' ───────────────────────────────── Pusher
     │                                                           │
     │  Nowe ogłoszenie widoczne natychmiast u wszystkich        │
```

---

## Limity darmowego planu Pusher

- 200 **jednoczesnych połączeń** (concurrent connections)
- 200 000 **wiadomości dziennie**
- Dla community Broken Ranks to z naddatkiem wystarczy

Przy przekroczeniu Pusher nie przerwie działania od razu — dostaniesz maila.
Możliwość upgrade do planu Startup ($49/mies.) gdy społeczność urośnie.
