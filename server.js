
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

const MAX_HP = 100;
const PUNCH_DAMAGE = 15;
const PUNCH_RANGE = 2.8;
const PUNCH_COOLDOWN = 650;
const PUNCH_ANGLE = Math.cos(55 * Math.PI / 180);

function makeCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function getFreeSlot(room) {
  const used = new Set(
    [...room.players.values()].map(player => player.slot)
  );

  for (let i = 1; i <= MAX_PLAYERS; i++) {
    if (!used.has(i)) return i;
  }

  return MAX_PLAYERS + 1;
}

function makePlayer(profile, room) {
  return {
    name: String(profile.name || "Player").slice(0, 16),
    color: profile.color || "#ffad54",
    slot: getFreeSlot(room),

    x: 0,
    y: 0,
    z: 5,
    rot: 0,

    vehicle: null,
    moving: false,
    jumping: false,

    hp: MAX_HP,
    lastPunch: 0
  };
}

function makeVehicles() {
  return new Map([
    ["jdm-1", {
      id: "jdm-1",
      x: 4,
      y: 0,
      z: 5,
      rot: 0,
      occupiedBy: null
    }],
    ["jdm-2", {
      id: "jdm-2",
      x: -4,
      y: 0,
      z: -15,
      rot: 0,
      occupiedBy: null
    }]
  ]);
}

function publicPlayers(room) {
  const result = {};

  for (const [id, p] of room.players) {
    result[id] = {
      id,
      name: p.name,
      color: p.color,
      slot: p.slot,

      x: p.x,
      y: p.y,
      z: p.z,
      rot: p.rot,

      vehicle: p.vehicle,
      moving: p.moving,
      jumping: p.jumping,

      hp: p.hp
    };
  }

  return result;
}

function publicVehicles(room) {
  const result = {};

  for (const [id, v] of room.vehicles) {
    result[id] = {
      id: v.id,
      x: v.x,
      y: v.y,
      z: v.z,
      rot: v.rot,
      occupied: Boolean(v.occupiedBy)
    };
  }

  return result;
}

function updateRoom(code) {
  const room = rooms.get(code);
  if (!room) return;

  io.to(code).emit("roomUpdate", {
    players: publicPlayers(room),
    vehicles: publicVehicles(room)
  });
}

function releaseVehicle(room, player, socketId) {
  if (!player.vehicle) return;

  const vehicle = room.vehicles.get(player.vehicle);

  if (vehicle && vehicle.occupiedBy === socketId) {
    vehicle.occupiedBy = null;

    player.x = vehicle.x + 2;
    player.y = 0;
    player.z = vehicle.z;
  }

  player.vehicle = null;
  player.moving = false;
}

function removePlayer(socket, code) {
  const room = rooms.get(code);
  if (!room) return;

  const player = room.players.get(socket.id);

  if (player) {
    releaseVehicle(room, player, socket.id);
  }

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
      players: new Map(),
      vehicles: makeVehicles()
    };

    room.players.set(socket.id, makePlayer(profile, room));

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

    room.players.set(socket.id, makePlayer(data, room));

    socket.join(code);
    socket.data.room = code;

    callback?.({ ok: true });
    updateRoom(code);
  });

  socket.on("enterVehicle", (vehicleId, callback) => {
    const code = socket.data.room;
    const room = rooms.get(code);

    if (!room) {
      return callback?.({
        ok: false,
        error: "Dunia tidak ditemukan."
      });
    }

    const player = room.players.get(socket.id);
    const vehicle = room.vehicles.get(String(vehicleId));

    if (!player || !vehicle) {
      return callback?.({
        ok: false,
        error: "Mobil tidak ditemukan."
      });
    }

    if (vehicle.occupiedBy && vehicle.occupiedBy !== socket.id) {
      return callback?.({
        ok: false,
        error: "Mobil sedang digunakan."
      });
    }

    if (player.vehicle) {
      return callback?.({
        ok: false,
        error: "Kamu sudah berada di mobil."
      });
    }

    const distance = Math.hypot(
      player.x - vehicle.x,
      player.z - vehicle.z
    );

    if (distance > 6) {
      return callback?.({
        ok: false,
        error: "Dekati mobil terlebih dahulu."
      });
    }

    vehicle.occupiedBy = socket.id;
    player.vehicle = vehicle.id;
    player.x = vehicle.x;
    player.y = 0;
    player.z = vehicle.z;
    player.rot = vehicle.rot;

    callback?.({
      ok: true,
      vehicle: publicVehicles(room)[vehicle.id]
    });

    updateRoom(code);
  });

  socket.on("leaveVehicle", callback => {
    const code = socket.data.room;
    const room = rooms.get(code);

    if (!room) {
      return callback?.({ ok: false });
    }

    const player = room.players.get(socket.id);

    if (!player || !player.vehicle) {
      return callback?.({ ok: false });
    }

    releaseVehicle(room, player, socket.id);

    callback?.({
      ok: true,
      x: player.x,
      y: player.y,
      z: player.z
    });

    updateRoom(code);
  });

  socket.on("worldUpdate", data => {
    const code = socket.data.room;
    const room = rooms.get(code);

    if (!room || !data) return;

    const player = room.players.get(socket.id);
    if (!player) return;

    const requestedVehicle = data.vehicle
      ? String(data.vehicle)
      : null;

    if (player.vehicle) {
      const vehicle = room.vehicles.get(player.vehicle);

      if (vehicle && vehicle.occupiedBy === socket.id) {
        vehicle.x = Number(data.x) || 0;
        vehicle.y = 0;
        vehicle.z = Number(data.z) || 0;
        vehicle.rot = Number(data.rot) || 0;

        player.x = vehicle.x;
        player.y = 0;
        player.z = vehicle.z;
        player.rot = vehicle.rot;
        player.moving = Boolean(data.moving);
        player.jumping = false;

        socket.to(code).emit("vehicleUpdate", {
          ...vehicle,
          occupied: true
        });
      }
    } else {
      player.x = Number(data.x) || 0;
      player.y = Math.max(0, Math.min(2.5, Number(data.y) || 0));
      player.z = Number(data.z) || 0;
      player.rot = Number(data.rot) || 0;
      player.moving = Boolean(data.moving);
      player.jumping = Boolean(data.jumping);

      if (requestedVehicle) {
        player.vehicle = null;
      }
    }

    socket.to(code).emit("worldUpdate", {
      id: socket.id,
      ...player
    });
  });

  // Sistem pukulan PvP
  socket.on("punch", targetId => {
    const code = socket.data.room;
    const room = rooms.get(code);

    if (!room || !targetId) return;

    const attacker = room.players.get(socket.id);
    const target = room.players.get(String(targetId));

    if (!attacker || !target) return;
    if (attacker === target) return;
    if (attacker.vehicle || target.vehicle) return;
    if (attacker.hp <= 0 || target.hp <= 0) return;

    const now = Date.now();

    if (now - attacker.lastPunch < PUNCH_COOLDOWN) {
      return;
    }

    const dx = target.x - attacker.x;
    const dz = target.z - attacker.z;
    const distance = Math.hypot(dx, dz);

    if (distance > PUNCH_RANGE || distance < 0.01) {
      return;
    }

    // Pastikan target berada di depan arah hadap penyerang.
    const forwardX = Math.sin(attacker.rot);
    const forwardZ = Math.cos(attacker.rot);

    const dot = (
      (dx / distance) * forwardX +
      (dz / distance) * forwardZ
    );

    if (dot < PUNCH_ANGLE) return;

    attacker.lastPunch = now;
    target.hp = Math.max(0, target.hp - PUNCH_DAMAGE);

    io.to(code).emit("playerDamaged", {
      attackerId: socket.id,
      targetId: String(targetId),
      damage: PUNCH_DAMAGE,
      hp: target.hp
    });

    updateRoom(code);

    if (target.hp <= 0) {
      io.to(code).emit("playerKnockedOut", {
        playerId: String(targetId)
      });

      const knockedOutPlayer = target;

      setTimeout(() => {
        const currentRoom = rooms.get(code);
        if (!currentRoom) return;

        const currentPlayer = currentRoom.players.get(String(targetId));

        if (currentPlayer !== knockedOutPlayer) return;
        if (currentPlayer.hp > 0) return;

        currentPlayer.hp = MAX_HP;
        currentPlayer.x = 0;
        currentPlayer.y = 0;
        currentPlayer.z = 5;
        currentPlayer.moving = false;
        currentPlayer.jumping = false;

        updateRoom(code);

        io.to(code).emit("playerRespawned", {
          playerId: String(targetId)
        });
      }, 3000);
    }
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
