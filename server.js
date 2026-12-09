const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  pingTimeout: 60000,
  pingInterval: 25000
});

app.use(express.static(path.join(__dirname, 'public')));
// Generar iconos PNG mínimos para que Android permita instalar la PWA
app.get(['/icon-192.png', '/icon-512.png'], (req, res) => {
  // PNG rojo (#ff4757) válido de 1x1 escalable por el navegador
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const img = Buffer.from(pngBase64, 'base64');
  res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Length': img.length
  });
  res.end(img);
});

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
    socket.on('syncRoom', ({ roomCode }) => {
    const code = roomCode?.toUpperCase().trim();
    if (code && rooms[code]) {
      socket.join(code);
    }
  });

  socket.on('createRoom', ({ playerName, playerId, victimName, customLists }) => {
    const roomCode = generateRoomCode();
    rooms[roomCode] = {
      code: roomCode,
      victim: victimName || "Don Misterio",
      hostPlayerId: playerId,
      players: [{ playerId, name: playerName }],
      started: false,
      turnIndex: 0,
      round: 1,
      accusations: {},
      solution: null,
      killerPlayerId: null,
      lists: null,
      customLists: customLists || null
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
    } else {
      room.players.push({ playerId, name: playerName });
    }

    socket.join(code);
    io.to(code).emit('updateRoom', room);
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

    const count = room.players.length;
    const listSize = count <= 4 ? 3 : (count <= 8 ? 4 : 6);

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

    // Emitir a toda la sala a la vez
    io.to(code).emit('gameStarted', {
      victim: room.victim,
      allLists: room.lists,
      players: room.players,
      maxRounds,
      turnIndex: 0,
      round: 1,
      assignments
    });
  });

  socket.on('nextTurn', ({ roomCode }) => {
    const code = roomCode?.toUpperCase().trim();
    const room = rooms[code];
    if (!room) return;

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
      const winners = [];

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
