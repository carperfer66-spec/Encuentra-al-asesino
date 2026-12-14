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
let voiceEnabled = false;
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
function toggleCoartadaVoice() {
  voiceEnabled = !voiceEnabled;
  const btn = document.getElementById('btn-voice-coartada');
  if (btn) btn.innerText = voiceEnabled ? '🗣️ Voz ON' : '🤐 Voz OFF';
  if (!voiceEnabled && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function speakMysteryText(text) {
  if (!voiceEnabled || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const cleanText = text.replace(/🤖|📢|🤫|🤷‍♂️|🕵️‍♂️|🔒|❗/g, '').trim();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = 'es-ES';
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
  } catch (e) {}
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

function getManualSettings() {
  const cluesEl = document.getElementById('manual-clues-select');
  const roundsEl = document.getElementById('manual-rounds-select');
  return {
    manualClues: cluesEl ? cluesEl.value : 'auto',
    manualRounds: roundsEl ? roundsEl.value : 'auto'
  };
}

function startLocalSetup() {
  isLocal = true;
  const victim = document.getElementById('victim-input').value.trim() || "Don Misterio";
  const rawNames = document.getElementById('local-players').value.split(',').map(n => n.trim()).filter(Boolean);
  const localTypeEl = document.getElementById('local-type-select');
  const localType = localTypeEl ? localTypeEl.value : 'digital_public';

  if (rawNames.length < 1 || rawNames.length > 12) {
    return showToast("Introduce entre 1 y 12 nombres separados por comas.");
  }

  const playersList = rawNames.map(name => ({ name, isBot: false }));
  const botNames = ["🤖 Bot Ambrosio", "🤖 Bot Eustaquio", "🤖 Bot Palmiro"];
  let botIdx = 0;
  while (playersList.length < 4) {
    playersList.push({ name: botNames[botIdx++], isBot: true });
  }

  const innocentsCount = playersList.length - 1;
  const diffVal = document.getElementById('difficulty-select').value;
  const { manualClues, manualRounds } = getManualSettings();

  let listSize = diffVal === 'auto' ? (playersList.length <= 4 ? 3 : (playersList.length <= 8 ? 4 : 6)) : parseInt(diffVal);
  if (manualClues !== 'auto') {
    const minListSize = Math.ceil(((parseInt(manualClues) * innocentsCount) + 3) / 3);
    if (minListSize > listSize) listSize = minListSize;
  }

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

  let clues = [
    ...sCopy.map(s => `NO fue ${s}`),
    ...wCopy.map(w => `NO se usó: ${w}`),
    ...pCopy.map(p => `NO ocurrió en: ${p}`)
  ].sort(() => Math.random() - 0.5);

  if (manualClues !== 'auto') {
    clues = clues.slice(0, parseInt(manualClues) * innocentsCount);
  }

  const killerIndex = Math.floor(Math.random() * playersList.length);
  const playersData = playersList.map((p, idx) => {
    if (idx === killerIndex) {
      return { id: idx, name: p.name, isBot: p.isBot, role: 'ASESINO', solution, knownClues: [] };
    } else {
      const innocentPos = idx < killerIndex ? idx : idx - 1;
      const myClues = clues.filter((_, cIdx) => cIdx % innocentsCount === innocentPos);
      return { id: idx, name: p.name, isBot: p.isBot, role: 'INOCENTE', clues: myClues, knownClues: [...myClues] };
    }
  });

  const maxRounds = manualRounds !== 'auto' ? parseInt(manualRounds) : (playersList.length <= 6 ? 3 : 2);

  localState = {
    victim, localType, players: playersData, killerIndex, solution,
    passIndex: 0, turnIndex: 0, round: 1, maxRounds,
    lists: { suspects, weapons, places }, accIndex: 0, localWinners: [], digitalQuery: null
  };

  prepareLocalPass();
}


function prepareLocalPass() {
  while (localState.passIndex < localState.players.length && localState.players[localState.passIndex].isBot) {
    localState.passIndex++;
  }
  if (localState.passIndex >= localState.players.length) {
    return startLocalBoard();
  }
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
  prepareLocalPass();
}

function startLocalBoard() {
  localState.playerNotes = {};
  document.getElementById('my-role-card').innerHTML = `<p style="color:#aaa; font-size:0.9rem;">Modo 1 Móvil: Los roles están ocultos.</p>`;
  setupRoleVisibility();
  setupNotesVisibility();

  const isDigitalLocal = localState.localType === 'digital' || localState.localType === 'digital_public';
  if (isDigitalLocal) {
    document.getElementById('game-mode-tag').innerText = localState.localType === 'digital_public' ? '📢 1 Móvil: Digital Público' : '📱 1 Móvil: Digital Secreto';
    document.getElementById('bot-arena').classList.remove('hidden');
    document.getElementById('btn-next-turn').classList.add('hidden');
    renderLocalDigitalTurn();
  } else {
    document.getElementById('game-mode-tag').innerText = '📱 1 Móvil: A viva voz';
    document.getElementById('bot-arena').classList.add('hidden');
    document.getElementById('btn-next-turn').classList.remove('hidden');
    updateTurnUI(localState.players, localState.turnIndex, localState.round, localState.maxRounds);
  }
  showScreen('screen-game');
}


function getLocalBotAnswer(bot, suspect, weapon, place) {
  const asked = [`NO fue ${suspect}`, `NO se usó: ${weapon}`, `NO ocurrió en: ${place}`];
  if (bot.role === 'INOCENTE') {
    const match = bot.clues.filter(c => asked.includes(c));
    return match.length ? { replyText: `Desmiento: ${match[0]}`, hasClue: true } : { replyText: "No puedo desmentir nada de tu teoría.", hasClue: false };
  } else {
    const hits = [];
    if (suspect === localState.solution.suspect) hits.push(`NO fue ${suspect}`);
    if (weapon === localState.solution.weapon) hits.push(`NO se usó: ${weapon}`);
    if (place === localState.solution.place) hits.push(`NO ocurrió en: ${place}`);
    if (hits.length) return { replyText: `Desmiento: ${hits[0]}`, hasClue: true };
    return Math.random() > 0.35
      ? { replyText: "No puedo desmentir nada de tu teoría.", hasClue: false }
      : { replyText: `Desmiento: ${asked[Math.floor(Math.random() * asked.length)]}`, hasClue: true };
  }
}

function renderLocalDigitalTurn() {
  const banner = document.getElementById('turn-banner');
  const controls = document.getElementById('bot-controls');
  const log = document.getElementById('bot-log');
  controls.innerHTML = '';

  if (localState.round > localState.maxRounds) {
    banner.innerHTML = `<strong style="color:#ff4757;">¡FIN DEL INTERROGATORIO!</strong><br>Cada jugador debe hacer ahora su acusación secreta.`;
    document.getElementById('btn-go-vote').classList.remove('hidden');
    document.getElementById('btn-go-vote').innerText = 'Pasar a Votación Secreta 🎯';
    return;
  }

  const current = localState.players[localState.turnIndex];
  banner.innerHTML = `<div>Ronda <strong>${localState.round} de ${localState.maxRounds}</strong></div><div style="font-size:1.15rem; margin-top:4px;">🎙️ Turno de: <strong>${current.name}</strong></div>`;

  if (current.isBot) {
    const targets = localState.players.filter(p => p.id !== current.id);
    const target = targets[Math.floor(Math.random() * targets.length)];
    const sPool = localState.lists.suspects.filter(s => !current.knownClues.includes(`NO fue ${s}`));
    const wPool = localState.lists.weapons.filter(w => !current.knownClues.includes(`NO se usó: ${w}`));
    const pPool = localState.lists.places.filter(p => !current.knownClues.includes(`NO ocurrió en: ${p}`));

    const suspect = (sPool.length ? sPool : localState.lists.suspects)[Math.floor(Math.random() * (sPool.length || localState.lists.suspects.length))];
    const weapon = (wPool.length ? wPool : localState.lists.weapons)[Math.floor(Math.random() * (wPool.length || localState.lists.weapons.length))];
    const place = (pPool.length ? pPool : localState.lists.places)[Math.floor(Math.random() * (pPool.length || localState.lists.places.length))];

    localState.digitalQuery = { asker: current, target, suspect, weapon, place };
       if (target.isBot) {
      const res = getLocalBotAnswer(target, suspect, weapon, place);
            const isPublicLocal = localState.localType === 'digital_public';
      if (isPublicLocal) {
        speakMysteryText(`${current.name} pregunta a ${target.name} sobre ${suspect}, ${weapon} y ${place}. ${target.name} responde: ${res.replyText}`);
      } else {
        speakMysteryText(`${current.name} pregunta en secreto a ${target.name}. ${res.hasClue ? 'Le ha mostrado una pista.' : 'No pudo desmentir nada.'}`);
      }

      const isPublicLocal = localState.localType === 'digital_public';
      if (res.hasClue) {
        const m = res.replyText.match(/(NO fue [^."]+|NO se usó: [^."]+|NO ocurrió en: [^."]+)/);
        if (m) {
          if (isPublicLocal) {
            localState.players.forEach(p => { if (p.role === 'INOCENTE') p.knownClues.push(m[0]); });
          } else if (current.role === 'INOCENTE') {
            current.knownClues.push(m[0]);
          }
        }
      }
      log.innerHTML = isPublicLocal
        ? `<strong>${current.name}</strong> pregunta a <strong>${target.name}</strong> sobre <em>${suspect}, ${weapon}, ${place}</em>.<br>📢 <span style="color:${res.hasClue ? '#2ed573' : '#ffa502'};">"${res.replyText}"</span>`
        : `<strong>${current.name}</strong> pregunta en secreto a <strong>${target.name}</strong>.<br>${res.hasClue ? '🤫 Le ha mostrado una pista.' : '🤷‍♂️ No pudo desmentir nada.'}`;
      controls.innerHTML = `<button class="secondary" onclick="advanceTurn()">Siguiente Turno ➡️</button>`;
       } else {
      const humanCount = localState.players.filter(p => !p.isBot).length;
      if (humanCount === 1) {
        revealLocalDigitalTarget();
      } else {
        log.innerHTML = `📱 <strong>Pasa el móvil a ${target.name}</strong> para responder a <strong>${current.name}</strong>.`;
        controls.innerHTML = `<button onclick="revealLocalDigitalTarget()" style="background:#ffa502; color:#121212; font-weight:bold;">👁️ Soy ${target.name}, ver pregunta</button>`;
      }
    }

    return;
  }

  const otherPlayers = localState.players.filter(p => p.id !== current.id);
  const pOpts = otherPlayers.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
  const sOpts = localState.lists.suspects.map(s => `<option value="${s}">${s}</option>`).join('');
  const wOpts = localState.lists.weapons.map(w => `<option value="${w}">${w}</option>`).join('');
  const pOptsPlace = localState.lists.places.map(p => `<option value="${p}">${p}</option>`).join('');

  log.innerHTML = `🕵️‍♂️ <strong>${current.name}</strong>, consulta tu rol/libreta si quieres y lanza tu hipótesis:`;
  controls.innerHTML = `
    <label style="font-size:0.85rem; color:#a4b0be;">1. ¿A quién preguntas?</label>
    <select id="loc-dig-target" style="margin-top:4px; margin-bottom:8px;">${pOpts}</select>
    <label style="font-size:0.85rem; color:#a4b0be;">2. Hipótesis triple:</label>
    <div style="display:flex; flex-direction:column; gap:6px; margin-top:4px; margin-bottom:10px;">
      <select id="loc-dig-suspect">${sOpts}</select>
      <select id="loc-dig-weapon">${wOpts}</select>
      <select id="loc-dig-place">${pOptsPlace}</select>
    </div>
    <button class="success" onclick="sendLocalDigitalQuestion()">🔍 Lanzar Hipótesis</button>
  `;
}
function sendLocalDigitalQuestion() {
  const wrapper = document.getElementById('notes-wrapper');
  if (!wrapper.classList.contains('hidden')) {
    saveCurrentLocalNotes(localState.players[localState.turnIndex].id);
    wrapper.classList.add('hidden');
  }
  document.getElementById('my-role-card').classList.add('hidden');
  document.getElementById('btn-toggle-role').classList.add('hidden');
  document.getElementById('btn-toggle-notes').classList.add('hidden');

  const asker = localState.players[localState.turnIndex];
  const targetId = parseInt(document.getElementById('loc-dig-target').value);
  const target = localState.players.find(p => p.id === targetId);
  const suspect = document.getElementById('loc-dig-suspect').value;
  const weapon = document.getElementById('loc-dig-weapon').value;
  const place = document.getElementById('loc-dig-place').value;

  localState.digitalQuery = { asker, target, suspect, weapon, place };
  if (target.isBot) {
    const res = getLocalBotAnswer(target, suspect, weapon, place);
    return replyLocalDigital(res.replyText, res.hasClue);
  }
  document.getElementById('bot-log').innerHTML = `📱 <strong>Pasa el móvil a ${target.name}</strong>.<br>Solo <strong>${target.name}</strong> puede mirar ahora.`;
  document.getElementById('bot-controls').innerHTML = `<button onclick="revealLocalDigitalTarget()" style="background:#ffa502; color:#121212; font-weight:bold;">👁️ Soy ${target.name}, ver pregunta</button>`;
}


function revealLocalDigitalTarget() {
  playMysterySound('turn');
  const { asker, target, suspect, weapon, place } = localState.digitalQuery;
  document.getElementById('bot-log').innerHTML = `<strong>${asker.name}</strong> te pregunta en secreto:<br><em>"¿Pudo ser <strong>${suspect}</strong>, con <strong>${weapon}</strong>, en <strong>${place}</strong>?"</em>`;
  const askedPhrases = [`NO fue ${suspect}`, `NO se usó: ${weapon}`, `NO ocurrió en: ${place}`];
  let options = [];

  if (target.role === 'INOCENTE') {
    const matching = target.clues.filter(c => askedPhrases.includes(c));
    options = matching.length > 0 ? matching.map(c => ({ text: `Desmiento: ${c}`, hasClue: true })) : [{ text: "No puedo desmentir nada de tu teoría.", hasClue: false }];
  } else {
    options = [
      { text: `Desmiento: NO fue ${suspect}`, hasClue: true },
      { text: `Desmiento: NO se usó: ${weapon}`, hasClue: true },
      { text: `Desmiento: NO ocurrió en: ${place}`, hasClue: true },
      { text: "No puedo desmentir nada de tu teoría.", hasClue: false }
    ];
  }
  document.getElementById('bot-controls').innerHTML = `<p style="font-size:0.85rem; color:#ffa502; margin-bottom:6px;">❗ Elige tu respuesta secreta:</p>` +
    options.map(opt => `<button class="secondary" style="margin-bottom:6px; font-size:0.88rem;" onclick="replyLocalDigital('${opt.text.replace(/'/g, "\\'")}', ${opt.hasClue})">${opt.text}</button>`).join('');
}
function replyLocalDigital(replyText, hasClue) {
  const { asker, target, suspect, weapon, place } = localState.digitalQuery;
  localState.digitalQuery.replyText = replyText;
  localState.digitalQuery.hasClue = hasClue;
  const isPublicLocal = localState.localType === 'digital_public';

  if (hasClue) {
    const m = replyText.match(/(NO fue [^."]+|NO se usó: [^."]+|NO ocurrió en: [^."]+)/);
    if (m) {
      if (isPublicLocal) {
           speakMysteryText(`${asker.name} preguntó a ${target.name} sobre ${suspect}, ${weapon} y ${place}. ${target.name} responde: ${replyText}`);
 
        localState.players.forEach(p => { if (p.role === 'INOCENTE') p.knownClues.push(m[0]); });
      } else if (asker.isBot && asker.role === 'INOCENTE') {
        asker.knownClues.push(m[0]);
      }
    }
  }

  if (isPublicLocal) {
    playMysterySound('clue');
    document.getElementById('btn-toggle-role').classList.remove('hidden');
    setupRoleVisibility();
    setupNotesVisibility();
    document.getElementById('bot-log').innerHTML = `
      <strong>${asker.name}</strong> preguntó a <strong>${target.name}</strong> sobre <em>${suspect}, ${weapon}, ${place}</em>.<br>
      📢 <strong>Respuesta pública:</strong> <span style="color:${hasClue ? '#2ed573' : '#ffa502'}; font-size:1.05rem;">"${replyText}"</span>
    `;
    document.getElementById('bot-controls').innerHTML = `<button class="secondary" onclick="advanceTurn()">Siguiente Turno ➡️</button>`;
    return;
  }

  if (asker.isBot) {
    document.getElementById('bot-log').innerHTML = `🔒 Respuesta entregada a <strong>${asker.name}</strong>.`;
    document.getElementById('bot-controls').innerHTML = `<button class="secondary" onclick="advanceTurn()">Siguiente Turno ➡️</button>`;
    return;
  }
  document.getElementById('bot-log').innerHTML = `🔒 Respuesta registrada.<br>📱 <strong>Devuelve el móvil a ${asker.name}</strong>.`;
  document.getElementById('bot-controls').innerHTML = `<button class="success" onclick="revealLocalDigitalAnswer()">👁️ Soy ${asker.name}, ver respuesta</button>`;
}


function revealLocalDigitalAnswer() {
  playMysterySound('clue');
    speakMysteryText(`Respuesta de ${localState.digitalQuery.target.name}: ${localState.digitalQuery.replyText}`);

  const { asker, target, replyText, hasClue } = localState.digitalQuery;
  document.getElementById('btn-toggle-role').classList.remove('hidden');
  setupRoleVisibility();
  setupNotesVisibility();
  document.getElementById('bot-log').innerHTML = `🔒 <strong>Respuesta secreta de ${target.name} para ti (${asker.name}):</strong><br><span style="color:${hasClue ? '#2ed573' : '#ffa502'}; font-size:1.05rem;">"${replyText}"</span><br><small style="color:#a4b0be;">Apúntalo en tu libreta secreta antes de pasar turno.</small>`;
  document.getElementById('bot-controls').innerHTML = `<button class="secondary" onclick="advanceTurn()">Siguiente Turno ➡️</button>`;
}

function createOnlineRoom() {
  isLocal = false;
  const playerName = document.getElementById('online-name').value.trim();
  const victimName = document.getElementById('victim-input').value.trim();
  const difficulty = document.getElementById('difficulty-select').value;
  const onlineType = document.getElementById('online-type-select').value;
  const { manualClues, manualRounds } = getManualSettings();
  if (!playerName) return showToast("Escribe tu nombre primero.");
  socket.emit('createRoom', { playerName, playerId: myPlayerId, victimName, customLists: getActiveLists(), difficulty, onlineType, manualClues, manualRounds });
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
   modeBadge.innerText = room.onlineType === 'digital_public' ? '📢 Digital Público' : (room.onlineType === 'digital' ? '🕵️‍♂️ Digital Secreto' : '🗣️ A viva voz');
 
  }
  document.getElementById('lobby-players').innerHTML = room.players.map(p => `<li>${p.name}</li>`).join('');
}

function startOnlineGame() {
  if (!currentRoom || !currentRoom.code) return showToast("Error: no hay código de sala.");
  socket.emit('startGame', { roomCode: currentRoom.code });
}
socket.on('gameStarted', (data) => {
  socket.emit('syncRoom', { roomCode: currentRoom?.code, playerId: myPlayerId });
  const myData = data.myAssignment;
  if (!myData) return showToast("No se encontró tu rol en la sala.");

  myOnlineAssignment = myData;
  currentRoom.players = data.players;
  currentRoom.maxRounds = data.maxRounds;
  currentRoom.lists = data.allLists;
  currentRoom.onlineType = data.onlineType || 'digital_public';
  currentRoom.turnIndex = data.turnIndex;
  currentRoom.round = data.round;

  playMysterySound('reveal');
  document.getElementById('my-role-card').innerHTML = renderRoleHTML({
    ...myData,
    victim: data.victim
  });

  setupRoleVisibility();
  setupNotesVisibility();
  renderNotes(data.allLists);

  const isDigital = currentRoom.onlineType === 'digital' || currentRoom.onlineType === 'digital_public';

  document.getElementById('game-mode-tag').innerText = currentRoom.onlineType === 'digital_public'
    ? '📢 Online: Interrogatorio Público'
    : (currentRoom.onlineType === 'digital' ? '🕵️‍♂️ Online: Interrogatorio Secreto' : '🌐 Online: A viva voz');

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
    currentRoom.turnIndex = turnIndex;
  currentRoom.round = round;
  playMysterySound('turn');
 if (currentRoom.onlineType === 'digital' || currentRoom.onlineType === 'digital_public') {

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
    speakMysteryText(`${q.askerName} pregunta a ${q.targetName}: ¿Pudo ser ${q.suspect}, con ${q.weapon}, en ${q.place}?`);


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

  if (res.replyText) playMysterySound('clue');
  if (res.replyText) {
    speakMysteryText(`${res.targetName} responde: ${res.replyText}`);
  } else if (res.hasClue) {
    speakMysteryText(`${res.targetName} le ha mostrado una pista en secreto a ${res.askerName}.`);
  } else {
    speakMysteryText(`${res.targetName} dice que no puede desmentir nada.`);
  }

  const statusText = res.replyText
    ? `📢 <strong>${res.targetName}</strong> responde a todos: <span style="color:${res.hasClue ? '#2ed573' : '#ffa502'};">"${res.replyText}"</span>`
    : (res.hasClue
        ? `🤫 <strong>${res.targetName}</strong> le ha mostrado una pista en secreto a <strong>${res.askerName}</strong>.`
        : `🤷‍♂️ <strong>${res.targetName}</strong> dice que no puede desmentir nada.`);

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

  const isDigital = room.onlineType === 'digital' || room.onlineType === 'digital_public';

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

 if (isLocal) {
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
    if (isLocal) {
      const currentPlayer = localState.players[localState.turnIndex];
      card.innerHTML = renderRoleHTML({ ...currentPlayer, victim: localState.victim });
    }
    card.classList.remove('hidden');
    btn.innerText = `🙈 Ocultar Rol Secreto`;
    btn.style.background = '#ff4757';
  } else {
    card.classList.add('hidden');
    btn.style.background = '#2f3542';
    if (isLocal) {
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

  if (isLocal) {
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
  const rows = document.querySelectorAll('#notes-container .grid-note-row');
  const saved = [];
  rows.forEach(row => {
    const crossed = row.dataset.crossed === 'true';
    const cells = [];
    row.querySelectorAll('.grid-cell').forEach(cell => {
      cells.push(parseInt(cell.dataset.state || '0', 10));
    });
    saved.push({ crossed, cells });
  });
  localState.playerNotes[playerId] = saved;
}

function toggleGridRowCross(el) {
  const row = el.closest('.grid-note-row');
  const isCrossed = row.dataset.crossed === 'true';
  row.dataset.crossed = (!isCrossed).toString();
  el.style.textDecoration = !isCrossed ? 'line-through' : 'none';
  el.style.opacity = !isCrossed ? '0.45' : '1';
}

function cycleGridCell(btn) {
  const states = [
    { icon: '·', bg: '#1e272e', color: '#57606f', border: '#2f3542' },
    { icon: '❌', bg: 'rgba(255, 71, 87, 0.22)', color: '#ff6b81', border: '#ff4757' },
    { icon: '✅', bg: 'rgba(46, 213, 115, 0.22)', color: '#7bed9f', border: '#2ed573' },
    { icon: '🔍', bg: 'rgba(255, 165, 2, 0.25)', color: '#ffa502', border: '#ffa502' }
  ];
  let current = parseInt(btn.dataset.state || '0', 10);
  current = (current + 1) % states.length;
  btn.dataset.state = current.toString();
  const st = states[current];
  btn.innerText = st.icon;
  btn.style.background = st.bg;
  btn.style.color = st.color;
  btn.style.borderColor = st.border;
}

function renderNotes(lists, localPlayerId = null) {
  let playerNames = [];
  if (isLocal && localState.players) {
    playerNames = localState.players.map(p => p.name);
  } else if (currentRoom && currentRoom.players) {
    playerNames = currentRoom.players.map(p => p.name);
  }

  const savedData = (localPlayerId !== null && localState.playerNotes && localState.playerNotes[localPlayerId])
    ? localState.playerNotes[localPlayerId]
    : [];

  const states = [
    { icon: '·', bg: '#1e272e', color: '#57606f', border: '#2f3542' },
    { icon: '❌', bg: 'rgba(255, 71, 87, 0.22)', color: '#ff6b81', border: '#ff4757' },
    { icon: '✅', bg: 'rgba(46, 213, 115, 0.22)', color: '#7bed9f', border: '#2ed573' },
    { icon: '🔍', bg: 'rgba(255, 165, 2, 0.25)', color: '#ffa502', border: '#ffa502' }
  ];

  const shortName = (name) => name.replace(/^🤖\s*Bot\s*/i, '').substring(0, 5);

  const headerCols = playerNames.map(name => `
    <div style="width: 34px; text-align: center; font-size: 0.72rem; color: #a4b0be; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${name}">
      ${shortName(name)}
    </div>
  `).join('');

  let rowIndex = 0;

  const buildSection = (title, items) => `
    <div style="margin-top: 12px; margin-bottom: 4px; font-weight: bold; color: #ff4757; font-size: 0.88rem;">${title}</div>
    ${items.map(item => {
      const rowState = savedData[rowIndex] || { crossed: false, cells: [] };
      rowIndex++;

      const cellsHTML = playerNames.map((_, pIdx) => {
        const stIdx = rowState.cells && typeof rowState.cells[pIdx] === 'number' ? rowState.cells[pIdx] : 0;
        const st = states[stIdx] || states[0];
        return `
          <button type="button" class="grid-cell" data-state="${stIdx}" onclick="cycleGridCell(this)"
            style="width: 34px; height: 30px; padding: 0; margin: 0; font-size: 0.82rem; border-radius: 6px; border: 1px solid ${st.border}; background: ${st.bg}; color: ${st.color}; display: flex; align-items: center; justify-content: center;">
            ${st.icon}
          </button>
        `;
      }).join('');

      return `
        <div class="grid-note-row" data-crossed="${rowState.crossed}" style="display: flex; align-items: center; justify-content: space-between; gap: 4px; margin-bottom: 5px; background: #161a22; padding: 5px 6px; border-radius: 6px;">
          <div onclick="toggleGridRowCross(this)" style="flex: 1; min-width: 95px; font-size: 0.84rem; cursor: pointer; text-decoration: ${rowState.crossed ? 'line-through' : 'none'}; opacity: ${rowState.crossed ? '0.45' : '1'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="Toca para tachar">
            ${item}
          </div>
          <div style="display: flex; gap: 3px; flex-shrink: 0;">
            ${cellsHTML}
          </div>
        </div>
      `;
    }).join('')}
  `;

  const legend = `
    <div style="display:flex; justify-content:space-between; align-items:center; background:#13151b; padding:6px 8px; border-radius:6px; margin-bottom:8px; font-size:0.74rem; color:#a4b0be;">
      <span>Toca nombre: <s>Tachar</s></span>
      <span>Casilla: ❌ No · ✅ Sí · 🔍 Ojo</span>
    </div>
    <div style="display: flex; align-items: center; justify-content: space-between; padding: 0 6px; margin-bottom: 2px;">
      <div style="flex: 1; font-size: 0.72rem; color: #747d8c;">ELEMENTO</div>
      <div style="display: flex; gap: 3px;">${headerCols}</div>
    </div>
  `;

  document.getElementById('notes-container').innerHTML = `
    <div style="overflow-x: auto;">
      <div style="min-width: ${115 + playerNames.length * 37}px;">
        ${legend}
        ${buildSection('👤 SOSPECHOSOS', lists.suspects)}
        ${buildSection('🔪 ARMAS', lists.weapons)}
        ${buildSection('🏠 LUGARES', lists.places)}
      </div>
    </div>
  `;
}


function advanceTurn() {
  if (isLocal) {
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
    if (localState.localType === 'digital' || localState.localType === 'digital_public') {

      renderLocalDigitalTurn();
    } else {
      updateTurnUI(localState.players, localState.turnIndex, localState.round, localState.maxRounds);
    }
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
  if (!localState.localVotes) localState.localVotes = [];

  while (localState.accIndex < localState.players.length && localState.players[localState.accIndex].isBot) {
    const bot = localState.players[localState.accIndex];
    if (bot.role === 'INOCENTE') {
      const remS = localState.lists.suspects.filter(s => !bot.knownClues.includes(`NO fue ${s}`));
      const remW = localState.lists.weapons.filter(w => !bot.knownClues.includes(`NO se usó: ${w}`));
      const remP = localState.lists.places.filter(pl => !bot.knownClues.includes(`NO ocurrió en: ${pl}`));
      const gS = (remS.length ? remS : localState.lists.suspects)[0];
      const gW = (remW.length ? remW : localState.lists.weapons)[0];
      const gP = (remP.length ? remP : localState.lists.places)[0];
      const isRight = gS === localState.solution.suspect && gW === localState.solution.weapon && gP === localState.solution.place;
      if (isRight) localState.localWinners.push(bot.name);
      localState.localVotes.push({ name: bot.name, isKiller: false, isRight, suspect: gS, weapon: gW, place: gP });
    } else {
      localState.localVotes.push({
        name: bot.name,
        isKiller: true,
        isRight: false,
        suspect: localState.lists.suspects[0],
        weapon: localState.lists.weapons[0],
        place: localState.lists.places[0]
      });
    }
    localState.accIndex++;
  }

  if (localState.accIndex >= localState.players.length) {
    const killer = localState.players[localState.killerIndex];
    return renderFinalResult({
      winners: localState.localWinners,
      killerName: killer.name,
      solution: localState.solution,
      victim: localState.victim,
      votesSummary: localState.localVotes
    });
  }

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
    if (!localState.localVotes) localState.localVotes = [];
    const player = localState.players[localState.accIndex];
    const isKiller = localState.accIndex === localState.killerIndex;
    const isCorrect = guess.suspect === localState.solution.suspect && guess.weapon === localState.solution.weapon && guess.place === localState.solution.place;
    const isRight = isCorrect && !isKiller;
    if (isRight) {
      localState.localWinners.push(player.name);
    }
    localState.localVotes.push({ name: player.name, isKiller, isRight, suspect: guess.suspect, weapon: guess.weapon, place: guess.place });
    localState.accIndex++;
    prepareLocalAccusationPass();
  } else {
    document.getElementById('accusation-form').classList.add('hidden');
    document.getElementById('accusation-status').innerText = 'Acusación enviada. Esperando al resto de jugadores...';
    socket.emit('submitIndividualAccusation', { roomCode: currentRoom?.code, playerId: myPlayerId, guess });
  }
}
function renderFinalResult(res) {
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

  const votesBox = document.getElementById('result-votes-box');
  const votesList = document.getElementById('result-votes-list');
  if (res.votesSummary && res.votesSummary.length > 0) {
    votesList.innerHTML = res.votesSummary.map(v => {
      const icon = v.isKiller ? '🤫 (Cómplice)' : (v.isRight ? '✅' : '❌');
      return `<li><strong>${v.name}</strong> ${icon}: ${v.suspect}, ${v.weapon}, ${v.place}</li>`;
    }).join('');
    votesBox.classList.remove('hidden');
  } else {
    votesBox.classList.add('hidden');
  }

  const playAgainBtn = document.getElementById('btn-play-again-online');
  if (!isLocal && currentRoom && res.hostPlayerId === myPlayerId) {
    playAgainBtn.classList.remove('hidden');
  } else {
    playAgainBtn.classList.add('hidden');
  }

  showScreen('screen-result');
}

function requestPlayAgainOnline() {
  if (!currentRoom || !currentRoom.code) return;
  document.getElementById('btn-go-vote').classList.add('hidden');
  document.getElementById('secret-clue-banner').classList.add('hidden');
  socket.emit('playAgainOnline', { roomCode: currentRoom.code });
}

function resetToHome() {
  sessionStorage.removeItem('coartada_room');
  currentRoom = null;
  myOnlineAssignment = null;
  localState = {};
  document.getElementById('btn-go-vote').classList.add('hidden');
  document.getElementById('btn-next-turn').classList.remove('hidden');
  document.getElementById('secret-clue-banner').classList.add('hidden');
  document.getElementById('btn-play-again-online').classList.add('hidden');
  showScreen('screen-home');
}

socket.on('connect_error', () => {
  showToast('⏳ Conectando con el servidor de Render... espera unos segundos.');
});





