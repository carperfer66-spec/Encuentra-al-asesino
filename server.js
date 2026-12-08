const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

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
socket.on('createRoom', ({ playerName, victimName, customLists }) => {
 const roomCode = generateRoomCode();
 rooms[roomCode] = {
   code: roomCode,
   victim: victimName || "Don Misterio",
   host: socket.id,
   players: [{ id: socket.id, name: playerName }],
   started: false,
   turnIndex: 0,
   round: 1,
   votes: {},
   solution: null,
   killerId: null,
   lists: null,
   customLists: customLists || null
 };
 socket.join(roomCode);
 socket.emit('roomCreated', rooms[roomCode]);
});




  socket.on('joinRoom', ({ roomCode, playerName }) => {
    const room = rooms[roomCode?.toUpperCase()];
    if (!room) return socket.emit('errorMsg', 'Sala no encontrada');
    if (room.started) return socket.emit('errorMsg', 'La partida ya ha empezado');
    if (room.players.length >= 12) return socket.emit('errorMsg', 'Sala llena (máx. 12)');

    room.players.push({ id: socket.id, name: playerName });
    socket.join(room.code);
    io.to(room.code).emit('updateRoom', room);
  });

  socket.on('startGame', (roomCode) => {
    const room = rooms[roomCode];
    if (!room || room.host !== socket.id || room.players.length < 3) return;

    room.started = true;
    room.votes = {};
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
    room.killerId = room.players[killerIndex].id;
    const maxRounds = count <= 6 ? 3 : 2;

    room.players.forEach((player, idx) => {
      if (idx === killerIndex) {
        io.to(player.id).emit('roleAssigned', {
          role: 'ASESINO',
          victim: room.victim,
          solution: room.solution,
          allLists: room.lists,
          players: room.players,
          maxRounds,
          hostId: room.host
        });
      } else {
        const innocentsCount = count - 1;
        const innocentPos = idx < killerIndex ? idx : idx - 1;
        const myClues = clues.filter((_, cIdx) => cIdx % innocentsCount === innocentPos);

        io.to(player.id).emit('roleAssigned', {
          role: 'INOCENTE',
          victim: room.victim,
          clues: myClues,
          allLists: room.lists,
          players: room.players,
          maxRounds,
          hostId: room.host
        });
      }
    });
  });

  socket.on('nextTurn', (roomCode) => {
    const room = rooms[roomCode];
    if (!room) return;
    room.turnIndex++;
    if (room.turnIndex >= room.players.length) {
      room.turnIndex = 0;
      room.round++;
    }
    io.to(room.code).emit('turnUpdated', { turnIndex: room.turnIndex, round: room.round });
  });

  // Paso 1: Recibir votos en modo online
  socket.on('castVote', ({ roomCode, targetId }) => {
    const room = rooms[roomCode];
    if (!room) return;
    room.votes[socket.id] = targetId;

    const totalVotes = Object.keys(room.votes).length;
    io.to(room.code).emit('voteProgress', { count: totalVotes, total: room.players.length });

    if (totalVotes === room.players.length) {
      const tally = {};
      Object.values(room.votes).forEach(id => {
        tally[id] = (tally[id] || 0) + 1;
      });

      let maxVotes = 0;
      let topCandidates = [];
      for (const [id, count] of Object.entries(tally)) {
        if (count > maxVotes) {
          maxVotes = count;
          topCandidates = [id];
        } else if (count === maxVotes) {
          topCandidates.push(id);
        }
      }

      const killerPlayer = room.players.find(p => p.id === room.killerId);
      const caughtKiller = topCandidates.length === 1 && topCandidates[0] === room.killerId;

      if (!caughtKiller) {
        io.to(room.code).emit('gameOver', {
          winner: 'ASESINO',
          reason: topCandidates.length > 1
            ? 'Hubo empate en la votación. El Asesino escapa.'
            : `Votasteis a la persona equivocada. El Asesino era ${killerPlayer.name}.`,
          killerName: killerPlayer.name,
          solution: room.solution,
          victim: room.victim
        });
      } else {
        io.to(room.code).emit('killerCaught', {
          killerName: killerPlayer.name,
          lists: room.lists
        });
      }
    }
  });

  // Paso 2: Comprobar acusación final en modo online
  socket.on('submitAccusation', ({ roomCode, guess }) => {
    const room = rooms[roomCode];
    if (!room) return;

    const killerPlayer = room.players.find(p => p.id === room.killerId);
    const isCorrect =
      guess.suspect === room.solution.suspect &&
      guess.weapon === room.solution.weapon &&
      guess.place === room.solution.place;

    io.to(room.code).emit('gameOver', {
      winner: isCorrect ? 'INOCENTES' : 'ASESINO',
      reason: isCorrect
        ? '¡Atrapasteis al Asesino y resolvisteis el crimen por completo!'
        : `Atrapasteis a ${killerPlayer.name}, pero fallasteis en los detalles del crimen.`,
      killerName: killerPlayer.name,
      solution: room.solution,
      victim: room.victim,
      guess
    });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor activo en puerto ${PORT}`));
