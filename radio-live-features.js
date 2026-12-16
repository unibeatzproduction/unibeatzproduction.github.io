// UniBeatz Radio live features — restored Dec 16, 2026 (Eugene)
// Like/dislike voting (feeds quarterly Top 25), replay, favorite,
// live chat/comments, listener count. Genre channels only.
import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js';
import { getAuth, signInAnonymously } from 'https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js';
import { getFirestore, collection, doc, setDoc, addDoc, query, where, orderBy, limit, onSnapshot, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js';

const app = getApps().length ? getApp() : initializeApp({
  apiKey: 'AIzaSyDTStQ25aX1e-sgzOtmcKZPmdJM0NkEaH4',
  authDomain: 'unibeatzproduction-7ae31.firebaseapp.com',
  projectId: 'unibeatzproduction-7ae31',
  storageBucket: 'unibeatzproduction-7ae31.firebasestorage.app',
  messagingSenderId: '70667820609',
  appId: '1:70667820609:web:57762df5510e6b4000b0c0'
});
const db = getFirestore(app);
const auth = getAuth(app);
signInAnonymously(auth).catch(e => console.warn('[live-features] anon auth', e));

let listenerId = localStorage.getItem('ub_listener_id');
if (!listenerId) {
  listenerId = 'l_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  localStorage.setItem('ub_listener_id', listenerId);
}
const quarter = () => { const d = new Date(); return d.getFullYear() + 'Q' + (Math.floor(d.getMonth() / 3) + 1); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ── UI ──
const style = document.createElement('style');
style.textContent = `
#ubLiveFeatures{margin-top:14px;display:none}
#ubLiveFeatures.visible{display:block}
.ub-reaction-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.ub-react-btn{border:1px solid rgba(201,168,76,.45);background:rgba(0,0,0,.4);color:#F0EDE8;border-radius:999px;padding:9px 16px;font-family:Orbitron,sans-serif;font-size:.46rem;letter-spacing:1.5px;cursor:pointer}
.ub-react-btn:hover{border-color:#F0C040;color:#F0C040}
.ub-react-btn.voted{background:linear-gradient(135deg,#8B6914,#C9A84C,#F0C040);color:#030305;font-weight:900}
.ub-listener-count{font-family:Orbitron,sans-serif;font-size:.44rem;letter-spacing:1.5px;color:#40D0FF;margin-left:auto}
.ub-chat{margin-top:14px;border:1px solid rgba(64,208,255,.3);border-radius:16px;background:rgba(0,0,0,.34);padding:16px}
.ub-chat h3{font-family:'Bebas Neue',sans-serif;font-size:1.4rem;letter-spacing:2px;color:#F0C040;margin:0 0 10px}
#ubChatMessages{max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;margin-bottom:12px}
.ub-chat-msg{color:#e8ecf4;font-size:.95rem;line-height:1.35}
.ub-chat-msg b{color:#F0C040}
.ub-chat-form{display:flex;gap:8px;flex-wrap:wrap}
.ub-chat-form input{flex:1;min-width:120px;background:rgba(0,0,0,.5);border:1px solid rgba(201,168,76,.4);border-radius:10px;color:#fff;padding:10px 12px}
.ub-chat-form button{border:0;border-radius:10px;padding:10px 18px;background:linear-gradient(135deg,#8B6914,#C9A84C,#F0C040);color:#030305;font-family:Orbitron,sans-serif;font-size:.46rem;letter-spacing:1.5px;font-weight:900;cursor:pointer}
.ub-vote-note{color:#8d94a5;font-size:.85rem;margin-top:8px}`;
document.head.appendChild(style);

const wrap = document.createElement('div');
wrap.id = 'ubLiveFeatures';
wrap.innerHTML = `
  <div class="ub-reaction-bar">
    <button class="ub-react-btn" id="ubLikeBtn">👍 Like <span id="ubLikeCount">0</span></button>
    <button class="ub-react-btn" id="ubDislikeBtn">👎 Dislike <span id="ubDislikeCount">0</span></button>
    <button class="ub-react-btn" id="ubReplayBtn">🔁 Replay</button>
    <button class="ub-react-btn" id="ubFavBtn">❤️ Favorite</button>
    <span class="ub-listener-count" id="ubListenerCount">👥 — listening</span>
  </div>
  <div class="ub-vote-note">Your 👍 counts toward the UniBeatz Radio Top 25 quarterly chart.</div>
  <div class="ub-chat">
    <h3>💬 Live Chat</h3>
    <div id="ubChatMessages"></div>
    <form class="ub-chat-form" id="ubChatForm">
      <input id="ubChatName" maxlength="40" placeholder="Your name" autocomplete="name"/>
      <input id="ubChatText" maxlength="300" placeholder="Say something…" required/>
      <button type="submit">Send</button>
    </form>
  </div>`;

const bar = document.getElementById('channelBar');
if (bar && bar.parentNode) bar.parentNode.insertBefore(wrap, bar.nextSibling);

const $ = id => document.getElementById(id);
let current = null, unsubReactions = null;

// ── Voting ──
async function vote(reaction) {
  if (!current) return;
  try {
    await setDoc(doc(db, 'radio_reactions', current.id + '_' + listenerId), {
      trackId: current.id, trackTitle: current.trackTitle || '', artistName: current.artistName || '',
      genre: current.genre || '', reaction, quarter: quarter(), listenerId, updatedAt: serverTimestamp()
    });
  } catch (e) { console.warn('[live-features] vote', e); }
}
$('ubLikeBtn').addEventListener('click', () => vote('like'));
$('ubDislikeBtn').addEventListener('click', () => vote('dislike'));
$('ubReplayBtn').addEventListener('click', async () => {
  if (!current) return;
  try { await addDoc(collection(db, 'radio_replay_requests'), { trackId: current.id, trackTitle: current.trackTitle || '', artistName: current.artistName || '', listenerId, createdAt: serverTimestamp() }); $('ubReplayBtn').textContent = '🔁 Requested ✓'; }
  catch (e) { console.warn('[live-features] replay', e); }
});
$('ubFavBtn').addEventListener('click', async () => {
  if (!current) return;
  try { await setDoc(doc(db, 'radio_favorites', current.id + '_' + listenerId), { trackId: current.id, trackTitle: current.trackTitle || '', artistName: current.artistName || '', listenerId, updatedAt: serverTimestamp() }); $('ubFavBtn').classList.add('voted'); }
  catch (e) { console.warn('[live-features] favorite', e); }
});

function watchReactions(trackId) {
  if (unsubReactions) unsubReactions();
  unsubReactions = onSnapshot(query(collection(db, 'radio_reactions'), where('trackId', '==', trackId)), snap => {
    let likes = 0, dislikes = 0, mine = null;
    snap.forEach(d => { const r = d.data(); if (r.reaction === 'like') likes++; else if (r.reaction === 'dislike') dislikes++; if (r.listenerId === listenerId) mine = r.reaction; });
    $('ubLikeCount').textContent = likes;
    $('ubDislikeCount').textContent = dislikes;
    $('ubLikeBtn').classList.toggle('voted', mine === 'like');
    $('ubDislikeBtn').classList.toggle('voted', mine === 'dislike');
  }, e => console.warn('[live-features] reactions', e));
}

window.addEventListener('ub-track-changed', e => {
  current = e.detail;
  if (current && current.id) {
    wrap.classList.add('visible');
    $('ubReplayBtn').textContent = '🔁 Replay';
    $('ubFavBtn').classList.remove('voted');
    watchReactions(current.id);
  } else {
    wrap.classList.remove('visible');
    if (unsubReactions) unsubReactions();
  }
});

// ── Chat / comments ──
const nameInput = $('ubChatName');
nameInput.value = localStorage.getItem('ub_chat_name') || '';
onSnapshot(query(collection(db, 'radio_chat'), orderBy('createdAt', 'desc'), limit(30)), snap => {
  const msgs = snap.docs.map(d => d.data()).reverse();
  $('ubChatMessages').innerHTML = msgs.map(m =>
    `<div class="ub-chat-msg"><b>${esc(m.name || 'Listener')}:</b> ${esc(m.message || '')}</div>`).join('')
    || '<div class="ub-chat-msg">No messages yet — start the conversation.</div>';
  const box = $('ubChatMessages'); box.scrollTop = box.scrollHeight;
}, e => console.warn('[live-features] chat', e));

$('ubChatForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const message = $('ubChatText').value.trim().slice(0, 300);
  if (!message) return;
  const name = (nameInput.value.trim() || 'Listener').slice(0, 40);
  localStorage.setItem('ub_chat_name', name);
  $('ubChatText').value = '';
  try {
    await addDoc(collection(db, 'radio_chat'), {
      name, message, listenerId,
      trackId: current?.id || null, trackTitle: current?.trackTitle || null,
      createdAt: serverTimestamp()
    });
  } catch (e) { console.warn('[live-features] chat send', e); }
});

// ── Listener presence / count ──
async function heartbeat() {
  try { await setDoc(doc(db, 'radio_listeners', listenerId), { listenerId, lastSeen: serverTimestamp() }); }
  catch (e) { /* presence is best-effort */ }
}
heartbeat(); setInterval(heartbeat, 30000);
onSnapshot(collection(db, 'radio_listeners'), snap => {
  const cutoff = Date.now() - 90000; let n = 0;
  snap.forEach(d => { const t = d.data().lastSeen?.toMillis?.() || 0; if (t > cutoff) n++; });
  $('ubListenerCount').textContent = '👥 ' + Math.max(n, 1) + ' listening';
}, e => console.warn('[live-features] presence', e));
