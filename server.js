const fs = require('fs');
const path = require('path');
const express = require('express');
const http = require('http');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';

app.use(express.json());
app.use(cors());

const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage });

// simple in-memory user store (demo only)
const users = {}; // username -> { passwordHash }

app.post('/api/register', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'username,password required' });
  if (users[username]) return res.status(400).json({ error: 'user exists' });
  const hash = await bcrypt.hash(password, 10);
  users[username] = { passwordHash: hash };
  const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: '8h' });
  res.json({ token });
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'username,password required' });
  const u = users[username];
  if (!u) return res.status(400).json({ error: 'invalid credentials' });
  const ok = await bcrypt.compare(password, u.passwordHash);
  if (!ok) return res.status(400).json({ error: 'invalid credentials' });
  const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: '8h' });
  res.json({ token });
});

app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file required' });
  const url = '/uploads/' + path.basename(req.file.path);
  res.json({ url });
});

app.use('/uploads', express.static(uploadDir));
app.use('/', express.static(path.join(__dirname, 'public')));

// Basic authenticated socket connection
io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  if (!token) return next(new Error('Authentication error'));
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    socket.user = payload;
    return next();
  } catch (e) {
    return next(new Error('Authentication error'));
  }
});

io.on('connection', (socket) => {
  socket.on('join-room', (roomId, cb) => {
    socket.join(roomId);
    const clients = Array.from(io.sockets.adapter.rooms.get(roomId) || []).filter(id => id !== socket.id);
    // send existing clients to the new user
    cb({ clients });
    // notify others
    socket.to(roomId).emit('user-joined', { id: socket.id, username: socket.user.username });
  });

  socket.on('signal', (payload) => {
    // payload: { to, from, type, data }
    const { to } = payload;
    if (to && io.sockets.sockets.get(to)) {
      io.to(to).emit('signal', payload);
    }
  });

  socket.on('whiteboard', (roomId, data) => socket.to(roomId).emit('whiteboard', data));
  socket.on('file-shared', (roomId, info) => socket.to(roomId).emit('file-shared', info));

  socket.on('disconnecting', () => {
    const rooms = Array.from(socket.rooms).filter(r => r !== socket.id);
    rooms.forEach(r => socket.to(r).emit('user-left', { id: socket.id }));
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
