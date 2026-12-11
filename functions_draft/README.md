# UniBeatz Cloud Functions — replacement draft

**Status: DRAFT ONLY. Nothing here is deployed.** These functions replace the
originals that were deleted when the Firebase project
`unibeatzproduction-7ae31` was downgraded from Blaze to the free Spark plan
(Sep 24, 2026). The originals were never in this repo, so every contract
below was reverse-engineered from the site's own frontend code — the
evidence column gives the exact file and line for each one.

## Functions and their contracts

### `getLiveKitToken`

One function, **two** calling conventions — both are implemented.

| Shape | Request | Success response | Evidence |
|---|---|---|---|
| GET | `?room=<room>&username=<identity>` | `{ token, url }` | `unifreestyle-battle.js:116-118`, `unifreestyle-cypher.js:157-159`, `unifreestyle-profile.js:126-128`, `radio-dj-deck.js:256-258`, `radio.html:422-423`, `unifreestyle.html:2267-2269` |
| POST | JSON `{ room, identity, metadata? }` (`metadata` is a JSON *string*) | `{ token }` (we also return `url`; harmless) | `radio-talk-firebase.js:63-71`, `radio-talk-host.html:95-102` |

- Errors: non-200 with `{ error: "..." }` — every caller checks
  `data.error`. No caller sends any auth header.
- The battle page uses the 2nd-gen URL
  (`https://getlivekittoken-vikmcq7yva-uc.a.run.app`, `unifreestyle-battle.js:8`)
  while everything else uses the `cloudfunctions.net` URL. Both URLs are
  automatically assigned to the same deployed function — deploying this
  function in `us-central1` restores both.
- Token grants: `roomJoin` + subscribe for everyone; publish +
  publish-data for everyone **except** identities that are pure listeners
  (see Assumptions). Token TTL: 4 hours.
- Talk-show metadata (e.g. `{ role: "dj" }`) is passed through untouched.

### `createConnectAccount` + `checkConnectStatus` (generation A)

Used only by `unipack-producer-profiles.js`. **No auth header** — the uid
travels in the request (inherited from the original design).

| Function | Request | Success response | Evidence |
|---|---|---|---|
| `checkConnectStatus` | GET `?uid=<uid>` | `{ connected, accountId }` — caller reads `.connected`, then `.accountId` | `unipack-producer-profiles.js:415-443` |
| `createConnectAccount` | POST JSON `{ email, uid, returnUrl, refreshUrl }` | `{ url }` — Stripe onboarding link, opened in a new tab | `unipack-producer-profiles.js:446-461` |

`connected` means the Stripe account has both `charges_enabled` and
`payouts_enabled` (the only sensible reading of the caller's three states:
connected / has-account-but-pending / no account).

### `stripeConnectStatus` + `createStripeConnectOnboarding` + `createStripeExpressDashboardLink` (generation B)

Used by the shared layer `unibeatz-stripe-connect.js`. Every call is a POST
with header `Authorization: Bearer <Firebase ID token>` and a JSON body
that always includes `{ platform }` (`"unipack_soundpack_store"` or
`"unifreestyle"`). Evidence: `unibeatz-stripe-connect.js:67-83` (the
`callFunction` helper), `:116`, `:136-139`, `:151`.

| Function | Extra body fields | Success response |
|---|---|---|
| `stripeConnectStatus` | — | `{ accountId, detailsSubmitted, chargesEnabled, payoutsEnabled }` |
| `createStripeConnectOnboarding` | `returnUrl`, `refreshUrl` | `{ url }` |
| `createStripeExpressDashboardLink` | — | `{ url }` (Express dashboard login link) |

The uid comes from the verified ID token, never from the body.

### Where the Stripe account id lives

The uid → Stripe account mapping is stored in Firestore at
`stripe_connect_accounts/{uid}`: `{ accountId, email, platform, createdAt,
updatedAt }` (see `lib/store.js`). New accounts are created as Stripe
**Express** accounts with `card_payments` + `transfers` capabilities
requested.

## Secrets / config that must be set at deploy time

No real values exist anywhere in this repo's history — these must come
from Eugene's dashboards. **Do not invent or guess them.**

| Name | Type | Where to get it |
|---|---|---|
| `LIVEKIT_API_KEY` | Secret | LiveKit Cloud dashboard → project `uni-freestyle-battle` → Settings → API keys |
| `LIVEKIT_API_SECRET` | Secret | Same place (shown once at creation; create a new key pair if lost) |
| `LIVEKIT_URL` | Plain config (has default) | Already public in the site code: `wss://uni-freestyle-battle-i951nakn.livekit.cloud` (`radio-talk-host.html:56`, `radio-talk-studio.js:9`) |
| `STRIPE_SECRET_KEY` | Secret | Stripe Dashboard → Developers → API keys (the `sk_live_...` key for UNIBEATZ PRODUCTION's Stripe account — the same account that owns the `buy.stripe.com` links in `unipack-producer-profiles.js:10-11`) |

Set them with:

```bash
firebase functions:secrets:set LIVEKIT_API_KEY
firebase functions:secrets:set LIVEKIT_API_SECRET
firebase functions:secrets:set STRIPE_SECRET_KEY
# only if the LiveKit project URL ever changes:
firebase functions:config:set ... # not used; LIVEKIT_URL is a params string with the default above — override via .env.<project> if needed
```

## firebase.json needed at the repo root (at deploy time)

This draft lives in `functions_draft/` so it cannot collide with the live
static site. At deploy time, either rename the folder to `functions/` or
point `functions.source` at it:

```json
{
  "functions": [
    {
      "source": "functions_draft",
      "codebase": "unibeatz",
      "runtime": "nodejs20"
    }
  ]
}
```

(Do **not** add a `hosting` section — the site itself is GitHub Pages, not
Firebase Hosting.)

## Deploy checklist (for payday week — do not run yet)

1. Firebase Console → project `unibeatzproduction-7ae31` → upgrade back to
   the **Blaze** plan (Spark cannot run functions at all).
2. `cd functions_draft && npm install`
3. Set the three secrets (commands above).
4. From the repo root, add the `firebase.json` above, then:
   `firebase deploy --only functions --project unibeatzproduction-7ae31`
5. Smoke-test each URL the frontend uses (see Contracts) and confirm the
   battle page, cypher, DJ deck, radio listener button, talk studio/host,
   and both Stripe Connect cards respond.

## Assumptions flagged (frontend contract was ambiguous)

1. **Publish rights on GET tokens.** The GET contract carries no role
   field, so publish rights are inferred from identity patterns the
   frontend itself uses: `listener_*` (radio.html:422) and battle
   identities ending in `-viewer` / `-watch` / `-audience`
   (unifreestyle-battle.js:116) get subscribe-only tokens; everyone else
   can publish. If a future page invents a new passive identity pattern,
   it would incorrectly get publish rights until `lib/livekit.js` learns
   it.
2. **POST token response shape.** Talk callers read only `.token`;
   returning `url` as well is assumed harmless (it is what GET callers
   expect from the same endpoint).
3. **`connected` definition** for `checkConnectStatus`:
   `charges_enabled && payouts_enabled`. The caller only distinguishes
   connected / has-accountId / nothing, so any stricter or looser
   definition would also render correctly except for accounts mid-review.
4. **Account storage location.** No frontend code references any Firestore
   field for the Stripe account id (grep-verified), so a fresh
   server-side collection (`stripe_connect_accounts`) was chosen. If the
   original database already holds account ids under users' profiles,
   those users may be asked to reconnect — nobody is charged or paid
   incorrectly either way, because status is always read live from
   Stripe.
5. **Express account type + capabilities** (`card_payments`,
   `transfers`) — the standard Connect payouts setup; the frontend never
   specifies. The pre-existing `pk_live` key found in git history belongs
   to the same Stripe account family, but the **secret** key was never in
   the repo and must come from the dashboard.
6. **Region `us-central1`** — not an assumption: both hard-coded URL
   families prove it.
