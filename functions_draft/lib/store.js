// lib/store.js
// Tiny Firestore-backed mapping between a UniBeatz user (Firebase uid) and
// their Stripe Connect account id. The original functions are lost, and the
// frontend never names a Firestore field for this (verified by grep — no
// `stripeAccountId` anywhere in the site code), so the mapping has to live
// server-side. We keep it in one collection:
//
//   stripe_connect_accounts/{uid}
//     { accountId, email, platform, createdAt, updatedAt }
//
// If Eugene's original database turns out to have this data somewhere else,
// only this file needs to change.

const admin = require("firebase-admin");

function db() {
  if (!admin.apps.length) admin.initializeApp();
  return admin.firestore();
}

const COLLECTION = "stripe_connect_accounts";

async function getConnectRecord(uid) {
  const snap = await db().collection(COLLECTION).doc(uid).get();
  return snap.exists ? snap.data() : null;
}

async function saveConnectRecord(uid, record) {
  const now = admin.firestore.FieldValue.serverTimestamp();
  await db()
    .collection(COLLECTION)
    .doc(uid)
    .set({ ...record, updatedAt: now }, { merge: true });
}

module.exports = { db, getConnectRecord, saveConnectRecord };
