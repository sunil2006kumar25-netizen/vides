# Vides Demo

Minimal demo of a video conferencing + collaboration tool using WebRTC and Socket.io.

Features included:
- Multi-user video (mesh): each peer creates RTCPeerConnections to others
- Screen sharing
- File upload & sharing (server stores uploads in /uploads)
- Whiteboard (canvas events relayed via Socket.io)
- Simple JWT auth (demo only)

Quick start

1. Install dependencies:

```bash
npm install
```

2. Start the server:

```bash
npm start
```

3. Open http://localhost:3000 in multiple browser tabs, register/login with a username, enter a room id and join.

Notes
- This is a demo scaffold for learning. Do NOT use the in-memory user store or the dev JWT secret in production.
- For secure deployment, run behind HTTPS and use persistent user storage and hardened auth.
# vides