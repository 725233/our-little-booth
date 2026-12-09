# Private rooms: Supabase, TURN and Vercel setup

The app uses only the **publishable** key in the browser. Every privileged operation runs inside
`SECURITY DEFINER` Postgres functions guarded by `auth.uid()`. No service role key is used anywhere.

## 1. Environment

Copy `.env.example` to `.env.local` (it is ignored by Git) and fill in:

| Variable | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Dashboard → Project Settings → API | `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Dashboard → Project Settings → API Keys | `sb_publishable_…`. Never the secret/service key. |
| `TURN_URLS`, `TURN_SHARED_SECRET`, `TURN_TTL_SECONDS` | your TURN server | Server-only, read by `/api/turn`. Optional but strongly recommended. |
| `STUN_URLS` | optional | Defaults to public Google/Cloudflare STUN. |

## 2. Apply the migration

Run each file in `supabase/migrations/` **in order** in **SQL Editor → New query → Run**:

1. `20261209120000_private_rooms.sql` — rooms, memberships, RLS, Realtime policies
2. `20261210120000_guest_seat_recovery.sql` — heartbeat, abandoned-seat recovery, creator "free the seat"
   (fixes the invited partner seeing "This booth is already full")

Or with the Supabase CLI:

```bash
npx supabase link --project-ref <ref>
npx supabase db push
```

Then check it from this repo (read-only, creates nothing):

```bash
npm run check:migration
# expected: rooms table reachable (0 visible rows); create_room as anon: permission denied
```

## 3. Dashboard settings

1. **Authentication → Sign In / Providers → Anonymous sign-ins: enable.** Each visitor gets a throwaway
   identity, so no accounts or emails are needed.
2. **Realtime → Settings → "Allow public access": disable.** This forces every channel to be private, so the
   `realtime.messages` policies in the migration decide who can join `room:<uuid>`.
3. **Authentication → Rate Limits:** keep the anonymous sign-in limit modest (the default 30/hour per IP is fine).
   `create_room()` additionally allows 10 rooms per user per hour.
4. **CAPTCHA (optional):** if you turn on Attack Protection → CAPTCHA, anonymous sign-in then needs a captcha token.
   The client does not send one yet, so leave it off unless you add Turnstile/hCaptcha to `ensureAnonymousSession()`.
5. **Authentication → URL Configuration:** add your production URL (e.g. `https://our-little-booth.vercel.app`) as the
   Site URL. Anonymous sessions do not use redirects, but this keeps the project tidy.

## 4. Optional: clean up expired rooms and old anonymous users

Rooms expire after 24 hours and are unusable afterwards, but rows stay until removed. With **Database →
Extensions → pg_cron** enabled:

```sql
select cron.schedule(
  'olb-delete-expired-rooms',
  '17 * * * *',
  $$ delete from public.rooms where expires_at < now() - interval '1 hour' $$
);

-- Anonymous users older than 7 days (their rooms cascade away with them)
select cron.schedule(
  'olb-delete-old-anonymous-users',
  '41 3 * * *',
  $$ delete from auth.users where is_anonymous and created_at < now() - interval '7 days' $$
);
```

No photos are ever stored in Supabase. Images travel only over the encrypted WebRTC data channel (or a TURN relay,
which forwards encrypted packets and cannot read them).

## 5. Live room test (optional)

```bash
npm run test:rooms
```

This signs in 4 anonymous users against your project and checks the following:

- room creation, joining with the invite, wrong and missing tokens, idempotent rejoin;
- `room_full` for a third person;
- RLS read isolation, blocked direct writes, and creator-only invite rotation;
- private broadcast between members, and refusal of outsiders.

The room is deleted at the end. The 4 anonymous users remain and are covered by the cleanup job above.

## 6. TURN (needed for many mobile and corporate networks)

STUN alone fails behind symmetric NATs, which are common on cellular networks. Any TURN server that supports the
"TURN REST API" shared-secret scheme works. For example, coturn:

```
# /etc/turnserver.conf
use-auth-secret
static-auth-secret=<long random secret — same value as TURN_SHARED_SECRET>
realm=booth.example.com
listening-port=3478
tls-listening-port=5349
cert=/etc/letsencrypt/live/turn.example.com/fullchain.pem
pkey=/etc/letsencrypt/live/turn.example.com/privkey.pem
no-cli
```

```
TURN_URLS=turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp,turns:turn.example.com:5349?transport=tcp
```

`/api/turn` verifies the caller's Supabase JWT and returns credentials that expire after `TURN_TTL_SECONDS`. The
secret never reaches the browser. Managed providers that expose the same scheme (e.g. Cloudflare Calls TURN, or
Metered with a shared secret) work too. Without TURN the app still runs, using STUN only, and shows a hint when a
connection fails.

## 7. Deploy to Vercel

1. Import the repo in Vercel (framework: Next.js; no `vercel.json` needed).
2. **Settings → Environment Variables:** add the variables from section 1 for Production and Preview. Mark
   `TURN_SHARED_SECRET` as sensitive.
3. Deploy. Camera and microphone require HTTPS, which Vercel provides.
4. `/room` is static and `noindex`. Invite tokens live in the URL *fragment*, so they never reach Vercel logs.
