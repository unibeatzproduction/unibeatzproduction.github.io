// lib/stripeConnect.js
// Shared core for every Stripe Connect function the site calls.
//
// The frontend has TWO generations of callers:
//
//   A) unipack-producer-profiles.js (older, no auth header — uid travels
//      in the request, inherited from the original design):
//        checkConnectStatus : GET  ?uid=<uid>
//                             -> { connected, accountId }
//                             (unipack-producer-profiles.js:415-443)
//        createConnectAccount: POST { email, uid, returnUrl, refreshUrl }
//                             -> { url }   (onboarding link)
//                             (unipack-producer-profiles.js:446-461)
//
//   B) unibeatz-stripe-connect.js (newer shared layer — every call is a
//      POST with "Authorization: Bearer <Firebase ID token>" and a JSON
//      body that always includes { platform }):
//        stripeConnectStatus           POST { platform }
//                             -> { accountId, detailsSubmitted,
//                                  chargesEnabled, payoutsEnabled }
//        createStripeConnectOnboarding POST { platform, returnUrl, refreshUrl }
//                             -> { url }   (onboarding link)
//        createStripeExpressDashboardLink POST { platform }
//                             -> { url }   (Express dashboard login link)
//                             (unibeatz-stripe-connect.js:67-83, 116-160)
//
// Both generations read failures as { error: "..." }.

const admin = require("firebase-admin");
const { getConnectRecord, saveConnectRecord } = require("./store");

// Find the user's existing Express account, or create one and remember it.
async function findOrCreateAccount(stripe, { uid, email, platform }) {
  const existing = await getConnectRecord(uid);
  if (existing && existing.accountId) {
    return existing.accountId;
  }

  const account = await stripe.accounts.create({
    type: "express",
    email: email || undefined,
    capabilities: {
      card_payments: { requested: true },
      transfers: { requested: true },
    },
    metadata: { firebaseUid: uid, platform: platform || "" },
  });

  await saveConnectRecord(uid, {
    accountId: account.id,
    email: email || null,
    platform: platform || null,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return account.id;
}

// Create a fresh Stripe-hosted onboarding link for the user's account.
async function createOnboardingLink(stripe, args) {
  const accountId = await findOrCreateAccount(stripe, args);
  const link = await stripe.accountLinks.create({
    account: accountId,
    return_url: args.returnUrl,
    refresh_url: args.refreshUrl,
    type: "account_onboarding",
  });
  return { url: link.url, accountId };
}

// Rich status (generation B) and legacy status (generation A) from one call.
async function getStatus(stripe, uid) {
  const record = await getConnectRecord(uid);
  if (!record || !record.accountId) {
    return {
      accountId: null,
      connected: false,
      detailsSubmitted: false,
      chargesEnabled: false,
      payoutsEnabled: false,
    };
  }
  const account = await stripe.accounts.retrieve(record.accountId);
  const chargesEnabled = !!account.charges_enabled;
  const payoutsEnabled = !!account.payouts_enabled;
  return {
    accountId: record.accountId,
    connected: chargesEnabled && payoutsEnabled,
    detailsSubmitted: !!account.details_submitted,
    chargesEnabled,
    payoutsEnabled,
  };
}

async function createDashboardLink(stripe, uid) {
  const record = await getConnectRecord(uid);
  if (!record || !record.accountId) {
    throw new Error("No Stripe account connected for this user yet");
  }
  const link = await stripe.accounts.createLoginLink(record.accountId);
  return { url: link.url };
}

// Generation B authenticates with a Firebase ID token in the
// Authorization header. Returns the decoded token (uid, email, ...).
async function verifyBearerToken(req) {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer (.+)$/);
  if (!match) throw new Error("Missing Authorization Bearer token");
  if (!admin.apps.length) admin.initializeApp();
  return admin.auth().verifyIdToken(match[1]);
}

module.exports = {
  findOrCreateAccount,
  createOnboardingLink,
  getStatus,
  createDashboardLink,
  verifyBearerToken,
};
