const socket = io();
let currentRoom = null;
let isLocal = false;
let isOnlineHost = false;

const LOCAL_DATA = {
  sospechosos: ["El Chef", "La Actriz", "El Médico", "El Jardinero", "El Empresario", "La Periodista"],
  armas: ["Candelabro", "Veneno", "Cuerda", "Cuchillo", "Estatua", "Pistola Silenciada"],
  lugares: ["Cocina", "Biblioteca", "Jardín", "Sótano", "Despacho", "Terraza"]
};

let localState = {};
function getActiveLists() {
  const parseInput = (id, fallback) => {
    const raw = document.getElementById(id).value.split(',').map(x => x.trim()).filter(Boolean);
    return raw.length >= 3 ? raw : fallback;
  };
  return {
    sospechosos: parseInput('custom-suspects', LOCAL_DATA.sospechosos),
    armas: parseInput('custom-weapons', LOCAL_DATA.armas),
    lugares: parseInput('custom-places', LOCAL_DATA.lugares)
  };
}




function showScreen(id) {
  ['screen-home', 'screen-lobby', 'screen-local-pass', 'screen-game', 'screen-vote', 'screen-accusation', 'screen-result'].forEach(s => {
    document.getElementById(s).classList.add('hidden');
  });
  document.getElementById(id).classList.remove('hidden');
}

// ==========================================
// MODO 1 SOLO MÓVIL (LOCAL)
// ==========================================
function startLocalSetup() {
  isLocal = true;
  const victim = document.getElementById('victim-input').value.trim() || "Don Misterio";
  const names = document.getElementById('local-players').value.split(',').map(n => n.trim()).filter(Boolean);

  if (names.length < 3 || names.length > 12) {
    return alert("Introduce entre 3 y 12 nombres separados por comas.");
  }

  const listSize = names.length <= 4 ? 3 : (names.length <= 8 ? 4 : 6);
  const activeData = getActiveLists();
  const suspects = activeData.sospechosos.slice(0, listSize);
  const weapons = activeData.armas.slice(0, listSize);
  const places = activeData.lugares.slice(0, listSize);


  const sCopy = [...suspects], wCopy = [...weapons], pCopy = [...places];
  const solution = {
    suspect: sCopy.splice(Math.floor(Math.random() * sCopy.length), 1)[0],
    weapon: wCopy.splice(Math.floor(Math.random() * wCopy.length), 1)[0],
    place: pCopy.splice(Math.floor(Math.random() * pCopy.length), 1)[0]
  };

  const clues = [
    ...sCopy.map(s => `NO fue ${s}`),
    ...wCopy.map(w => `NO se usó: ${w}`),
    ...pCopy.map(p => `NO ocurrió en: ${p}`)
  ].sort(() => Math.random() - 0.5);

  const killerIndex = Math.floor(Math.random() * names.length);
  const playersData = names.map((name, idx) => {
    if (idx === killerIndex) {
      return { id: idx, name, role: 'ASESINO', solution };
    } else {
      const innocentsCount = names.length - 1;
      const innocentPos = idx < killerIndex ? idx : idx - 1;
      return { id: idx, name, role: 'INOCENTE', clues: clues.filter((_, cIdx) => cIdx % innocentsCount === innocentPos) };
    }
  });

  localState = {
    victim,
    players: playersData,
    killerIndex,
    solution,
    passIndex: 0,
    turnIndex: 0,
    round: 1,
    maxRounds: names.length <= 6 ? 3 : 2,
    lists: { suspects, weapons, places }
  };

  prepareLocalPass();
}

function prepareLocalPass() {
  const player = localState.players[localState.passIndex];
  document.getElementById('pass-title').innerText = `Pasa el móvil a: ${player.name}`;
  document.getElementById('local-secret-box').classList.add('hidden');
  document.getElementById('btn-next-pass').classList.add('hidden');
  document.getElementById('btn-reveal').classList.remove('hidden');
  showScreen('screen-local-pass');
}

function revealLocalRole() {
  const player = localState.players[localState.passIndex];
  const box = document.getElementById('local-secret-box');
  box.innerHTML = renderRoleHTML({ ...player, victim: localState.victim });
  box.classList.remove('hidden');
  document.getElementById('btn-reveal').classList.add('hidden');
  document.getElementById('btn-next-pass').classList.remove('hidden');
}

function nextLocalPass() {
  localState.passIndex++;
  if (localState.passIndex < localState.players.length) {
    prepareLocalPass();
  } else {
    document.getElementById('my-role-card').innerHTML = `<p style="color:#aaa; font-size:0.9rem;">Modo 1 Móvil: Los roles están ocultos. ¡Usad la memoria!</p>`;
    renderNotes(localState.lists);
    updateTurnUI(localState.players, localState.turnIndex, localState.round, localState.maxRounds);
    showScreen('screen-game');
  }
}

// ==========================================
// MODO VARIOS MÓVILES (ONLINE)
// ==========================================
function createOnlineRoom() {
  const playerName = document.getElementById('online-name').value.trim();
  const victimName = document.getElementById('victim-input').value.trim();
  if (!playerName) return alert("Escribe tu nombre");
  isOnlineHost = true;
   socket.emit('createRoom', { playerName, victimName, customLists: getActiveLists() });

}

function joinOnlineRoom() {
  const playerName = document.getElementById('online-name').value.trim();
  const roomCode = document.getElementById('room-code-input').value.trim();
  if (!playerName || !roomCode) return alert("Escribe tu nombre y el código");
  isOnlineHost = false;
  socket.emit('joinRoom', { roomCode, playerName });
}

socket.on('roomCreated', (room) => {
  currentRoom = room;
  document.getElementById('btn-start-online').classList.remove('hidden');
  updateLobby(room);
  showScreen('screen-lobby');
});

socket.on('updateRoom', (room) => {
  currentRoom = room;
  updateLobby(room);
  showScreen('screen-lobby');
});

function updateLobby(room) {
  document.getElementById('lobby-code').innerText = room.code;
  document.getElementById('lobby-victim').innerText = room.victim;
  document.getElementById('lobby-players').innerHTML = room.players.map(p => `<li>${p.name}</li>`).join('');
}

function startOnlineGame() {
  socket.emit('startGame', currentRoom.code);
}

socket.on('roleAssigned', (data) => {
  currentRoom.players = data.players;
  currentRoom.maxRounds = data.maxRounds;
  currentRoom.lists = data.allLists;
  document.getElementById('my-role-card').innerHTML = renderRoleHTML(data);
  renderNotes(data.allLists);
  updateTurnUI(data.players, 0, 1, data.maxRounds);
  showScreen('screen-game');
});

socket.on('turnUpdated', ({ turnIndex, round }) => {
  updateTurnUI(currentRoom.players, turnIndex, round, currentRoom.maxRounds);
});

socket.on('voteProgress', ({ count, total }) => {
  document.getElementById('vote-status').innerText = `Votos recibidos: ${count} de ${total}`;
});

socket.on('killerCaught', ({ killerName, lists }) => {
  setupAccusationScreen(killerName, lists);
});

socket.on('gameOver', (result) => {
  renderFinalResult(result);
});

socket.on('errorMsg', (msg) => alert(msg));
// ==========================================
// TURNOS Y VOTACIÓN (COMPARTIDO)
// ==========================================
function renderRoleHTML(data) {
  if (data.role === 'ASESINO') {
    return `
      <span class="badge killer">ERES EL ASESINO</span>
      <p>Mataste a <strong>${data.victim}</strong>.</p>
      <p><strong>Tu crimen real (miente para ocultarlo):</strong></p>
      <ul>
        <li>Sospechoso: <strong>${data.solution.suspect}</strong></li>
        <li>Arma: <strong>${data.solution.weapon}</strong></li>
        <li>Lugar: <strong>${data.solution.place}</strong></li>
      </ul>`;
  } else {
    const list = data.clues.length ? data.clues.map(c => `<li>${c}</li>`).join('') : '<li>No tienes cartas (eres Detective puro).</li>';
    return `
      <span class="badge innocent">ERES INOCENTE</span>
      <p>Investigas la muerte de <strong>${data.victim}</strong>. <strong>No puedes mentir.</strong></p>
      <p><strong>Tus pistas secretas:</strong></p>
      <ul>${list}</ul>`;
  }
}

function renderNotes(lists) {
  const all = [...lists.suspects, ...lists.weapons, ...lists.places];
  document.getElementById('notes-container').innerHTML = all.map(item => `
    <label><input type="checkbox" style="width:auto; margin-right:8px;"> ${item}</label>
  `).join('');
}

function advanceTurn() {
  if (isLocal) {
    localState.turnIndex++;
    if (localState.turnIndex >= localState.players.length) {
      localState.turnIndex = 0;
      localState.round++;
    }
    updateTurnUI(localState.players, localState.turnIndex, localState.round, localState.maxRounds);
  } else {
    socket.emit('nextTurn', currentRoom.code);
  }
}

function updateTurnUI(players, turnIndex, round, maxRounds) {
  const banner = document.getElementById('turn-banner');
  if (round > maxRounds) {
    banner.innerHTML = `<strong style="color:#ff4757;">¡FIN DEL INTERROGATORIO!</strong><br>Debatid 1 minuto antes de votar.`;
    document.getElementById('btn-next-turn').classList.add('hidden');
    document.getElementById('btn-go-vote').classList.remove('hidden');
    return;
  }
  const current = players[turnIndex];
  const next = players[(turnIndex + 1) % players.length];
  banner.innerHTML = `
    <div>Ronda <strong>${round} de ${maxRounds}</strong></div>
    <div style="font-size:1.1rem; margin-top:4px;">🎙️ Pregunta: <strong>${current.name}</strong></div>
    <div style="font-size:0.85rem; color:#bbb;">(Sugerencia: pregunta a ${next.name} u otro jugador)</div>
  `;
}

// PASO 1: PANTALLA DE VOTACIÓN
function openVotingScreen() {
  const container = document.getElementById('vote-options');
  const instruction = document.getElementById('vote-instruction');
  document.getElementById('vote-status').innerText = '';

  if (isLocal) {
    instruction.innerText = "A la cuenta de tres, señalad con el dedo a quién creéis que es el Asesino. Pulsa el nombre de la persona más votada:";
    container.innerHTML = localState.players.map((p, idx) => `
      <button class="vote-btn" onclick="resolveLocalVote(${idx})">
        <span>👤 ${p.name}</span> <span>Seleccionar ➡️</span>
      </button>
    `).join('');
  } else {
    instruction.innerText = "Vota en secreto en tu móvil a quién crees que está mintiendo:";
    container.innerHTML = currentRoom.players.map(p => `
      <button class="vote-btn" onclick="submitOnlineVote('${p.id}', this)">
        <span>👤 ${p.name}</span> <span>Votar 🗳️</span>
      </button>
    `).join('');
  }
  showScreen('screen-vote');
}

function submitOnlineVote(targetId, btnElement) {
  document.querySelectorAll('.vote-btn').forEach(b => b.disabled = true);
  btnElement.style.background = '#ff4757';
  socket.emit('castVote', { roomCode: currentRoom.code, targetId });
}

function resolveLocalVote(votedIndex) {
  const killer = localState.players[localState.killerIndex];
  if (votedIndex !== localState.killerIndex) {
    renderFinalResult({
      winner: 'ASESINO',
      reason: `Señalasteis a ${localState.players[votedIndex].name}, pero el verdadero Asesino era ${killer.name}.`,
      killerName: killer.name,
      solution: localState.solution,
      victim: localState.victim
    });
  } else {
    setupAccusationScreen(killer.name, localState.lists);
  }
}

// PASO 2: ACUSACIÓN FINAL
function setupAccusationScreen(killerName, lists) {
  document.getElementById('accusation-intro').innerHTML = `¡Atrapasteis a <strong>${killerName}</strong>! Ahora tenéis 30 segundos para acordar los 3 detalles del crimen:`;

  document.getElementById('acc-suspect').innerHTML = lists.suspects.map(s => `<option value="${s}">${s}</option>`).join('');
  document.getElementById('acc-weapon').innerHTML = lists.weapons.map(w => `<option value="${w}">${w}</option>`).join('');
  document.getElementById('acc-place').innerHTML = lists.places.map(p => `<option value="${p}">${p}</option>`).join('');

  if (!isLocal && !isOnlineHost) {
    document.getElementById('accusation-form').classList.add('hidden');
    document.getElementById('accusation-wait').classList.remove('hidden');
  } else {
    document.getElementById('accusation-form').classList.remove('hidden');
    document.getElementById('accusation-wait').classList.add('hidden');
  }
  showScreen('screen-accusation');
}

function confirmAccusation() {
  const guess = {
    suspect: document.getElementById('acc-suspect').value,
    weapon: document.getElementById('acc-weapon').value,
    place: document.getElementById('acc-place').value
  };

  if (isLocal) {
    const killer = localState.players[localState.killerIndex];
    const isCorrect =
      guess.suspect === localState.solution.suspect &&
      guess.weapon === localState.solution.weapon &&
      guess.place === localState.solution.place;

    renderFinalResult({
      winner: isCorrect ? 'INOCENTES' : 'ASESINO',
      reason: isCorrect
        ? '¡Atrapasteis al Asesino y resolvisteis el crimen por completo!'
        : `Atrapasteis a ${killer.name}, pero fallasteis en la reconstrucción del crimen.`,
      killerName: killer.name,
      solution: localState.solution,
      victim: localState.victim
    });
  } else {
    socket.emit('submitAccusation', { roomCode: currentRoom.code, guess });
  }
}

// PANTALLA FINAL
function renderFinalResult(res) {
  const title = document.getElementById('result-title');
  if (res.winner === 'INOCENTES') {
    title.innerText = '🎉 ¡GANAN LOS INOCENTES!';
    title.style.color = '#2ed573';
  } else {
    title.innerText = '🔪 ¡GANA EL ASESINO!';
    title.style.color = '#ff4757';
  }

  document.getElementById('result-reason').innerText = res.reason;
  document.getElementById('result-solution').innerHTML = `
    <li>Víctima: <strong>${res.victim}</strong></li>
    <li>Jugador Asesino: <strong>${res.killerName}</strong></li>
    <li>Sospechoso ejecutante: <strong>${res.solution.suspect}</strong></li>
    <li>Arma utilizada: <strong>${res.solution.weapon}</strong></li>
    <li>Lugar del crimen: <strong>${res.solution.place}</strong></li>
  `;
  showScreen('screen-result');
}
