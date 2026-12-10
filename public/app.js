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
// ==========================================
// EFECTOS DE SONIDO (MISTERIO)
// ==========================================
let coartadaSoundOn = true;
let coartadaAudioCtx = null;

function toggleCoartadaSound() {
  coartadaSoundOn = !coartadaSoundOn;
  const btn = document.getElementById('btn-sound-coartada');
  if (btn) {
    btn.innerText = coartadaSoundOn ? '🔊 Sonido' : '🔇 Silencio';
    btn.style.background = coartadaSoundOn ? '#3742fa' : '#57606f';
  }
  if (coartadaSoundOn) playCoartadaTone(520, 0.08, 'sine');
}

function playCoartadaTone(freq, duration, type = 'sine', delay = 0) {
  if (!coartadaSoundOn) return;
  try {
    if (!coartadaAudioCtx) coartadaAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (coartadaAudioCtx.state === 'suspended') coartadaAudioCtx.resume();

    const osc = coartadaAudioCtx.createOscillator();
    const gain = coartadaAudioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, coartadaAudioCtx.currentTime + delay);

    gain.gain.setValueAtTime(0.14, coartadaAudioCtx.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, coartadaAudioCtx.currentTime + delay + duration);

    osc.connect(gain);
    gain.connect(coartadaAudioCtx.destination);
    osc.start(coartadaAudioCtx.currentTime + delay);
    osc.stop(coartadaAudioCtx.currentTime + delay + duration);
  } catch (e) {}
}

function soundPencilTick() {
  playCoartadaTone(800, 0.04, 'triangle', 0);
}

function soundTurnMystery() {
  playCoartadaTone(330, 0.12, 'sine', 0);      // Mi
  playCoartadaTone(392, 0.16, 'sine', 0.10);   // Sol
}

function soundVictoryInnocents() {
  playCoartadaTone(523.25, 0.12, 'triangle', 0);    // Do
  playCoartadaTone(659.25, 0.12, 'triangle', 0.12); // Mi
  playCoartadaTone(783.99, 0.28, 'triangle', 0.24); // Sol
}

function soundVictoryKiller() {
  playCoartadaTone(220, 0.20, 'sawtooth', 0);       // La grave
  playCoartadaTone(155.56, 0.35, 'sawtooth', 0.18); // Mi bemol grave (tritono de suspense)
}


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

  const diffVal = document.getElementById('difficulty-select').value;
  const listSize = diffVal === 'auto' ? (names.length <= 4 ? 3 : (names.length <= 8 ? 4 : 6)) : parseInt(diffVal);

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
    isBotMode = false;
    document.getElementById('my-role-card').innerHTML = `<p style="color:#aaa; font-size:0.9rem;">Modo 1 Móvil: Los roles están ocultos. ¡Usad la memoria!</p>`;
    localState.playerNotes = {}; // Aquí guardaremos las notas separadas de cada jugador
    setupRoleVisibility();
    setupNotesVisibility();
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
  const difficulty = document.getElementById('difficulty-select').value;
  if (!playerName) return alert("Escribe tu nombre");
  socket.emit('createRoom', { playerName, playerId: myPlayerId, victimName, customLists: getActiveLists(), difficulty });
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
  setupRoleVisibility();
  setupNotesVisibility(); 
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
function setupRoleVisibility() {
  const btn = document.getElementById('btn-toggle-role');
  const card = document.getElementById('my-role-card');
  if (!btn || !card) return;

  card.classList.add('hidden');
  btn.style.background = '#2f3542';

  if (isLocal && !isBotMode) {
    const currentPlayer = localState.players[localState.turnIndex];
    btn.innerText = `🕵️‍♂️ Ver Rol Secreto de ${currentPlayer.name}`;
  } else {
    btn.innerText = `🕵️‍♂️ Ver mi Rol y Pistas Secretas`;
  }
}

function toggleMyRole() {
  const btn = document.getElementById('btn-toggle-role');
  const card = document.getElementById('my-role-card');

  if (card.classList.contains('hidden')) {
    if (isLocal && !isBotMode) {
      const currentPlayer = localState.players[localState.turnIndex];
      card.innerHTML = renderRoleHTML({ ...currentPlayer, victim: localState.victim });
    }
    card.classList.remove('hidden');
    btn.innerText = `🙈 Ocultar Rol Secreto`;
    btn.style.background = '#ff4757';
  } else {
    card.classList.add('hidden');
    btn.style.background = '#2f3542';
    if (isLocal && !isBotMode) {
      const currentPlayer = localState.players[localState.turnIndex];
      btn.innerText = `🕵️‍♂️ Ver Rol Secreto de ${currentPlayer.name}`;
    } else {
      btn.innerText = `🕵️‍♂️ Ver mi Rol y Pistas Secretas`;
    }
  }
}


function setupNotesVisibility() {
  const toggleBtn = document.getElementById('btn-toggle-notes');
  const wrapper = document.getElementById('notes-wrapper');
  const title = document.getElementById('notes-title');

  if (isLocal && !isBotMode) {
    // En 1 solo móvil, empezamos con la libreta oculta
    const currentPlayer = localState.players[localState.turnIndex];
    toggleBtn.classList.remove('hidden');
    toggleBtn.innerText = `👁️ Ver Libreta Secreta de ${currentPlayer.name}`;
    wrapper.classList.add('hidden');
    title.innerText = `📝 Libreta Secreta de ${currentPlayer.name}`;
  } else {
    // En Online o vs Bots, la libreta siempre se ve
    toggleBtn.classList.add('hidden');
    wrapper.classList.remove('hidden');
    title.innerText = `📝 Tu Bloc de Notas (Solo tú lo ves)`;
  }
}

function toggleLocalNotes() {
  const toggleBtn = document.getElementById('btn-toggle-notes');
  const wrapper = document.getElementById('notes-wrapper');
  const currentPlayer = localState.players[localState.turnIndex];

  if (wrapper.classList.contains('hidden')) {
    // Al abrirla, cargamos las notas exclusivas de este jugador
    renderNotes(localState.lists, currentPlayer.id);
    wrapper.classList.remove('hidden');
    toggleBtn.innerText = `🙈 Ocultar Libreta de ${currentPlayer.name}`;
    toggleBtn.style.background = '#ff4757';
  } else {
    // Al cerrarla, guardamos sus notas y la ocultamos
    saveCurrentLocalNotes(currentPlayer.id);
    wrapper.classList.add('hidden');
    toggleBtn.innerText = `👁️ Ver Libreta Secreta de ${currentPlayer.name}`;
    toggleBtn.style.background = '#3742fa';
  }
}

function saveCurrentLocalNotes(playerId) {
  if (!localState.playerNotes) localState.playerNotes = {};
  const rows = document.querySelectorAll('#notes-container .note-row');
  const saved = [];
  rows.forEach(row => {
    const checked = row.querySelector('input[type="checkbox"]').checked;
    const who = row.querySelector('select').value;
    saved.push({ checked, who });
  });
  localState.playerNotes[playerId] = saved;
}

function toggleLocalNotes() {
  const toggleBtn = document.getElementById('btn-toggle-notes');
  const wrapper = document.getElementById('notes-wrapper');
  const currentPlayer = localState.players[localState.turnIndex];

  if (wrapper.classList.contains('hidden')) {
    renderNotes(localState.lists, currentPlayer.id);
    wrapper.classList.remove('hidden');
    toggleBtn.innerText = `🙈 Ocultar Libreta de ${currentPlayer.name}`;
    toggleBtn.style.background = '#ff4757';
  } else {
    saveCurrentLocalNotes(currentPlayer.id);
    wrapper.classList.add('hidden');
    toggleBtn.innerText = `👁️ Ver Libreta Secreta de ${currentPlayer.name}`;
    toggleBtn.style.background = '#3742fa';
  }
}

function saveCurrentLocalNotes(playerId) {
  if (!localState.playerNotes) localState.playerNotes = {};
  const rows = document.querySelectorAll('#notes-container .note-row');
  const saved = [];
  rows.forEach(row => {
    const checked = row.querySelector('input[type="checkbox"]').checked;
    const who = row.querySelector('select').value;
    saved.push({ checked, who });
  });
  localState.playerNotes[playerId] = saved;
}

function renderNotes(lists, localPlayerId = null) {
  let playerNames = [];
  if (typeof isBotMode !== 'undefined' && isBotMode && botState.players) {
    playerNames = botState.players.map(p => p.name);
  } else if (isLocal && localState.players) {
    playerNames = localState.players.map(p => p.name);
  } else if (currentRoom && currentRoom.players) {
    playerNames = currentRoom.players.map(p => p.name);
  }

  const savedData = (localPlayerId !== null && localState.playerNotes && localState.playerNotes[localPlayerId])
    ? localState.playerNotes[localPlayerId]
    : [];

  let rowIndex = 0;

  const buildSection = (title, items) => `
    <div style="margin-top: 10px; margin-bottom: 5px; font-weight: bold; color: #ff4757; font-size: 0.9rem;">${title}</div>
    ${items.map(item => {
      const state = savedData[rowIndex] || { checked: false, who: "" };
      rowIndex++;
      const playerOptions = `<option value="">-- ¿Quién lo descartó? --</option>` +
        playerNames.map(name => `<option value="${name}" ${state.who === name ? 'selected' : ''}>🗣️ ${name}</option>`).join('');

      return `
        <div class="note-row" style="display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px; background: #1e272e; padding: 6px 8px; border-radius: 6px;">
          <label style="display: flex; align-items: center; margin: 0; flex: 1; font-size: 0.9rem; cursor: pointer; text-decoration: ${state.checked ? 'line-through' : 'none'}; opacity: ${state.checked ? '0.5' : '1'};">
           <input type="checkbox" ${state.checked ? 'checked' : ''} style="width: auto; margin-right: 8px;" onchange="soundPencilTick(); this.parentElement.style.textDecoration = this.checked ? 'line-through' : 'none'; this.parentElement.style.opacity = this.checked ? '0.5' : '1';">
 
            <span>${item}</span>
          </label>
          <select style="width: auto; max-width: 145px; padding: 4px; font-size: 0.8rem; margin: 0; background: #121212; color: #f1f2f6; border: 1px solid #444; border-radius: 4px;">
            ${playerOptions}
          </select>
        </div>
      `;
    }).join('')}
  `;

  document.getElementById('notes-container').innerHTML =
    buildSection('👤 SOSPECHOSOS', lists.suspects) +
    buildSection('🔪 ARMAS', lists.weapons) +
    buildSection('🏠 LUGARES', lists.places);
}

function advanceTurn() {
  if (isLocal && !isBotMode) {
    // Si la libreta estaba abierta, la guardamos y la cerramos antes de pasar el móvil
    const wrapper = document.getElementById('notes-wrapper');
    if (!wrapper.classList.contains('hidden')) {
      saveCurrentLocalNotes(localState.players[localState.turnIndex].id);
    }

    localState.turnIndex++;
    if (localState.turnIndex >= localState.players.length) {
      localState.turnIndex = 0;
      localState.round++;
    }
    setupRoleVisibility();
    setupNotesVisibility();
    updateTurnUI(localState.players, localState.turnIndex, localState.round, localState.maxRounds);
  } else {
    socket.emit('nextTurn', { roomCode: currentRoom?.code });
  }
}

function updateTurnUI(players, turnIndex, round, maxRounds) {
  const banner = document.getElementById('turn-banner');
  if (round > maxRounds) {
    soundTurnMystery();

    banner.innerHTML = `<strong style="color:#ff4757;">¡FIN DEL INTERROGATORIO!</strong><br>Cada jugador debe enviar ahora su acusación secreta.`;
    document.getElementById('btn-next-turn').classList.add('hidden');
    document.getElementById('btn-go-vote').classList.remove('hidden');
    document.getElementById('btn-go-vote').innerText = 'Hacer mi Acusación Final 🎯';
    return;
  }

  const current = players[turnIndex];
  const next = players[(turnIndex + 1) % players.length];

  // Generamos una pregunta concreta de ejemplo usando las listas de la partida
  const lists = isLocal ? localState.lists : (currentRoom ? currentRoom.lists : LOCAL_DATA);
  const randSuspect = lists.suspects[Math.floor(Math.random() * lists.suspects.length)];
  const randWeapon = lists.weapons[Math.floor(Math.random() * lists.weapons.length)];
  const randPlace = lists.places[Math.floor(Math.random() * lists.places.length)];

  const ideas = [
    `"${next.name}, ¿puedes descartar a <strong>${randSuspect}</strong>?"`,
    `"${next.name}, ¿sabes si se usó el arma: <strong>${randWeapon}</strong>?"`,
    `"${next.name}, ¿tienes coartada para el lugar: <strong>${randPlace}</strong>?"`,
    `"${next.name}, ¿qué opinas sobre <strong>${randSuspect}</strong> en <strong>${randPlace}</strong>?"`
  ];
  const randomIdea = ideas[Math.floor(Math.random() * ideas.length)];

  banner.innerHTML = `
    <div>Ronda <strong>${round} de ${maxRounds}</strong></div>
    <div style="font-size:1.15rem; margin-top:4px;">🎙️ Pregunta: <strong>${current.name}</strong></div>
    <div style="margin-top:8px; padding:8px; background:#1e272e; border-radius:6px; font-size:0.85rem; color:#dfe4ea; border-left:3px solid #2ed573;">
      💡 <strong>Idea de pregunta:</strong><br>${randomIdea}
    </div>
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
    soundVictoryInnocents(); // <--- AQUÍ VA EL PRIMER SONIDO
    title.innerText = '🎉 ¡CASO RESUELTO!';
    title.style.color = '#2ed573';
    winnersBox.innerHTML = `<p><strong>Ganadores (acertaron las 3 claves):</strong></p><p style="color:#2ed573; font-size:1.2rem; font-weight:bold;">🏆 ${res.winners.join(', ')}</p>`;
  } else {
    soundVictoryKiller();    // <--- AQUÍ VA EL SEGUNDO SONIDO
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

// ==========================================
// MODO 1 JUGADOR VS BOTS (INTERROGATORIO CONCRETO)
// ==========================================
let isBotMode = false;
let botState = {};

function startBotGame() {
  isLocal = true;
  isBotMode = true;

  const victim = document.getElementById('victim-input').value.trim() || "Don Misterio";
  const myName = document.getElementById('online-name').value.trim() || "Tú";
  const names = [myName, "🤖 Bot Ana", "🤖 Bot Carlos", "🤖 Bot Elena"];
  const activeData = getActiveLists();
  const diffVal = document.getElementById('difficulty-select').value;
  const listSize = diffVal === 'auto' ? 3 : parseInt(diffVal);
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
    const isHuman = idx === 0;
    if (idx === killerIndex) {
      return { id: idx, name, isHuman, role: 'ASESINO', solution };
    } else {
      const innocentsCount = names.length - 1;
      const innocentPos = idx < killerIndex ? idx : idx - 1;
      return {
        id: idx,
        name,
        isHuman,
        role: 'INOCENTE',
        clues: clues.filter((_, cIdx) => cIdx % innocentsCount === innocentPos)
      };
    }
  });

  botState = {
    victim,
    players: playersData,
    killerIndex,
    solution,
    turnIndex: 0,
    round: 1,
    maxRounds: 3,
    lists: { suspects, weapons, places },
    knownClues: []
  };

  document.getElementById('my-role-card').innerHTML = renderRoleHTML({
    ...playersData[0],
    victim
  });

  setupRoleVisibility();
  setupNotesVisibility();
  renderNotes(botState.lists);
  document.getElementById('bot-arena').classList.remove('hidden');
  document.getElementById('btn-next-turn').classList.add('hidden');
  document.getElementById('btn-go-vote').classList.add('hidden');
  document.getElementById('bot-log').innerHTML = "🕵️‍♂️ Revisa tu rol secreto, consulta tu libreta y pregunta por pistas concretas.";

  showScreen('screen-game');
  soundTurnMystery();

  runBotTurn();
}
function runBotTurn() {
  const banner = document.getElementById('turn-banner');
  const controls = document.getElementById('bot-controls');
  controls.innerHTML = '';

  if (botState.round > botState.maxRounds) {
    banner.innerHTML = `<strong style="color:#ff4757;">¡FIN DEL INTERROGATORIO!</strong><br>Es hora de hacer tu acusación final.`;
    controls.innerHTML = `<button onclick="openBotVoting()" style="background:#ff4757;">🎯 Hacer mi Acusación Final</button>`;
    return;
  }

  const current = botState.players[botState.turnIndex];
  banner.innerHTML = `<div>Ronda <strong>${botState.round} de ${botState.maxRounds}</strong></div><div style="font-size:1.1rem; margin-top:4px;">🎙️ Turno de: <strong>${current.name}</strong></div>`;

  if (current.isHuman) {
    const sOpts = botState.lists.suspects.map(s => `<option value="${s}">${s}</option>`).join('');
    const wOpts = botState.lists.weapons.map(w => `<option value="${w}">${w}</option>`).join('');
    const pOpts = botState.lists.places.map(p => `<option value="${p}">${p}</option>`).join('');

    controls.innerHTML = `
      <p style="font-size:0.9rem; margin-bottom:6px;">1. ¿A qué bot le lanzas tu teoría?</p>
      <select id="bot-target" style="margin-bottom:8px;">
        <option value="1">🤖 Bot Ana</option>
        <option value="2">🤖 Bot Carlos</option>
        <option value="3">🤖 Bot Elena</option>
      </select>
      <p style="font-size:0.9rem; margin-bottom:6px;">2. Plantea tu hipótesis triple:</p>
      <div style="display:flex; flex-direction:column; gap:6px; margin-bottom:10px;">
        <select id="q-suspect">${sOpts}</select>
        <select id="q-weapon">${wOpts}</select>
        <select id="q-place">${pOpts}</select>
      </div>
      <button onclick="askBotTriple()" style="width:100%; background:#2ed573; color:#121212; font-weight:bold;">
        🔍 Contrastar Hipótesis
      </button>
    `;
  } else {
    executeBotTripleQuestion(current);
  }
}

function showBotContinueButton() {
  const controls = document.getElementById('bot-controls');
  controls.innerHTML = `
    <button onclick="advanceBotTurn()" class="secondary" style="margin-top:8px; width:100%;">
      Siguiente Turno ➡️
    </button>
  `;
}

function askBotTriple() {
  const targetIdx = parseInt(document.getElementById('bot-target').value);
  const targetBot = botState.players[targetIdx];
  const human = botState.players[0];

  const suspect = document.getElementById('q-suspect').value;
  const weapon = document.getElementById('q-weapon').value;
  const place = document.getElementById('q-place').value;

  const answer = getBotTripleAnswer(targetBot, suspect, weapon, place);
  document.getElementById('bot-log').innerHTML = `
    <strong>${human.name}</strong> pregunta a <strong>${targetBot.name}</strong>:<br>
    <em>"¿Pudo ser <strong>${suspect}</strong>, con <strong>${weapon}</strong>, en <strong>${place}</strong>?"</em><br>
    💬 <strong>${targetBot.name}:</strong> "${answer}"
  `;
  showBotContinueButton();
}
function executeBotTripleQuestion(askerBot) {
  const possibleTargets = botState.players.filter(p => p.id !== askerBot.id);
  const target = possibleTargets[Math.floor(Math.random() * possibleTargets.length)];

  const suspect = botState.lists.suspects[Math.floor(Math.random() * botState.lists.suspects.length)];
  const weapon = botState.lists.weapons[Math.floor(Math.random() * botState.lists.weapons.length)];
  const place = botState.lists.places[Math.floor(Math.random() * botState.lists.places.length)];

  if (target.isHuman) {
    const controls = document.getElementById('bot-controls');
    document.getElementById('bot-log').innerHTML = `
      ❗ <strong>${askerBot.name}</strong> te pregunta a TI:<br>
      <em>"¿Pudo ser <strong>${suspect}</strong>, con <strong>${weapon}</strong>, en <strong>${place}</strong>?"</em>
    `;

    const askedPhrases = [
      `NO fue ${suspect}`,
      `NO se usó: ${weapon}`,
      `NO ocurrió en: ${place}`
    ];

    let options = [];
    if (target.role === 'INOCENTE') {
      const matchingClues = target.clues.filter(c => askedPhrases.includes(c));
      if (matchingClues.length > 0) {
        options = matchingClues.map(c => `Desmiento una cosa: ${c}.`);
      } else {
        options = ["No puedo desmentir nada de tu teoría."];
      }
    } else {
      options = [
        `Desmiento una cosa: NO fue ${suspect}. (Mentira / Farol)`,
        `Desmiento una cosa: NO se usó: ${weapon}. (Mentira / Farol)`,
        `Desmiento una cosa: NO ocurrió en: ${place}. (Mentira / Farol)`,
        "No puedo desmentir nada de tu teoría."
      ];
    }

    controls.innerHTML = options.map(opt => `
      <button onclick="humanReplies('${askerBot.name}', '${opt}')" style="margin-bottom:5px; font-size:0.85rem; background:#3742fa; width:100%;">
        Decir: "${opt}"
      </button>
    `).join('');
  } else {
    const answer = getBotTripleAnswer(target, suspect, weapon, place);
    document.getElementById('bot-log').innerHTML = `
      <strong>${askerBot.name}</strong> pregunta a <strong>${target.name}</strong>:<br>
      <em>"¿Pudo ser <strong>${suspect}</strong>, con <strong>${weapon}</strong>, en <strong>${place}</strong>?"</em><br>
      💬 <strong>${target.name}:</strong> "${answer}"
    `;
    showBotContinueButton();
  }
}

function getBotTripleAnswer(bot, suspect, weapon, place) {
  const askedPhrases = [
    `NO fue ${suspect}`,
    `NO se usó: ${weapon}`,
    `NO ocurrió en: ${place}`
  ];

  if (bot.role === 'INOCENTE') {
    const matching = bot.clues.filter(c => askedPhrases.includes(c));
    if (matching.length > 0) {
      // Si tiene varias pistas de las 3 nombradas, solo revela UNA al azar
      const chosen = matching[Math.floor(Math.random() * matching.length)];
      botState.knownClues.push(chosen);
      return `Solo te puedo desmentir una cosa: ${chosen}.`;
    }
    return "No puedo desmentir ninguna de esas tres cosas.";
  } else {
    // El Bot Asesino: mira si le has acertado alguna de las 3 claves reales
    const realHits = [];
    if (suspect === botState.solution.suspect) realHits.push(`NO fue ${suspect}`);
    if (weapon === botState.solution.weapon) realHits.push(`NO se usó: ${weapon}`);
    if (place === botState.solution.place) realHits.push(`NO ocurrió en: ${place}`);

    if (realHits.length > 0) {
      // Miente desmintiendo una de las claves reales que acertaste
      const lie = realHits[Math.floor(Math.random() * realHits.length)];
      botState.knownClues.push(lie);
      return `Solo te puedo desmentir una cosa: ${lie}.`;
    } else {
      // Si ninguna de las 3 es la real, a veces dice que no sabe y a veces suelta un farol
      if (Math.random() > 0.35) {
        return "No puedo desmentir ninguna de esas tres cosas.";
      } else {
        const randomLie = askedPhrases[Math.floor(Math.random() * askedPhrases.length)];
        return `Solo te puedo desmentir una cosa: ${randomLie}.`;
      }
    }
  }
}

function humanReplies(askerName, replyText) {
  const cleanReply = replyText.replace(" (Mentira / Farol)", "");
  botState.knownClues.push(cleanReply);
  document.getElementById('bot-log').innerHTML = `
    <strong>${askerName}</strong> te preguntó.<br>
    💬 <strong>Tú respondiste:</strong> "${cleanReply}"
  `;
  showBotContinueButton();
}

function advanceBotTurn() {
  botState.turnIndex++;
  if (botState.turnIndex >= botState.players.length) {
    botState.turnIndex = 0;
    botState.round++;
  }
  runBotTurn();
}

function openBotVoting() {
  document.getElementById('acc-suspect').innerHTML = botState.lists.suspects.map(s => `<option value="${s}">${s}</option>`).join('');
  document.getElementById('acc-weapon').innerHTML = botState.lists.weapons.map(w => `<option value="${w}">${w}</option>`).join('');
  document.getElementById('acc-place').innerHTML = botState.lists.places.map(p => `<option value="${p}">${p}</option>`).join('');
  document.getElementById('acc-title').innerText = '🎯 Tu Acusación Final';
  document.getElementById('acc-subtitle').innerText = 'Elige las 3 claves reales del crimen:';
  document.getElementById('accusation-form').classList.remove('hidden');

  const confirmBtn = document.querySelector('#accusation-form button');
  confirmBtn.setAttribute('onclick', 'confirmBotAccusation()');

  showScreen('screen-accusation');
}

function confirmBotAccusation() {
  const guess = {
    suspect: document.getElementById('acc-suspect').value,
    weapon: document.getElementById('acc-weapon').value,
    place: document.getElementById('acc-place').value
  };

  const winners = [];
  const human = botState.players[0];

  if (
    human.role === 'INOCENTE' &&
    guess.suspect === botState.solution.suspect &&
    guess.weapon === botState.solution.weapon &&
    guess.place === botState.solution.place
  ) {
    winners.push(human.name);
  }

  botState.players.forEach(p => {
    if (!p.isHuman && p.role === 'INOCENTE') {
      if (Math.random() > 0.5) {
        winners.push(p.name);
      }
    }
  });

  const confirmBtn = document.querySelector('#accusation-form button');
  confirmBtn.setAttribute('onclick', 'confirmAccusation()');
  document.getElementById('bot-arena').classList.add('hidden');
  document.getElementById('btn-next-turn').classList.remove('hidden');

  const killer = botState.players[botState.killerIndex];
  renderFinalResult({
    winners,
    killerName: killer.name,
    solution: botState.solution,
    victim: botState.victim
  });
}
