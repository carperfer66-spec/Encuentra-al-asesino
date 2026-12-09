const socket = io();
socket.on('connect', () => {
  if (!isLocal && currentRoom && currentRoom.code) {
    socket.emit('syncRoom', { roomCode: currentRoom.code });
  }
});

let currentRoom = null;
let isLocal = false;

// Identificador único por pestaña/dispositivo
let myPlayerId = sessionStorage.getItem('coartada_pid');
if (!myPlayerId) {
  myPlayerId = 'p_' + Math.random().toString(36).substring(2, 10) + '_' + Date.now();
  sessionStorage.setItem('coartada_pid', myPlayerId);
}

const LOCAL_DATA = {
  sospechosos: ["El Chef", "La Actriz", "El Médico", "El Jardinero", "El Empresario", "La Periodista"],
  armas: ["Candelabro", "Veneno", "Cuerda", "Cuchillo", "Estatua", "Pistola Silenciada"],
  lugares: ["Cocina", "Biblioteca", "Jardín", "Sótano", "Despacho", "Terraza"]
};

let localState = {};

function getActiveLists() {
  const parseInput = (id, fallback) => {
    const el = document.getElementById(id);
    if (!el) return fallback;
    const raw = el.value.split(',').map(x => x.trim()).filter(Boolean);
    return raw.length >= 3 ? raw : fallback;
  };
  return {
    sospechosos: parseInput('custom-suspects', LOCAL_DATA.sospechosos),
    armas: parseInput('custom-weapons', LOCAL_DATA.armas),
    lugares: parseInput('custom-places', LOCAL_DATA.lugares)
  };
}

function showScreen(id) {
  ['screen-home', 'screen-lobby', 'screen-local-pass', 'screen-game', 'screen-accusation', 'screen-result'].forEach(s => {
    const el = document.getElementById(s);
    if (el) el.classList.add('hidden');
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
    lists: { suspects, weapons, places },
    accIndex: 0,
    localWinners: []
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
  isLocal = false;
  const playerName = document.getElementById('online-name').value.trim();
  const victimName = document.getElementById('victim-input').value.trim();
  if (!playerName) return alert("Escribe tu nombre");
  socket.emit('createRoom', { playerName, playerId: myPlayerId, victimName, customLists: getActiveLists() });
}

function joinOnlineRoom() {
  isLocal = false;
  const playerName = document.getElementById('online-name').value.trim();
  const roomCode = document.getElementById('room-code-input').value.trim();
  if (!playerName || !roomCode) return alert("Escribe tu nombre y el código");
  socket.emit('joinRoom', { roomCode, playerName, playerId: myPlayerId });
}

socket.on('roomCreated', (room) => {
  currentRoom = room;
  document.getElementById('btn-start-online').classList.remove('hidden');
  updateLobby(room);
  showScreen('screen-lobby');
});

socket.on('updateRoom', (room) => {
  currentRoom = room;
  if (room.hostPlayerId === myPlayerId) {
    document.getElementById('btn-start-online').classList.remove('hidden');
  }
  updateLobby(room);
  showScreen('screen-lobby');
});

function updateLobby(room) {
  document.getElementById('lobby-code').innerText = room.code;
  document.getElementById('lobby-victim').innerText = room.victim;
  document.getElementById('lobby-players').innerHTML = room.players.map(p => `<li>${p.name}</li>`).join('');
}

function startOnlineGame() {
  if (!currentRoom || !currentRoom.code) {
    return alert("Error: no hay código de sala.");
  }
  socket.emit('startGame', { roomCode: currentRoom.code });
}

socket.on('gameStarted', (data) => {
  socket.emit('syncRoom', { roomCode: currentRoom?.code });
  const myData = data.assignments[myPlayerId];
  if (!myData) return alert("No se encontró tu rol en la sala.");

  currentRoom.players = data.players;
  currentRoom.maxRounds = data.maxRounds;
  currentRoom.lists = data.allLists;

  document.getElementById('my-role-card').innerHTML = renderRoleHTML({
    ...myData,
    victim: data.victim
  });
  renderNotes(data.allLists);
  updateTurnUI(data.players, data.turnIndex, data.round, data.maxRounds);
  showScreen('screen-game');
});

socket.on('turnUpdated', ({ turnIndex, round }) => {
  if (!currentRoom || !currentRoom.players) return;
  updateTurnUI(currentRoom.players, turnIndex, round, currentRoom.maxRounds);
});

socket.on('accusationProgress', ({ count, total }) => {
  document.getElementById('accusation-status').innerText = `Acusaciones enviadas: ${count} de ${total}`;
});

socket.on('gameOver', (result) => {
  renderFinalResult(result);
});

socket.on('errorMsg', (msg) => alert(msg));
// ==========================================
// TURNOS Y ACUSACIÓN INDIVIDUAL (COMPARTIDO)
// ==========================================
function renderRoleHTML(data) {
  if (data.role === 'ASESINO') {
    return `
      <span class="badge killer">ERES EL CÓMPLICE</span>
      <p>Eres Cómplice de la muerte de <strong>${data.victim}</strong>.</p>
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
    socket.emit('nextTurn', { roomCode: currentRoom?.code });
  }
}

function updateTurnUI(players, turnIndex, round, maxRounds) {
  const banner = document.getElementById('turn-banner');
  if (round > maxRounds) {
    banner.innerHTML = `<strong style="color:#ff4757;">¡FIN DEL INTERROGATORIO!</strong><br>Cada jugador debe enviar ahora su acusación secreta.`;
    document.getElementById('btn-next-turn').classList.add('hidden');
    document.getElementById('btn-go-vote').classList.remove('hidden');
    document.getElementById('btn-go-vote').innerText = 'Hacer mi Acusación Final 🎯';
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

// PANTALLA DE ACUSACIÓN INDIVIDUAL
function openVotingScreen() {
  const lists = isLocal ? localState.lists : currentRoom.lists;
  document.getElementById('acc-suspect').innerHTML = lists.suspects.map(s => `<option value="${s}">${s}</option>`).join('');
  document.getElementById('acc-weapon').innerHTML = lists.weapons.map(w => `<option value="${w}">${w}</option>`).join('');
  document.getElementById('acc-place').innerHTML = lists.places.map(p => `<option value="${p}">${p}</option>`).join('');
  document.getElementById('accusation-status').innerText = '';
  document.getElementById('accusation-form').classList.remove('hidden');

  if (isLocal) {
    localState.accIndex = 0;
    localState.localWinners = [];
    prepareLocalAccusationPass();
  } else {
    document.getElementById('acc-title').innerText = '🎯 Tu Acusación Secreta';
    document.getElementById('acc-subtitle').innerText = 'Elige las 3 claves del crimen. Gana quien acierte las tres:';
    showScreen('screen-accusation');
  }
}

function prepareLocalAccusationPass() {
  const player = localState.players[localState.accIndex];
  document.getElementById('acc-title').innerText = `🎯 Turno secreto de: ${player.name}`;
  document.getElementById('acc-subtitle').innerText = 'Que nadie mire la pantalla. Elige tus 3 sospechas:';
  showScreen('screen-accusation');
}

function confirmAccusation() {
  const guess = {
    suspect: document.getElementById('acc-suspect').value,
    weapon: document.getElementById('acc-weapon').value,
    place: document.getElementById('acc-place').value
  };

  if (isLocal) {
    const player = localState.players[localState.accIndex];
    const isCorrect =
      guess.suspect === localState.solution.suspect &&
      guess.weapon === localState.solution.weapon &&
      guess.place === localState.solution.place;

    if (isCorrect && localState.accIndex !== localState.killerIndex) {
      localState.localWinners.push(player.name);
    }

    localState.accIndex++;
    if (localState.accIndex < localState.players.length) {
      prepareLocalAccusationPass();
    } else {
      const killer = localState.players[localState.killerIndex];
      renderFinalResult({
        winners: localState.localWinners,
        killerName: killer.name,
        solution: localState.solution,
        victim: localState.victim
      });
    }
  } else {
    document.getElementById('accusation-form').classList.add('hidden');
    document.getElementById('accusation-status').innerText = 'Acusación enviada. Esperando al resto de jugadores...';
    socket.emit('submitIndividualAccusation', { roomCode: currentRoom?.code, playerId: myPlayerId, guess });
  }
}

// PANTALLA FINAL
function renderFinalResult(res) {
  const title = document.getElementById('result-title');
  const winnersBox = document.getElementById('result-winners-box');

  if (res.winners && res.winners.length > 0) {
    title.innerText = '🎉 ¡CASO RESUELTO!';
    title.style.color = '#2ed573';
    winnersBox.innerHTML = `<p><strong>Ganadores (acertaron las 3 claves):</strong></p><p style="color:#2ed573; font-size:1.2rem; font-weight:bold;">🏆 ${res.winners.join(', ')}</p>`;
  } else {
    title.innerText = '🕵️‍♂️ ¡GANA EL CÓMPLICE!';
    title.style.color = '#ff4757';
    winnersBox.innerHTML = `<p>Nadie logró acertar las 3 claves del crimen. <strong>${res.killerName}</strong> logró encubrir al culpable.</p>`;
  }

  document.getElementById('result-solution').innerHTML = `
    <li>Víctima: <strong>${res.victim}</strong></li>
    <li>Jugador Cómplice: <strong>${res.killerName}</strong></li>
    <li>Asesino real: <strong>${res.solution.suspect}</strong></li>
    <li>Arma utilizada: <strong>${res.solution.weapon}</strong></li>
    <li>Lugar del crimen: <strong>${res.solution.place}</strong></li>
  `;
  showScreen('screen-result');
}

