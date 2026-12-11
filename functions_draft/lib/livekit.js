// lib/livekit.js
// Mints LiveKit access tokens for the UniBeatz site.
//
// The frontend calls getLiveKitToken in TWO shapes (both must keep working):
//
//   1) GET  ?room=<room>&username=<identity>
//      -> 200 { token, url }
//      Used by: unifreestyle-battle.js:116, unifreestyle-cypher.js:157,
//               unifreestyle-profile.js:126, radio-dj-deck.js:256,
//               radio.html:422, unifreestyle.html:2267
//
//   2) POST JSON { room, identity, metadata? }   (metadata is a JSON string)
//      -> 200 { token, url }   (these callers only read .token, but we
//      return url too so both shapes share one response)
//      Used by: radio-talk-firebase.js:63, radio-talk-host.html:95
//
// Errors are returned as { error: "..." } with a non-200 status, which is
// what every caller checks for.

const { AccessToken } = require("livekit-server-sdk");

const TOKEN_TTL_SECONDS = 4 * 60 * 60; // 4 hours — covers a long battle/show

// Publish rights: performers, DJs and talk-show guests publish audio/video.
// Pure listeners do not. The GET contract carries no role field, so we infer
// from the identity patterns the frontend itself uses:
//   - radio.html listeners join as "listener_<random>"   -> subscribe only
//   - battle identities are "<username>-<role>" where the passive roles are
//     viewer / watch / audience                          -> subscribe only
// Everyone else (cypher users, DJs, profile battles, talk hosts/guests)
// gets publish rights, matching how the pages behave after connecting.
function canPublishFor(identity) {
  if (/^listener_/i.test(identity)) return false;
  if (/[-_](viewer|watch|audience)$/i.test(identity)) return false;
  return true;
}

async function mintToken({ room, identity, metadata }, config) {
  const at = new AccessToken(config.apiKey, config.apiSecret, {
    identity,
    name: identity,
    metadata: metadata || undefined,
    ttl: TOKEN_TTL_SECONDS,
  });

  const publish = canPublishFor(identity);
  at.addGrant({
    roomJoin: true,
    room,
    canSubscribe: true,
    canPublish: publish,
    canPublishData: publish,
  });

  const token = await at.toJwt();
  return { token, url: config.url };
}

// Normalizes both request shapes into { room, identity, metadata }.
// Returns { error } instead when the request is missing what we need.
function parseTokenRequest(req) {
  if (req.method === "GET") {
    const room = (req.query.room || "").toString().trim();
    const identity = (req.query.username || "").toString().trim();
    if (!room || !identity) {
      return { error: "Missing room or username query parameter" };
    }
    return { room, identity, metadata: undefined };
  }

  if (req.method === "POST") {
    const body = req.body || {};
    const room = (body.room || "").toString().trim();
    const identity = (body.identity || body.username || "").toString().trim();
    if (!room || !identity) {
      return { error: "Missing room or identity in request body" };
    }
    // Frontend sends metadata already stringified; pass it through as-is.
    const metadata =
      typeof body.metadata === "string"
        ? body.metadata
        : body.metadata
          ? JSON.stringify(body.metadata)
          : undefined;
    return { room, identity, metadata };
  }

  return { error: `Method ${req.method} not allowed` };
}

module.exports = { mintToken, parseTokenRequest, canPublishFor };
