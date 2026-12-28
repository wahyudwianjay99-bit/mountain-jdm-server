
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

const app = express();
app.use(cors({ origin: "*" }));

app.get("/", (_, res) => {
  res.send("Mountain City Online server is running!");
});

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  },
  transports: ["websocket", "polling"]
});

const rooms = new Map();
const MAX_PLAYERS = 10;

function makeCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function publicPlayers(room) {
  const result = {};

  for (const [id, p] of room.players) {
    result[id] = {
      id,
      name: p.name,
      color: p.color,
      x: p.x,
      y: p.y,
      z: p.z,
      rot: p.rot,
      vehicle: p.vehicle,
      moving: p.moving
    };
  }

  return result;
}

function updateRoom(code) {
  const room = rooms.get(code);
  if (!room) return;

  io.to(code).emit("roomUpdate", {
    players: publicPlayers(room)
  });
}

function removePlayer(socket, code) {
  const room = rooms.get(code);
  if (!room) return;

  room.players.delete(socket.id);
  socket.leave(code);

  if (room.players.size === 0) {
    rooms.delete(code);
    return;
  }

  updateRoom(code);
}

io.on("connection", socket => {

  socket.on("createRoom", (profile = {}, callback) => {
    let code = makeCode();

    while (rooms.has(code)) {
      code = makeCode();
    }

    const room = {
      players: new Map()
    };

    room.players.set(socket.id, {
      name: String(profile.name || "Player").slice(0, 16),
      color: profile.color || "#2586e8",
      x: 0,
      y: 0,
      z: 0,
      rot: 0,
      vehicle: null,
      moving: false
    });

    rooms.set(code, room);
    socket.join(code);
    socket.data.room = code;

    callback?.({ ok: true, code });
    updateRoom(code);
  });

  socket.on("joinRoom", (data = {}, callback) => {
    const code = String(data.code || "").toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      return callback?.({
        ok: false,
        error: "Room tidak ditemukan."
      });
    }

    if (room.players.size >= MAX_PLAYERS) {
      return callback?.({
        ok: false,
        error: "Room sudah penuh."
      });
    }

    room.players.set(socket.id, {
      name: String(data.name || "Player").slice(0, 16),
      color: data.color || "#2586e8",
      x: 0,
      y: 0,
      z: 0,
      rot: 0,
      vehicle: null,
      moving: false
    });

    socket.join(code);
    socket.data.room = code;

    callback?.({ ok: true });
    updateRoom(code);
  });

  socket.on("worldUpdate", data => {
    const code = socket.data.room;
    const room = rooms.get(code);

    if (!room || !data) return;

    const player = room.players.get(socket.id);
    if (!player) return;

    player.x = Number(data.x) || 0;
    player.y = Number(data.y) || 0;
    player.z = Number(data.z) || 0;
    player.rot = Number(data.rot) || 0;
    player.vehicle = data.vehicle ? String(data.vehicle).slice(0, 32) : null;
    player.moving = Boolean(data.moving);

    socket.to(code).emit("worldUpdate", {
      id: socket.id,
      ...player
    });
  });

  socket.on("leaveRoom", code => {
    if (socket.data.room !== code) return;

    removePlayer(socket, code);
    socket.data.room = null;
  });

  socket.on("disconnect", () => {
    if (socket.data.room) {
      removePlayer(socket, socket.data.room);
    }
  });

});

const port = process.env.PORT || 3000;

server.listen(port, "0.0.0.0", () => {
  console.log("Mountain City Online server running on " + port);
});
