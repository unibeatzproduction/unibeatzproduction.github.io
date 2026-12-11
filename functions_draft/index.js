// index.js — UniBeatz replacement Cloud Functions (DRAFT — not deployed)
//
// These replace the originals that were deleted when the Firebase project
// (unibeatzproduction-7ae31) was downgraded to the Spark plan. Every
// function's request/response shape was reverse-engineered from the site's
// own frontend code — see README.md for the contract evidence (file:line).
//
// Secrets are read from Firebase Secret Manager (defineSecret) and are
// bound per-function below. Nothing secret is hard-coded here.

const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const Stripe = require("stripe");

const { mintToken, parseTokenRequest } = require("./lib/livekit");
const connect = require("./lib/stripeConnect");

const REGION = "us-central1"; // matches every URL hard-coded in the frontend

const LIVEKIT_API_KEY = defineSecret("LIVEKIT_API_KEY");
const LIVEKIT_API_SECRET = defineSecret("LIVEKIT_API_SECRET");
const STRIPE_SECRET_KEY = defineSecret("STRIPE_SECRET_KEY");
// The LiveKit project URL is public (it ships in the site's JS), so it is a
// plain config value, not a secret. Override at deploy time if it changes.
const LIVEKIT_URL = defineString("LIVEKIT_URL", {
  default: "wss://uni-freestyle-battle-i951nakn.livekit.cloud",
});

function stripeClient() {
  return new Stripe(STRIPE_SECRET_KEY.value(), {
    apiVersion: "2024-12-18.acacia",
  });
}

function sendError(res, status, err) {
  logger.error(err);
  res.status(status).json({ error: err.message || String(err) });
}

// ─────────────────────────────────────────────────────────────
// getLiveKitToken
//   GET  ?room=&username=          -> { token, url }
//   POST { room, identity, metadata? } -> { token, url }
//   Callers: unifreestyle-battle.js, unifreestyle-cypher.js,
//            unifreestyle-profile.js, radio-dj-deck.js, radio.html,
//            unifreestyle.html, radio-talk-firebase.js,
//            radio-talk-host.html
// ─────────────────────────────────────────────────────────────
exports.getLiveKitToken = onRequest(
  {
    region: REGION,
    cors: true,
    secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET],
  },
  async (req, res) => {
    try {
      const parsed = parseTokenRequest(req);
      if (parsed.error) return res.status(400).json({ error: parsed.error });

      const result = await mintToken(parsed, {
        apiKey: LIVEKIT_API_KEY.value(),
        apiSecret: LIVEKIT_API_SECRET.value(),
        url: LIVEKIT_URL.value(),
      });
      res.status(200).json(result);
    } catch (err) {
      sendError(res, 500, err);
    }
  },
);

// ─────────────────────────────────────────────────────────────
// Stripe Connect — generation A (unipack-producer-profiles.js)
// ─────────────────────────────────────────────────────────────

// GET ?uid= -> { connected, accountId }
exports.checkConnectStatus = onRequest(
  { region: REGION, cors: true, secrets: [STRIPE_SECRET_KEY] },
  async (req, res) => {
    try {
      const uid = (req.query.uid || "").toString().trim();
      if (!uid) return res.status(400).json({ error: "Missing uid" });
      const status = await connect.getStatus(stripeClient(), uid);
      res.status(200).json({
        connected: status.connected,
        accountId: status.accountId,
      });
    } catch (err) {
      sendError(res, 500, err);
    }
  },
);

// POST { email, uid, returnUrl, refreshUrl } -> { url }
exports.createConnectAccount = onRequest(
  { region: REGION, cors: true, secrets: [STRIPE_SECRET_KEY] },
  async (req, res) => {
    try {
      const { email, uid, returnUrl, refreshUrl } = req.body || {};
      if (!uid || !returnUrl || !refreshUrl) {
        return res
          .status(400)
          .json({ error: "Missing uid, returnUrl, or refreshUrl" });
      }
      const { url } = await connect.createOnboardingLink(stripeClient(), {
        uid,
        email,
        returnUrl,
        refreshUrl,
        platform: "unipack_soundpack_store",
      });
      res.status(200).json({ url });
    } catch (err) {
      sendError(res, 500, err);
    }
  },
);

// ─────────────────────────────────────────────────────────────
// Stripe Connect — generation B (unibeatz-stripe-connect.js)
// All POSTs carry "Authorization: Bearer <Firebase ID token>".
// ─────────────────────────────────────────────────────────────

const connectOpts = {
  region: REGION,
  cors: true,
  secrets: [STRIPE_SECRET_KEY],
};

// POST { platform } -> { accountId, detailsSubmitted, chargesEnabled, payoutsEnabled }
exports.stripeConnectStatus = onRequest(connectOpts, async (req, res) => {
  try {
    const { uid } = await connect.verifyBearerToken(req);
    const status = await connect.getStatus(stripeClient(), uid);
    res.status(200).json({
      accountId: status.accountId,
      detailsSubmitted: status.detailsSubmitted,
      chargesEnabled: status.chargesEnabled,
      payoutsEnabled: status.payoutsEnabled,
    });
  } catch (err) {
    sendError(res, err.message.includes("Bearer") ? 401 : 500, err);
  }
});

// POST { platform, returnUrl, refreshUrl } -> { url }
exports.createStripeConnectOnboarding = onRequest(
  connectOpts,
  async (req, res) => {
    try {
      const caller = await connect.verifyBearerToken(req);
      const { platform, returnUrl, refreshUrl } = req.body || {};
      if (!returnUrl || !refreshUrl) {
        return res
          .status(400)
          .json({ error: "Missing returnUrl or refreshUrl" });
      }
      // This caller sends no email; take it from the verified ID token.
      const { url } = await connect.createOnboardingLink(stripeClient(), {
        uid: caller.uid,
        email: caller.email || undefined,
        returnUrl,
        refreshUrl,
        platform,
      });
      res.status(200).json({ url });
    } catch (err) {
      sendError(res, err.message.includes("Bearer") ? 401 : 500, err);
    }
  },
);

// POST { platform } -> { url }  (Express dashboard login link)
exports.createStripeExpressDashboardLink = onRequest(
  connectOpts,
  async (req, res) => {
    try {
      const { uid } = await connect.verifyBearerToken(req);
      const { url } = await connect.createDashboardLink(stripeClient(), uid);
      res.status(200).json({ url });
    } catch (err) {
      sendError(res, err.message.includes("Bearer") ? 401 : 500, err);
    }
  },
);
