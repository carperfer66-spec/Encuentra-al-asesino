const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const zlib = require('zlib');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  pingTimeout: 60000,
  pingInterval: 25000
});

function createAppIconPNG(size) {
  const width = size, height = size;
  const raw = Buffer.alloc((width * 3 + 1) * height);

  const cx = size * 0.44;
  const cy = size * 0.44;
  const rOuter = size * 0.24;
  const rInner = size * 0.16;
  const handleStart = size * 0.59;
  const handleEnd = size * 0.80;
  const handleThickness = size * 0.045;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 3;
      let r = 18, g = 18, b = 18;

      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist >= rInner && dist <= rOuter) {
        r = 255; g = 71; b = 87;
      } else if (dist < rInner) {
        r = 30; g = 39; b = 46;
        const refDx = x - (cx - rInner * 0.4);
        const refDy = y - (cy - rInner * 0.4);
        if (Math.sqrt(refDx * refDx + refDy * refDy) < rInner * 0.22) {
          r = 245; g = 246; b = 250;
        }
      }

      if (x >= handleStart && x <= handleEnd && y >= handleStart && y <= handleEnd) {
        if (Math.abs(x - y) <= handleThickness) {
          r = 255; g = 71; b = 87;
        }
      }

      raw[px] = r; raw[px + 1] = g; raw[px + 2] = b;
    }
  }
  const compressed = zlib.deflateSync(raw);

  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c;
  }
  function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const name = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
    return Buffer.concat([len, name, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

app.get('/icon-192.png', (req, res) => res.type('png').send(createAppIconPNG(192)));
app.get('/icon-512.png', (req, res) => res.type('png').send(createAppIconPNG(512)));

app.get('/manifest.json', (req, res) => {
  res.json({
    id: "/",
    name: "Coartada Express",
    short_name: "Coartada",
    description: "Juego de deducción tipo Cluedo para 3-12 jugadores",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#121212",
    theme_color: "#ff4757",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }
    ]
  });
});

app.get('/sw.js', (req, res) => {
  res.type('application/javascript').send(`
    self.addEventListener('install', (e) => self.skipWaiting());
    self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));
    self.addEventListener('fetch', (e) => e.respondWith(fetch(e.request)));
  `);
});

app.use(express.static(path.join(__dirname, 'public')));

const DATA = {
  sospechosos: ["El Chef", "La Actriz", "El Médico", "El Jardinero", "El Empresario", "La Periodista"],
  armas: ["Candelabro", "Veneno", "Cuerda", "Cuchillo", "Estatua", "Pistola Silenciada"],
  lugares: ["Cocina", "Biblioteca", "Jardín", "Sótano", "Despacho", "Terraza"]
};
const rooms = {};

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}
io.on('connection', (socket) => {
  socket.on('syncRoom', ({ roomCode, playerId }) => {
    const code = roomCode?.toUpperCase().trim();
    if (code && rooms[code]) {
      socket.join(code);
      if (playerId) {
        const p = rooms[code].players.find(pl => pl.playerId === playerId);
        if (p) p.socketId = socket.id;
      }
    }
  });
  socket.on('reconnectGame', ({ roomCode, playerId }) => {
    const code = roomCode?.toUpperCase().trim();
    const room = rooms[code];
    if (!room) return socket.emit('reconnectFailed');

    const player = room.players.find(p => p.playerId === playerId);
    if (!player) return socket.emit('reconnectFailed');

    player.socketId = socket.id;
    socket.join(code);

    if (!room.started) {
      socket.emit('updateRoom', room);
    } else {
      socket.emit('gameReconnected', {
        room,
        assignment: room.assignments ? room.assignments[playerId] : null,
        hasVoted: Boolean(room.accusations && room.accusations[playerId]),
        accCount: Object.keys(room.accusations || {}).length
      });
    }
  });

  socket.on('createRoom', ({ playerName, playerId, victimName, customLists, difficulty, onlineType }) => {
    const roomCode = generateRoomCode();
    rooms[roomCode] = {
      code: roomCode,
      victim: victimName || "Don Misterio",
      onlineType: onlineType || 'voice',
      hostPlayerId: playerId,
      players: [{ playerId, name: playerName, socketId: socket.id }],
      started: false,
      turnIndex: 0,
      round: 1,
      activeQuery: null,
      accusations: {},
      solution: null,
      killerPlayerId: null,
      lists: null,
      customLists: customLists || null,
      difficulty: difficulty || 'auto'
    };

    socket.join(roomCode);
    socket.emit('roomCreated', rooms[roomCode]);
  });

  socket.on('joinRoom', ({ roomCode, playerName, playerId }) => {
    const code = roomCode?.toUpperCase().trim();
    const room = rooms[code];
    if (!room) return socket.emit('errorMsg', 'Sala no encontrada');
    if (room.started) return socket.emit('errorMsg', 'La partida ya ha empezado');
    if (room.players.length >= 12) return socket.emit('errorMsg', 'Sala llena (máx. 12)');

    const existing = room.players.find(p => p.playerId === playerId);
    if (existing) {
      existing.name = playerName;
      existing.socketId = socket.id;
    } else {
      room.players.push({ playerId, name: playerName, socketId: socket.id });
    }

    socket.join(code);
    io.to(code).emit('updateRoom', room);
  });

  socket.on('disconnect', () => {
    for (const code in rooms) {
      const room = rooms[code];
      if (!room.started) {
        const prevLen = room.players.length;
        room.players = room.players.filter(p => p.socketId !== socket.id);
        if (room.players.length === 0) {
          delete rooms[code];
        } else if (room.players.length !== prevLen) {
          if (!room.players.some(p => p.playerId === room.hostPlayerId)) {
            room.hostPlayerId = room.players[0].playerId;
          }
          io.to(code).emit('updateRoom', room);
        }
      }
    }
  });

  socket.on('startGame', ({ roomCode }) => {
    const code = roomCode?.toUpperCase().trim();
    const room = rooms[code];
    if (!room) return socket.emit('errorMsg', 'Sala no encontrada. Recarga la página.');
    if (room.players.length < 3) return socket.emit('errorMsg', 'Se necesitan al menos 3 jugadores.');

    room.started = true;
    room.accusations = {};
    room.turnIndex = 0;
    room.round = 1;
    room.activeQuery = null;

    const count = room.players.length;
    const diff = room.difficulty || 'auto';
    const listSize = diff === 'auto' ? (count <= 4 ? 3 : (count <= 8 ? 4 : 6)) : parseInt(diff);

    const sourceData = room.customLists || DATA;
    const suspects = [...sourceData.sospechosos].slice(0, listSize);
    const weapons = [...sourceData.armas].slice(0, listSize);
    const places = [...sourceData.lugares].slice(0, listSize);

    room.lists = {
      suspects: [...suspects],
      weapons: [...weapons],
      places: [...places]
    };

    room.solution = {
      suspect: suspects.splice(Math.floor(Math.random() * suspects.length), 1)[0],
      weapon: weapons.splice(Math.floor(Math.random() * weapons.length), 1)[0],
      place: places.splice(Math.floor(Math.random() * places.length), 1)[0]
    };

    let clues = [
      ...suspects.map(s => `NO fue ${s}`),
      ...weapons.map(w => `NO se usó: ${w}`),
      ...places.map(p => `NO ocurrió en: ${p}`)
    ].sort(() => Math.random() - 0.5);

    const killerIndex = Math.floor(Math.random() * count);
    room.killerPlayerId = room.players[killerIndex].playerId;
    const maxRounds = count <= 6 ? 3 : 2;

    const assignments = {};
    room.players.forEach((player, idx) => {
      if (idx === killerIndex) {
        assignments[player.playerId] = {
          role: 'ASESINO',
          solution: room.solution
        };
      } else {
        const innocentsCount = count - 1;
        const innocentPos = idx < killerIndex ? idx : idx - 1;
        const myClues = clues.filter((_, cIdx) => cIdx % innocentsCount === innocentPos);
        assignments[player.playerId] = {
          role: 'INOCENTE',
          clues: myClues
        };
      }
    });
    room.assignments = assignments;
    room.maxRounds = maxRounds;

    io.to(code).emit('gameStarted', {
      victim: room.victim,
      onlineType: room.onlineType,
      allLists: room.lists,
      players: room.players,
      maxRounds,
      turnIndex: 0,
      round: 1,
      assignments
    });
  });

  socket.on('askDigitalTriple', ({ roomCode, askerId, targetId, suspect, weapon, place }) => {
    const code = roomCode?.toUpperCase().trim();
    const room = rooms[code];
    if (!room) return;

    const asker = room.players.find(p => p.playerId === askerId);
    const target = room.players.find(p => p.playerId === targetId);
    if (!asker || !target) return;

    room.activeQuery = { askerId, askerName: asker.name, targetId, targetName: target.name, suspect, weapon, place };
    io.to(code).emit('digitalQuestionAsked', room.activeQuery);
  });

  socket.on('answerDigitalTriple', ({ roomCode, replyText, hasClue }) => {
    const code = roomCode?.toUpperCase().trim();
    const room = rooms[code];
    if (!room || !room.activeQuery) return;

    const q = room.activeQuery;
    const askerPlayer = room.players.find(p => p.playerId === q.askerId);

    io.to(code).emit('digitalQuestionAnsweredPublic', {
      askerName: q.askerName,
      targetName: q.targetName,
      suspect: q.suspect,
      weapon: q.weapon,
      place: q.place,
      hasClue
    });

    if (askerPlayer && askerPlayer.socketId) {
      io.to(askerPlayer.socketId).emit('digitalSecretClue', {
        targetName: q.targetName,
        replyText
      });
    }

    room.activeQuery = null;
  });

  socket.on('nextTurn', ({ roomCode }) => {
    const code = roomCode?.toUpperCase().trim();
    const room = rooms[code];
    if (!room) return;

    room.activeQuery = null;
    room.turnIndex++;
    if (room.turnIndex >= room.players.length) {
      room.turnIndex = 0;
      room.round++;
    }
    io.to(code).emit('turnUpdated', {
      turnIndex: room.turnIndex,
      round: room.round
    });
  });

  socket.on('submitIndividualAccusation', ({ roomCode, playerId, guess }) => {
    const code = roomCode?.toUpperCase().trim();
    const room = rooms[code];
    if (!room) return;

    room.accusations[playerId] = guess;
    const count = Object.keys(room.accusations).length;
    io.to(code).emit('accusationProgress', { count, total: room.players.length });

    if (count === room.players.length) {
      const killerPlayer = room.players.find(p => p.playerId === room.killerPlayerId);
      const winners = new Array();

      room.players.forEach(p => {
        if (p.playerId === room.killerPlayerId) return;
        const g = room.accusations[p.playerId];
        if (
          g &&
          g.suspect === room.solution.suspect &&
          g.weapon === room.solution.weapon &&
          g.place === room.solution.place
        ) {
          winners.push(p.name);
        }
      });

      io.to(code).emit('gameOver', {
        winners,
        killerName: killerPlayer.name,
        solution: room.solution,
        victim: room.victim
      });
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor activo en puerto ${PORT}`));
