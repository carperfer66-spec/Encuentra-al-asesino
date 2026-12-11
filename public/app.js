const socket = io();
socket.on('connect', () => {
  const savedRoom = sessionStorage.getItem('coartada_room');
  if (!isLocal && savedRoom && myPlayerId) {
    socket.emit('reconnectGame', { roomCode: savedRoom, playerId: myPlayerId });
  }
});


let currentRoom = null;
let myOnlineAssignment = null;
let isLocal = false;
let soundEnabled = true;
let audioCtx = null;

window.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  const salaParam = params.get('sala');
  if (salaParam) {
    const codeInput = document.getElementById('room-code-input');
    if (codeInput) codeInput.value = salaParam.toUpperCase();
    showToast(`Código de sala ${salaParam.toUpperCase()} cargado. Escribe tu nombre y únete.`);
  }
});

function showToast(msg) {
  const box = document.getElementById('toast-box');
  if (!box) return;
  box.innerText = msg;
  box.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => box.classList.add('hidden'), 3500);
}

function toggleCoartadaSound() {
  soundEnabled = !soundEnabled;
  const btn = document.getElementById('btn-sound-coartada');
  if (btn) btn.innerText = soundEnabled ? '🔊 Sonido ON' : '🔇 Sonido OFF';
}

function playMysterySound(type) {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    const now = audioCtx.currentTime;

    if (type === 'turn') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.start(now); osc.stop(now + 0.09);
    } else if (type === 'reveal') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.linearRampToValueAtTime(110, now + 0.35);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now); osc.stop(now + 0.35);
    } else if (type === 'clue') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.18);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now); osc.stop(now + 0.18);
    }
  } catch (e) {}
}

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

function startLocalSetup() {
  isLocal = true;
  const victim = document.getElementById('victim-input').value.trim() || "Don Misterio";
  const names = document.getElementById('local-players').value.split(',').map(n => n.trim()).filter(Boolean);

  if (names.length < 3 || names.length > 12) {
    return showToast("Introduce entre 3 y 12 nombres separados por comas.");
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
    localWinners: new Array()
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
  playMysterySound('reveal');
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
    document.getElementById('game-mode-tag').innerText = '📱 Modo 1 Móvil';
    document.getElementById('bot-arena').classList.add('hidden');
    document.getElementById('btn-next-turn').classList.remove('hidden');
    document.getElementById('my-role-card').innerHTML = `<p style="color:#aaa; font-size:0.9rem;">Modo 1 Móvil: Los roles están ocultos.</p>`;
    localState.playerNotes = {};
    setupRoleVisibility();
    setupNotesVisibility();
    updateTurnUI(localState.players, localState.turnIndex, localState.round, localState.maxRounds);
    showScreen('screen-game');
  }
}
function createOnlineRoom() {
  isLocal = false;
  const playerName = document.getElementById('online-name').value.trim();
  const victimName = document.getElementById('victim-input').value.trim();
  const difficulty = document.getElementById('difficulty-select').value;
  const onlineType = document.getElementById('online-type-select').value;
  if (!playerName) return showToast("Escribe tu nombre primero.");
  socket.emit('createRoom', { playerName, playerId: myPlayerId, victimName, customLists: getActiveLists(), difficulty, onlineType });
}

function joinOnlineRoom() {
  isLocal = false;
  const playerName = document.getElementById('online-name').value.trim();
  const roomCode = document.getElementById('room-code-input').value.trim();
  if (!playerName || !roomCode) return showToast("Escribe tu nombre y el código de sala.");
  socket.emit('joinRoom', { roomCode, playerName, playerId: myPlayerId });
}

function shareRoomInvite() {
  if (!currentRoom || !currentRoom.code) return;
  const inviteUrl = `${window.location.origin}/?sala=${currentRoom.code}`;
  const msg = `🔍 ¡Únete a mi partida de Coartada Express!\nCódigo: *${currentRoom.code}*\nEntra directo aquí: ${inviteUrl}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(msg).then(() => showToast('¡Enlace de invitación copiado para WhatsApp!'));
  } else {
    prompt('Copia este enlace de invitación:', inviteUrl);
  }
}
socket.on('roomCreated', (room) => {
  currentRoom = room;
  sessionStorage.setItem('coartada_room', room.code);
  document.getElementById('btn-start-online').classList.remove('hidden');
  updateLobby(room);
  showScreen('screen-lobby');
});

socket.on('updateRoom', (room) => {
  currentRoom = room;
  sessionStorage.setItem('coartada_room', room.code);
  if (room.hostPlayerId === myPlayerId) {
    document.getElementById('btn-start-online').classList.remove('hidden');
  }
  updateLobby(room);
  showScreen('screen-lobby');
});



function updateLobby(room) {
  document.getElementById('lobby-code').innerText = room.code;
  document.getElementById('lobby-victim').innerText = room.victim;
  const modeBadge = document.getElementById('lobby-mode-badge');
  if (modeBadge) {
    modeBadge.innerText = room.onlineType === 'digital' ? '🕵️‍♂️ Digital' : '🗣️ A viva voz';
  }
  document.getElementById('lobby-players').innerHTML = room.players.map(p => `<li>${p.name}</li>`).join('');
}

function startOnlineGame() {
  if (!currentRoom || !currentRoom.code) return showToast("Error: no hay código de sala.");
  socket.emit('startGame', { roomCode: currentRoom.code });
}

socket.on('gameStarted', (data) => {
  socket.emit('syncRoom', { roomCode: currentRoom?.code, playerId: myPlayerId });
  const myData = data.assignments[myPlayerId];
  if (!myData) return showToast("No se encontró tu rol en la sala.");

  myOnlineAssignment = myData;
  currentRoom.players = data.players;
  currentRoom.maxRounds = data.maxRounds;
  currentRoom.lists = data.allLists;
  currentRoom.onlineType = data.onlineType || 'voice';

  playMysterySound('reveal');
  document.getElementById('my-role-card').innerHTML = renderRoleHTML({
    ...myData,
    victim: data.victim
  });

  setupRoleVisibility();
  setupNotesVisibility();
  renderNotes(data.allLists);

  const isDigital = currentRoom.onlineType === 'digital';
  document.getElementById('game-mode-tag').innerText = isDigital ? '🌐 Online: Interrogatorio Digital' : '🌐 Online: A viva voz';
  document.getElementById('secret-clue-banner').classList.add('hidden');

  if (isDigital) {
    document.getElementById('bot-arena').classList.remove('hidden');
    document.getElementById('btn-next-turn').classList.add('hidden');
    renderOnlineDigitalTurn(data.players, data.turnIndex, data.round, data.maxRounds);
  } else {
    document.getElementById('bot-arena').classList.add('hidden');
    document.getElementById('btn-next-turn').classList.remove('hidden');
    updateTurnUI(data.players, data.turnIndex, data.round, data.maxRounds);
  }

  showScreen('screen-game');
});

socket.on('turnUpdated', ({ turnIndex, round }) => {
  if (!currentRoom || !currentRoom.players) return;
  playMysterySound('turn');
  if (currentRoom.onlineType === 'digital') {
    renderOnlineDigitalTurn(currentRoom.players, turnIndex, round, currentRoom.maxRounds);
  } else {
    updateTurnUI(currentRoom.players, turnIndex, round, currentRoom.maxRounds);
  }
});

function renderOnlineDigitalTurn(players, turnIndex, round, maxRounds) {
  const banner = document.getElementById('turn-banner');
  const controls = document.getElementById('bot-controls');
  const log = document.getElementById('bot-log');
  controls.innerHTML = '';

  if (round > maxRounds) {
    banner.innerHTML = `<strong style="color:#ff4757;">¡FIN DEL INTERROGATORIO!</strong><br>Cada jugador debe enviar ahora su acusación secreta.`;
    document.getElementById('btn-next-turn').classList.add('hidden');
    document.getElementById('btn-go-vote').classList.remove('hidden');
    document.getElementById('btn-go-vote').innerText = 'Hacer mi Acusación Final 🎯';
    return;
  }

  const current = players[turnIndex];
  const isMyTurn = current.playerId === myPlayerId;

  banner.innerHTML = `<div>Ronda <strong>${round} de ${maxRounds}</strong></div><div style="font-size:1.15rem; margin-top:4px;">🎙️ Turno de: <strong>${current.name}</strong></div>`;

  if (isMyTurn) {
    const otherPlayers = players.filter(p => p.playerId !== myPlayerId);
    const pOpts = otherPlayers.map(p => `<option value="${p.playerId}">${p.name}</option>`).join('');
    const sOpts = currentRoom.lists.suspects.map(s => `<option value="${s}">${s}</option>`).join('');
    const wOpts = currentRoom.lists.weapons.map(w => `<option value="${w}">${w}</option>`).join('');
    const pOptsPlace = currentRoom.lists.places.map(p => `<option value="${p}">${p}</option>`).join('');

    log.innerHTML = `🕵️‍♂️ <strong>Es tu turno.</strong> Elige a quién interrogar y lanza tu hipótesis triple:`;
    controls.innerHTML = `
      <label style="font-size:0.85rem; color:#a4b0be;">1. ¿A quién preguntas?</label>
      <select id="dig-target" style="margin-top:4px; margin-bottom:8px;">${pOpts}</select>
      <label style="font-size:0.85rem; color:#a4b0be;">2. Hipótesis triple:</label>
      <div style="display:flex; flex-direction:column; gap:6px; margin-top:4px; margin-bottom:10px;">
        <select id="dig-suspect">${sOpts}</select>
        <select id="dig-weapon">${wOpts}</select>
        <select id="dig-place">${pOptsPlace}</select>
      </div>
      <button class="success" onclick="sendDigitalQuestion()">🔍 Lanzar Hipótesis</button>
    `;
  } else {
    log.innerHTML = `⏳ Esperando a que <strong>${current.name}</strong> formule su teoría...`;
  }
}

function sendDigitalQuestion() {
  const targetId = document.getElementById('dig-target').value;
  const suspect = document.getElementById('dig-suspect').value;
  const weapon = document.getElementById('dig-weapon').value;
  const place = document.getElementById('dig-place').value;
  socket.emit('askDigitalTriple', { roomCode: currentRoom.code, askerId: myPlayerId, targetId, suspect, weapon, place });
}

socket.on('digitalQuestionAsked', (q) => {
  const log = document.getElementById('bot-log');
  const controls = document.getElementById('bot-controls');
  controls.innerHTML = '';

  log.innerHTML = `
    <strong>${q.askerName}</strong> pregunta a <strong>${q.targetName}</strong>:<br>
    <em>"¿Pudo ser <strong>${q.suspect}</strong>, con <strong>${q.weapon}</strong>, en <strong>${q.place}</strong>?"</em>
  `;

  if (q.targetId === myPlayerId && myOnlineAssignment) {
    playMysterySound('turn');
    const askedPhrases = [`NO fue ${q.suspect}`, `NO se usó: ${q.weapon}`, `NO ocurrió en: ${q.place}`];
    let options = new Array();

    if (myOnlineAssignment.role === 'INOCENTE') {
      const matching = myOnlineAssignment.clues.filter(c => askedPhrases.includes(c));
      if (matching.length > 0) {
        options = matching.map(c => ({ text: `Desmiento: ${c}`, hasClue: true }));
      } else {
        options = [{ text: "No puedo desmentir nada de tu teoría.", hasClue: false }];
      }
    } else {
      options = [
        { text: `Desmiento: NO fue ${q.suspect}`, hasClue: true },
        { text: `Desmiento: NO se usó: ${q.weapon}`, hasClue: true },
        { text: `Desmiento: NO ocurrió en: ${q.place}`, hasClue: true },
        { text: "No puedo desmentir nada de tu teoría.", hasClue: false }
      ];
    }

    controls.innerHTML = `<p style="font-size:0.85rem; color:#ffa502; margin-bottom:6px;">❗ Te toca responder en secreto:</p>` +
      options.map(opt => `
        <button class="secondary" style="margin-bottom:6px; font-size:0.88rem;" onclick="replyDigitalQuestion('${opt.text.replace(/'/g, "\\'")}', ${opt.hasClue})">
          ${opt.text}
        </button>
      `).join('');
  }
});

function replyDigitalQuestion(replyText, hasClue) {
  socket.emit('answerDigitalTriple', { roomCode: currentRoom.code, replyText, hasClue });
}

socket.on('digitalQuestionAnsweredPublic', (res) => {
  const log = document.getElementById('bot-log');
  const controls = document.getElementById('bot-controls');
  controls.innerHTML = '';

  const statusText = res.hasClue
    ? `🤫 <strong>${res.targetName}</strong> le ha mostrado una pista en secreto a <strong>${res.askerName}</strong>.`
    : `🤷‍♂️ <strong>${res.targetName}</strong> dice que no puede desmentir nada.`;

  log.innerHTML = `
    <strong>${res.askerName}</strong> preguntó a <strong>${res.targetName}</strong> sobre <em>${res.suspect}, ${res.weapon}, ${res.place}</em>.<br>
    ${statusText}
  `;

  const current = currentRoom.players[currentRoom.turnIndex];
  if (current && current.playerId === myPlayerId) {
    controls.innerHTML = `<button class="secondary" onclick="advanceTurn()">Siguiente Turno ➡️</button>`;
  }
});

socket.on('digitalSecretClue', ({ targetName, replyText }) => {
  playMysterySound('clue');
    const banner = document.getElementById('secret-clue-banner');
  banner.innerHTML = `🔒 <strong>Pista secreta de ${targetName}:</strong> "${replyText}"`;
  banner.classList.remove('hidden');
});

socket.on('accusationProgress', ({ count, total }) => {
  document.getElementById('accusation-status').innerText = `Acusaciones enviadas: ${count} de ${total}`;
});

socket.on('gameOver', (result) => {
  renderFinalResult(result);
});
socket.on('reconnectFailed', () => {
  sessionStorage.removeItem('coartada_room');
});

socket.on('gameReconnected', ({ room, assignment, hasVoted, accCount }) => {
  isLocal = false;
  currentRoom = room;
  myOnlineAssignment = assignment;

  if (!assignment) return;

  document.getElementById('my-role-card').innerHTML = renderRoleHTML({
    ...assignment,
    victim: room.victim
  });

  setupRoleVisibility();
  setupNotesVisibility();
  renderNotes(room.lists);

  const isDigital = room.onlineType === 'digital';
  document.getElementById('game-mode-tag').innerText = isDigital ? '🌐 Online: Interrogatorio Digital' : '🌐 Online: A viva voz';

  if (room.round > room.maxRounds) {
    if (hasVoted) {
      document.getElementById('accusation-form').classList.add('hidden');
      document.getElementById('accusation-status').innerText = `Acusación enviada (${accCount} de ${room.players.length}). Esperando al resto...`;
      showScreen('screen-accusation');
    } else {
      openVotingScreen();
    }
    showToast('🔄 Reconectado a la fase de votación');
    return;
  }

  if (isDigital) {
    document.getElementById('bot-arena').classList.remove('hidden');
    document.getElementById('btn-next-turn').classList.add('hidden');
    renderOnlineDigitalTurn(room.players, room.turnIndex, room.round, room.maxRounds);
    if (room.activeQuery) {
      socket.emit('syncRoom', { roomCode: room.code, playerId: myPlayerId });
    }
  } else {
    document.getElementById('bot-arena').classList.add('hidden');
    document.getElementById('btn-next-turn').classList.remove('hidden');
    updateTurnUI(room.players, room.turnIndex, room.round, room.maxRounds);
  }

  showScreen('screen-game');
  showToast('🔄 ¡Conexión recuperada! Sigues en la partida.');
});

socket.on('errorMsg', (msg) => showToast(msg));

function renderRoleHTML(data) {
  if (data.role === 'ASESINO') {
    return `
      <span class="badge killer">ERES EL CÓMPLICE</span>
      <p style="margin-top:8px;">Eres Cómplice de la muerte de <strong>${data.victim}</strong>.</p>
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
      <p style="margin-top:8px;">Investigas la muerte de <strong>${data.victim}</strong>. <strong>No puedes mentir.</strong></p>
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
    const currentPlayer = localState.players[localState.turnIndex];
    toggleBtn.classList.remove('hidden');
    toggleBtn.innerText = `👁️ Ver Libreta Secreta de ${currentPlayer.name}`;
    wrapper.classList.add('hidden');
    title.innerText = `📝 Libreta Secreta de ${currentPlayer.name}`;
  } else {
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
  const saved = new Array();
  rows.forEach(row => {
    const checked = row.querySelector('input[type="checkbox"]').checked;
    const suspectMarked = row.dataset.suspect === 'true';
    const who = row.querySelector('select').value;
    saved.push({ checked, suspectMarked, who });
  });
  localState.playerNotes[playerId] = saved;
}

function toggleSuspectMark(btn) {
  const row = btn.closest('.note-row');
  const isSuspect = row.dataset.suspect === 'true';
  row.dataset.suspect = (!isSuspect).toString();
  btn.style.background = !isSuspect ? '#ffa502' : '#2f3542';
  btn.style.color = !isSuspect ? '#121212' : '#fff';
  row.style.borderColor = !isSuspect ? '#ffa502' : 'transparent';
}

function renderNotes(lists, localPlayerId = null) {
  let playerNames = new Array();
  if (typeof isBotMode !== 'undefined' && isBotMode && botState.players) {
    playerNames = botState.players.map(p => p.name);
  } else if (isLocal && localState.players) {
    playerNames = localState.players.map(p => p.name);
  } else if (currentRoom && currentRoom.players) {
    playerNames = currentRoom.players.map(p => p.name);
  }

  const savedData = (localPlayerId !== null && localState.playerNotes && localState.playerNotes[localPlayerId])
    ? localState.playerNotes[localPlayerId]
    : new Array();

  let rowIndex = 0;

  const buildSection = (title, items) => `
    <div style="margin-top: 10px; margin-bottom: 5px; font-weight: bold; color: #ff4757; font-size: 0.9rem;">${title}</div>
    ${items.map(item => {
      const state = savedData[rowIndex] || { checked: false, suspectMarked: false, who: "" };
      rowIndex++;
      const playerOptions = `<option value="">-- ¿Quién? --</option>` +
        playerNames.map(name => `<option value="${name}" ${state.who === name ? 'selected' : ''}>🗣️ ${name}</option>`).join('');

      return `
        <div class="note-row" data-suspect="${state.suspectMarked}" style="display: flex; align-items: center; justify-content: space-between; gap: 5px; margin-bottom: 6px; background: #1e272e; padding: 6px 8px; border-radius: 6px; border: 1px solid ${state.suspectMarked ? '#ffa502' : 'transparent'};">
          <label style="display: flex; align-items: center; margin: 0; flex: 1; font-size: 0.88rem; cursor: pointer; text-decoration: ${state.checked ? 'line-through' : 'none'}; opacity: ${state.checked ? '0.5' : '1'};">
            <input type="checkbox" ${state.checked ? 'checked' : ''} style="width: auto; margin-right: 6px;" onchange="this.parentElement.style.textDecoration = this.checked ? 'line-through' : 'none'; this.parentElement.style.opacity = this.checked ? '0.5' : '1';">
            <span>${item}</span>
          </label>
          <button type="button" onclick="toggleSuspectMark(this)" title="Marcar como sospecha clave" style="width: auto; padding: 4px 7px; margin: 0; font-size: 0.8rem; background: ${state.suspectMarked ? '#ffa502' : '#2f3542'}; color: ${state.suspectMarked ? '#121212' : '#fff'};">🔍</button>
          <select style="width: auto; max-width: 115px; padding: 4px; font-size: 0.78rem; margin: 0; background: #121212; color: #f1f2f6; border: 1px solid #444; border-radius: 4px;">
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
    const wrapper = document.getElementById('notes-wrapper');
    if (!wrapper.classList.contains('hidden')) {
      saveCurrentLocalNotes(localState.players[localState.turnIndex].id);
    }

    localState.turnIndex++;
    if (localState.turnIndex >= localState.players.length) {
      localState.turnIndex = 0;
      localState.round++;
    }
    playMysterySound('turn');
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
    banner.innerHTML = `<strong style="color:#ff4757;">¡FIN DEL INTERROGATORIO!</strong><br>Cada jugador debe enviar ahora su acusación secreta.`;
    document.getElementById('btn-next-turn').classList.add('hidden');
    document.getElementById('btn-go-vote').classList.remove('hidden');
    document.getElementById('btn-go-vote').innerText = 'Hacer mi Acusación Final 🎯';
    return;
  }

  const current = players[turnIndex];
  const next = players[(turnIndex + 1) % players.length];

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

function openVotingScreen() {
  const lists = isLocal ? localState.lists : currentRoom.lists;
  document.getElementById('acc-suspect').innerHTML = lists.suspects.map(s => `<option value="${s}">${s}</option>`).join('');
  document.getElementById('acc-weapon').innerHTML = lists.weapons.map(w => `<option value="${w}">${w}</option>`).join('');
  document.getElementById('acc-place').innerHTML = lists.places.map(p => `<option value="${p}">${p}</option>`).join('');
  document.getElementById('accusation-status').innerText = '';
  document.getElementById('accusation-form').classList.remove('hidden');

  if (isLocal) {
    localState.accIndex = 0;
    localState.localWinners = new Array();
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

function renderFinalResult(res) {
 sessionStorage.removeItem('coartada_room');
  playMysterySound('reveal');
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

// ==========================================
// MODO 1 JUGADOR VS BOTS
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
    knownClues: new Array()
  };

  document.getElementById('game-mode-tag').innerText = '🤖 Modo vs Bots';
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
  controls.innerHTML = `<button onclick="advanceBotTurn()" class="secondary" style="margin-top:8px; width:100%;">Siguiente Turno ➡️</button>`;
}

function askBotTriple() {
  const targetIdx = parseInt(document.getElementById('bot-target').value);
  const targetBot = botState.players[targetIdx];
  const human = botState.players[0];

  const suspect = document.getElementById('q-suspect').value;
  const weapon = document.getElementById('q-weapon').value;
  const place = document.getElementById('q-place').value;

  const answer = getBotTripleAnswer(targetBot, suspect, weapon, place);
  document.getElementById('bot-log').innerHTML = `<strong>${human.name}</strong> pregunta a <strong>${targetBot.name}</strong>:<br> <em>"¿Pudo ser <strong>${suspect}</strong>, con <strong>${weapon}</strong>, en <strong>${place}</strong>?"</em><br> 💬 <strong>${targetBot.name}:</strong> "${answer}"`;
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
    document.getElementById('bot-log').innerHTML = `❗ <strong>${askerBot.name}</strong> te pregunta a TI:<br> <em>"¿Pudo ser <strong>${suspect}</strong>, con <strong>${weapon}</strong>, en <strong>${place}</strong>?"</em>`;

    const askedPhrases = [`NO fue ${suspect}`, `NO se usó: ${weapon}`, `NO ocurrió en: ${place}`];
    let options = new Array();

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
    controls.innerHTML = options.map(opt => `<button onclick="humanReplies('${askerBot.name}', '${opt}')" style="margin-bottom:5px; font-size:0.85rem; background:#3742fa; width:100%;">Decir: "${opt}"</button>`).join('');
  } else {
    const answer = getBotTripleAnswer(target, suspect, weapon, place);
    document.getElementById('bot-log').innerHTML = `<strong>${askerBot.name}</strong> pregunta a <strong>${target.name}</strong>:<br> <em>"¿Pudo ser <strong>${suspect}</strong>, con <strong>${weapon}</strong>, en <strong>${place}</strong>?"</em><br> 💬 <strong>${target.name}:</strong> "${answer}"`;
    showBotContinueButton();
  }
}

function getBotTripleAnswer(bot, suspect, weapon, place) {
  const askedPhrases = [`NO fue ${suspect}`, `NO se usó: ${weapon}`, `NO ocurrió en: ${place}`];

  if (bot.role === 'INOCENTE') {
    const matching = bot.clues.filter(c => askedPhrases.includes(c));
    if (matching.length > 0) {
      const chosen = matching[Math.floor(Math.random() * matching.length)];
      botState.knownClues.push(chosen);
      return `Solo te puedo desmentir una cosa: ${chosen}.`;
    }
    return "No puedo desmentir ninguna de esas tres cosas.";
  } else {
    const realHits = new Array();
    if (suspect === botState.solution.suspect) realHits.push(`NO fue ${suspect}`);
    if (weapon === botState.solution.weapon) realHits.push(`NO se usó: ${weapon}`);
    if (place === botState.solution.place) realHits.push(`NO ocurrió en: ${place}`);

    if (realHits.length > 0) {
      const lie = realHits[Math.floor(Math.random() * realHits.length)];
      botState.knownClues.push(lie);
      return `Solo te puedo desmentir una cosa: ${lie}.`;
    } else {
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
  document.getElementById('bot-log').innerHTML = `<strong>${askerName}</strong> te preguntó.<br> 💬 <strong>Tú respondiste:</strong> "${cleanReply}"`;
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

  const winners = new Array();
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


