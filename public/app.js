const api = (path, opts = {}) => fetch(path, opts).then(r => r.json());

let token = null;
let socket = null;
let localStream = null;
const peers = {}; // peerId -> RTCPeerConnection

const usernameEl = document.getElementById('username');
const passwordEl = document.getElementById('password');
const btnRegister = document.getElementById('btnRegister');
const btnLogin = document.getElementById('btnLogin');
const authDiv = document.getElementById('auth');
const appDiv = document.getElementById('app');
const joinBtn = document.getElementById('join');
const roomInput = document.getElementById('roomId');
const videos = document.getElementById('videos');
const shareScreenBtn = document.getElementById('shareScreen');
const fileInput = document.getElementById('fileInput');
const sendFileBtn = document.getElementById('sendFile');
const canvas = document.getElementById('whiteboard');
const ctx = canvas.getContext('2d');

canvas.width = 1200; canvas.height = 300;

btnRegister.onclick = async () => {
  const res = await api('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: usernameEl.value, password: passwordEl.value }) });
  if (res.token) { onAuth(res.token); }
  else alert(JSON.stringify(res));
};

btnLogin.onclick = async () => {
  const res = await api('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: usernameEl.value, password: passwordEl.value }) });
  if (res.token) { onAuth(res.token); }
  else alert(JSON.stringify(res));
};

function onAuth(t) {
  token = t; authDiv.style.display = 'none'; appDiv.style.display = 'block';
  setupSocket();
}

function setupSocket() {
  socket = io({ auth: { token } });
  socket.on('connect_error', (err) => alert('Socket auth failed'));

  socket.on('signal', async (p) => {
    const { from, type, data } = p;
    if (type === 'offer') {
      await ensureLocalStream();
      const pc = createPeer(from, false);
      await pc.setRemoteDescription(new RTCSessionDescription(data));
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      socket.emit('signal', { to: from, from: socket.id, type: 'answer', data: pc.localDescription });
    } else if (type === 'answer') {
      const pc = peers[from];
      if (pc) await pc.setRemoteDescription(new RTCSessionDescription(data));
    } else if (type === 'ice-candidate') {
      const pc = peers[from];
      if (pc) pc.addIceCandidate(new RTCIceCandidate(data));
    }
  });

  socket.on('user-joined', ({ id }) => console.log('user joined', id));
  socket.on('user-left', ({ id }) => { removePeer(id); });

  socket.on('whiteboard', (data) => drawFromNetwork(data));
  socket.on('file-shared', (info) => alert('File shared: ' + info.url));
}

joinBtn.onclick = async () => {
  const roomId = roomInput.value || 'default';
  await ensureLocalStream();
  socket.emit('join-room', roomId, async (res) => {
    const clients = res.clients || [];
    for (const id of clients) {
      const pc = createPeer(id, true);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('signal', { to: id, from: socket.id, type: 'offer', data: pc.localDescription });
    }
  });
};

async function ensureLocalStream() {
  if (!localStream) {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    addVideoStream('local', localStream, true);
  }
}

function createPeer(peerId, isInitiator) {
  if (peers[peerId]) return peers[peerId];
  const pc = new RTCPeerConnection();
  peers[peerId] = pc;

  // send local tracks
  if (localStream) localStream.getTracks().forEach(t => pc.addTrack(t, localStream));

  const dc = pc.createDataChannel('chat');
  dc.onmessage = (e) => console.log('dc msg', e.data);

  pc.ontrack = (ev) => {
    addVideoStream(peerId, ev.streams[0]);
  };

  pc.onicecandidate = (ev) => {
    if (ev.candidate) socket.emit('signal', { to: peerId, from: socket.id, type: 'ice-candidate', data: ev.candidate });
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') removePeer(peerId);
  };

  return pc;
}

function removePeer(peerId) {
  const el = document.getElementById('vid-' + peerId);
  if (el) el.remove();
  if (peers[peerId]) { peers[peerId].close(); delete peers[peerId]; }
}

function addVideoStream(id, stream, muted = false) {
  let el = document.getElementById('vid-' + id);
  if (!el) {
    el = document.createElement('video');
    el.id = 'vid-' + id;
    el.autoplay = true; el.playsInline = true; el.muted = muted;
    videos.appendChild(el);
  }
  el.srcObject = stream;
}

shareScreenBtn.onclick = async () => {
  const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
  // replace video tracks in each peer
  for (const id in peers) {
    const pc = peers[id];
    const senders = pc.getSenders().filter(s => s.track && s.track.kind === 'video');
    if (senders[0]) senders[0].replaceTrack(screen.getVideoTracks()[0]);
  }
  addVideoStream('screen', screen, false);
};

sendFileBtn.onclick = async () => {
  if (!fileInput.files.length) return alert('select file');
  const f = fileInput.files[0];
  const fd = new FormData(); fd.append('file', f);
  const res = await fetch('/upload', { method: 'POST', headers: { Authorization: token ? token : '' }, body: fd });
  const j = await res.json();
  if (j.url) {
    const roomId = roomInput.value || 'default';
    socket.emit('file-shared', roomId, { url: j.url, name: f.name });
    alert('uploaded: ' + j.url);
  }
};

// Whiteboard
let drawing = false;
canvas.addEventListener('pointerdown', (e) => { drawing = true; last = getPos(e); });
canvas.addEventListener('pointerup', () => { drawing = false; last = null });
let last = null;
canvas.addEventListener('pointermove', (e) => { if (!drawing) return; const p = getPos(e); drawLine(last, p, true); last = p; });

function getPos(e){ const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

function drawLine(a,b,emit){ if(!a||!b) return; ctx.strokeStyle='black'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke(); ctx.closePath();
  if(emit){ const roomId = roomInput.value || 'default'; socket.emit('whiteboard', roomId, { a,b }); }
}

function drawFromNetwork(data){ drawLine(data.a, data.b, false); }
