'use strict';

/* =====================================================================
   PENTATONICA TRAINER — app.js

   Sezioni:
     1. Configurazione
     2. Teoria musicale (scale, gradi, box e posizioni)
     3. Rilevamento dell'altezza (algoritmo YIN)
     ---- sopra: codice "puro", senza pagina web ----
     4. Microfono (ascolto, riconoscimento delle note, suoni)
     5. Voce
     6. Interfaccia (UI)
     7. Statistiche (salvate nel browser, per modalità, scala e grado)
     8. Modalità di gioco  <-- per aggiungere un esercizio nuovo, copia una
                               modalità e registrala in MODES
     9. Sessione e impostazioni

   Per aggiungere una scala: copia una voce di SCALES (sezione 2) e
   aggiungila al menu "scale" in index.html.
   ===================================================================== */


/* =====================================================================
   1. CONFIGURAZIONE
   ===================================================================== */
const CONFIG = {
  a4: 440,               // frequenza del La centrale
  minRms: 0.008,         // sotto questo volume = silenzio (impostabile con "Sensibilità")
  analysisMs: 40,        // ogni quanto analizzo l'audio
  stableFrames: 3,       // analisi consecutive uguali per accettare una nota
  silenceMs: 180,        // silenzio che "azzera" la nota corrente
  resultPauseMs: 1500,   // pausa dopo un esito, prima del round successivo
  revealPauseMs: 2800,   // pausa più lunga quando c'è da leggere la risposta
  speechTimeoutMs: 3500, // massimo di attesa per la voce
  maxFret: 22,           // ultimo tasto della tua chitarra
};


/* =====================================================================
   2. TEORIA MUSICALE
   ===================================================================== */
const NOTE_NAMES = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];

const OPEN_STRINGS  = [40, 45, 50, 55, 59, 64];          // note MIDI delle corde a vuoto: 6ª … 1ª
const STRING_LABELS = ['Mi', 'La', 'Re', 'Sol', 'Si', 'Mi'];
const BOX_SPOKEN    = ['uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette'];

const D = (label, semis, spoken) => ({ label, semis, spoken });

// Come si chiamano i "pezzi" di manico: nelle pentatoniche i box, nelle scale le posizioni
const UNIT_BOX = { one: 'box',       cap: 'Box',       big: 'BOX',       inn: 'nel box',        vai: 'Vai al',   spoken: 'Box',       plural: 'i box' };
const UNIT_POS = { one: 'posizione', cap: 'Posizione', big: 'POSIZIONE', inn: 'nella posizione', vai: 'Vai alla', spoken: 'Posizione', plural: 'le posizioni' };

const SCALES = {
  minpent: {
    id: 'minpent', name: 'Pentatonica minore', quality: 'minore', kind: 'pent',
    relMinor: 0, boxes: 5, unit: UNIT_BOX, easy: [0, 2, 3],           // facile: 1, 4, 5
    degrees: [D('1', 0, 'primo'), D('♭3', 3, 'terzo bemolle'), D('4', 5, 'quarto'), D('5', 7, 'quinto'), D('♭7', 10, 'settimo bemolle')],
  },
  majpent: {
    id: 'majpent', name: 'Pentatonica maggiore', quality: 'maggiore', kind: 'pent',
    relMinor: 9, boxes: 5, unit: UNIT_BOX, easy: [0, 2, 3],           // facile: 1, 3, 5
    degrees: [D('1', 0, 'primo'), D('2', 2, 'secondo'), D('3', 4, 'terzo'), D('5', 7, 'quinto'), D('6', 9, 'sesto')],
  },
  major: {
    id: 'major', name: 'Scala maggiore', quality: 'maggiore', kind: 'full',
    boxes: 7, unit: UNIT_POS, easy: [0, 2, 4],                         // facile: 1, 3, 5
    degrees: [D('1', 0, 'primo'), D('2', 2, 'secondo'), D('3', 4, 'terzo'), D('4', 5, 'quarto'),
              D('5', 7, 'quinto'), D('6', 9, 'sesto'), D('7', 11, 'settimo')],
  },
  minor: {
    id: 'minor', name: 'Scala minore naturale', quality: 'minore', kind: 'full',
    boxes: 7, unit: UNIT_POS, easy: [0, 2, 4],                         // facile: 1, ♭3, 5
    degrees: [D('1', 0, 'primo'), D('2', 2, 'secondo'), D('♭3', 3, 'terzo bemolle'), D('4', 5, 'quarto'),
              D('5', 7, 'quinto'), D('♭6', 8, 'sesto bemolle'), D('♭7', 10, 'settimo bemolle')],
  },
};

// Scala attualmente in uso (si cambia con setScale)
let SCALE = SCALES.minpent;
let DEGREES = SCALE.degrees;
function setScale(id) { SCALE = SCALES[id] || SCALES.minpent; DEGREES = SCALE.degrees; }

function midiToFreq(m) { return CONFIG.a4 * Math.pow(2, (m - 69) / 12); }
function pcOf(m) { return ((m % 12) + 12) % 12; }
function spokenNote(pc) { return NOTE_NAMES[pc].replace('♯', ' diesis'); }
function degIdx(pc, rootPc, scale) { return scale.degrees.findIndex(d => d.semis === (pc - rootPc + 12) % 12); }

/* ----- Pentatoniche: 5 box -----
   Per ogni corda (6ª … 1ª) i due tasti, come distanza dal tasto della
   fondamentale della pentatonica minore sulla 6ª corda.
   La pentatonica maggiore usa gli stessi 5 disegni della sua relativa minore
   (Do maggiore = La minore), numerati allo stesso modo. */
const BOX_OFFSETS = [
  [[0, 3],   [0, 2],   [0, 2],  [0, 2],  [0, 3],   [0, 3]],    // box 1
  [[3, 5],   [2, 5],   [2, 5],  [2, 4],  [3, 5],   [3, 5]],    // box 2
  [[5, 7],   [5, 7],   [5, 7],  [4, 7],  [5, 8],   [5, 7]],    // box 3
  [[7, 10],  [7, 10],  [7, 9],  [7, 9],  [8, 10],  [7, 10]],   // box 4
  [[10, 12], [10, 12], [9, 12], [9, 12], [10, 12], [10, 12]],  // box 5
];

function pentBox(rootPc, boxIdx, scale) {
  const base = (rootPc + scale.relMinor) % 12;     // fondamentale della minore relativa
  const r = (base - 4 + 12) % 12;                  // il suo tasto sulla 6ª corda
  const maxOff = Math.max(...BOX_OFFSETS[boxIdx].flat());
  const shift = (r + maxOff > CONFIG.maxFret) ? -12 : 0;
  const out = [];
  BOX_OFFSETS[boxIdx].forEach((offs, s) => offs.forEach(o => {
    const fret = r + o + shift;
    const pc = pcOf(OPEN_STRINGS[s] + fret);
    out.push({ string: s, fret, pc, deg: degIdx(pc, rootPc, scale) });
  }));
  return out;
}

/* ----- Scale complete: 7 posizioni, 3 note per corda -----
   La posizione k parte dal grado k+1 sulla 6ª corda; su ogni corda si
   prendono 3 note consecutive della scala, e la corda dopo riparte dalla
   nota successiva. */
function fullBox(rootPc, k, scale) {
  const semis = scale.degrees.map(d => d.semis), n = semis.length;
  const startPc = (rootPc + semis[k]) % 12;
  let f0 = 0; while (pcOf(OPEN_STRINGS[0] + f0) !== startPc) f0++;
  const base = OPEN_STRINGS[0] + f0 - semis[k];
  const midiAt = i => base + 12 * Math.floor(i / n) + semis[i % n];
  const out = []; let i = k;
  for (let s = 0; s < 6; s++) {
    for (let j = 0; j < 3; j++, i++) {
      const m = midiAt(i);
      out.push({ string: s, fret: m - OPEN_STRINGS[s], pc: pcOf(m), deg: i % n });
    }
  }
  const frets = out.map(o => o.fret);
  if (Math.max(...frets) > CONFIG.maxFret && Math.min(...frets) >= 12) out.forEach(o => { o.fret -= 12; });
  return out;
}

// Tutte le note di un box/posizione: { string (0 = 6ª … 5 = 1ª), fret, pc, deg (indice in DEGREES) }
function boxNotes(rootPc, boxIdx, scale = SCALE) {
  return scale.kind === 'pent' ? pentBox(rootPc, boxIdx, scale) : fullBox(rootPc, boxIdx, scale);
}

function boxRange(rootPc, boxIdx, scale = SCALE) {
  const f = boxNotes(rootPc, boxIdx, scale).map(n => n.fret);
  return [Math.min(...f), Math.max(...f)];
}

// Altezze (MIDI) davvero presenti in un box: serve al controllo dell'ottava
function boxMidis(rootPc, boxIdx, scale = SCALE) {
  return new Set(boxNotes(rootPc, boxIdx, scale).map(n => OPEN_STRINGS[n.string] + n.fret));
}

// Frequenze di una nota nel registro della chitarra (E2 … E5)
function noteFreqs(pc) {
  const out = [];
  for (let m = 40; m <= 76; m++) if (pcOf(m) === pc) out.push(midiToFreq(m));
  return out;
}


// Dove si trova una nota dentro un box: corda (6…1), tasto e frequenza reale
function noteSpots(rootPc, boxIdx, pc) {
  return boxNotes(rootPc, boxIdx).filter(n => n.pc === pc).map(n => ({
    string: 6 - n.string, fret: n.fret, hz: midiToFreq(OPEN_STRINGS[n.string] + n.fret),
  }));
}
function spotText(s) { return `${s.string}ª corda ${s.fret === 0 ? 'a vuoto' : 'tasto ' + s.fret}: ${s.hz.toFixed(1)} Hz`; }


/* =====================================================================
   3. RILEVAMENTO DELL'ALTEZZA (YIN)
   ===================================================================== */
function yin(x, sr) {
  const W = x.length >> 1;
  const tauMin = Math.floor(sr / 1000);
  const tauMax = Math.min(W - 1, Math.floor(sr / 60));
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let j = 0; j < W; j++) { const diff = x[j] - x[j + tau]; s += diff * diff; }
    d[tau] = s;
  }
  const cm = new Float32Array(tauMax + 1);
  cm[0] = 1; let run = 0;
  for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; cm[tau] = d[tau] * tau / (run || 1); }
  let tau = -1;
  for (let t = tauMin; t < tauMax; t++) {
    if (cm[t] < 0.15) { while (t + 1 < tauMax && cm[t + 1] < cm[t]) t++; tau = t; break; }
  }
  if (tau < 0) return -1;
  const a = cm[tau - 1], b = cm[tau], c = cm[tau + 1];
  const den = a - 2 * b + c;
  return sr / (tau + (den ? 0.5 * (a - c) / den : 0));
}

//@@END_PURE


/* =====================================================================
   4. MICROFONO
   Emette onNote({midi, pc, cents, f}) quando sente una nota nuova e stabile.
   ===================================================================== */
const $ = id => document.getElementById(id);

const Mic = {
  ctx: null, stream: null, analyser: null, buf: null, timer: null,
  deaf: false, mutedUntil: 0, sfx: 1.5,
  lastSound: 0, prevRms: 0, cand: null, candCount: 0, current: null,
  onNote: null, onLevel: null, onPitch: null,

  async start(deviceId) {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      }});
    } catch (e) { return { ok: false, error: e.name }; }
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    await this.ctx.resume();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 4096;
    this.buf = new Float32Array(this.analyser.fftSize);
    src.connect(this.analyser);               // non va alle casse: niente feedback
    this.resetDetect();
    this.timer = setInterval(() => this.process(), CONFIG.analysisMs);
    return { ok: true };
  },

  stop() {
    clearInterval(this.timer);
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    if (this.ctx) this.ctx.close();
    this.ctx = this.stream = this.analyser = null;
    this.deaf = false;
  },

  resetDetect() { this.current = null; this.cand = null; this.candCount = 0; },
  muteFor(ms) { this.mutedUntil = Math.max(this.mutedUntil, performance.now() + ms); },

  process() {
    if (!this.analyser) return;
    const now = performance.now();
    this.analyser.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(s / this.buf.length);
    if (this.onLevel) this.onLevel(rms);

    // mentre parla la voce o suona un beep, non ascolto
    if (this.deaf || now < this.mutedUntil) { this.resetDetect(); this.prevRms = rms; return; }

    const onset = rms > this.prevRms * 1.5 && rms > CONFIG.minRms * 3;   // nuova pennata
    this.prevRms = rms;
    if (rms < CONFIG.minRms) {
      if (now - this.lastSound > CONFIG.silenceMs) { this.resetDetect(); if (this.onPitch) this.onPitch(null); }
      return;
    }
    this.lastSound = now;
    if (onset) this.resetDetect();

    const f = yin(this.buf, this.ctx.sampleRate);
    if (f < 60 || f > 1000) return;
    const midiF = 69 + 12 * Math.log2(f / CONFIG.a4);
    const midi = Math.round(midiF);
    const cents = (midiF - midi) * 100;
    if (this.onPitch) this.onPitch({ f, midi, cents });

    if (midi === this.cand) this.candCount++; else { this.cand = midi; this.candCount = 1; }
    if (this.candCount >= CONFIG.stableFrames && midi !== this.current) {
      this.current = midi;
      if (this.onNote) this.onNote({ midi, pc: pcOf(midi), cents, f });
    }
  },

  /* ----- suoni ----- */
  gain(v) { return Math.min(0.95, v * this.sfx); },

  beep(freq, dur = 0.12, type = 'sine', vol = 0.18) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(this.gain(vol), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
    this.muteFor(dur * 1000 + 250);
  },
  ding() { this.beep(880, 0.1); setTimeout(() => this.beep(1320, 0.15), 110); },
  buzz() { this.beep(160, 0.35, 'sawtooth', 0.12); },

  // Nota "pizzicata" per l'allenamento a orecchio
  tone(midi, dur = 0.8) {
    if (!this.ctx) return;
    const f = midiToFreq(midi), t = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(this.gain(0.3), t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.ctx.destination);
    [['triangle', f, 1], ['sine', f * 2, 0.35]].forEach(([type, fr, k]) => {
      const o = this.ctx.createOscillator(), og = this.ctx.createGain();
      o.type = type; o.frequency.value = fr; og.gain.value = k;
      o.connect(og); og.connect(g);
      o.start(t); o.stop(t + dur + 0.05);
    });
  },

  // Suona una serie di note (MIDI); null = pausa più lunga. Mentre suona, non ascolto.
  playSeq(midis, noteMs = 700, gapMs = 180) {
    this.deaf = true;
    return new Promise(resolve => {
      let i = 0;
      const next = () => {
        if (!this.ctx || i >= midis.length) { this.deaf = false; this.muteFor(350); resolve(); return; }
        const m = midis[i++];
        if (m === null) { setTimeout(next, gapMs * 2); return; }
        this.tone(m, noteMs / 1000);
        setTimeout(next, noteMs + gapMs);
      };
      next();
    });
  },
};


/* =====================================================================
   5. VOCE
   ===================================================================== */
function savedSetting(id) {
  try { return (JSON.parse(localStorage.getItem('pentaTrainer.settings') || '{}'))[id]; } catch (e) { return undefined; }
}

const Voice = {
  on: true, voice: null, vol: 1, rate: 1, gen: 0,

  init() {
    if (!('speechSynthesis' in window)) return;
    this.populate();
    speechSynthesis.onvoiceschanged = () => this.populate();
  },

  // Riempie il menu con le voci installate (le italiane per prime)
  populate() {
    const sel = $('voiceName');
    if (!sel || !('speechSynthesis' in window)) return;
    const all = speechSynthesis.getVoices();
    const keep = sel.value || savedSetting('voiceName') || '';
    sel.innerHTML = '<option value="">Automatica (italiano)</option>';
    const isIt = v => v.lang.toLowerCase().startsWith('it');
    const add = (list, label) => {
      if (!list.length) return;
      const g = document.createElement('optgroup'); g.label = label;
      list.forEach(v => { const o = document.createElement('option'); o.value = v.voiceURI; o.textContent = `${v.name} (${v.lang})`; g.appendChild(o); });
      sel.appendChild(g);
    };
    add(all.filter(isIt), 'Italiano');
    add(all.filter(v => !isIt(v)), 'Altre lingue');
    sel.value = keep;
    if (sel.value !== keep) sel.value = '';
    this.configure();
  },

  // Legge le impostazioni dalla pagina
  configure() {
    this.on = $('voice').checked;
    this.vol = +$('voiceVol').value;
    this.rate = +$('voiceRate').value;
    if (!('speechSynthesis' in window)) return;
    const all = speechSynthesis.getVoices(), uri = $('voiceName').value;
    this.voice = (uri && all.find(v => v.voiceURI === uri))
      || all.find(v => v.lang === 'it-IT') || all.find(v => v.lang.toLowerCase().startsWith('it')) || null;
  },

  // Restituisce una Promise che si risolve quando ha finito di parlare
  say(text) {
    if (!this.on || !('speechSynthesis' in window)) return Promise.resolve();
    speechSynthesis.cancel();
    const my = ++this.gen;
    return new Promise(resolve => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'it-IT'; u.rate = this.rate; u.volume = this.vol;
      if (this.voice) { u.voice = this.voice; u.lang = this.voice.lang; }
      let done = false;
      const fin = () => {
        if (done) return; done = true;
        if (my === this.gen) { Mic.deaf = false; Mic.muteFor(250); }
        resolve();
      };
      u.onend = fin; u.onerror = fin;
      Mic.deaf = true;
      setTimeout(fin, CONFIG.speechTimeoutMs);
      speechSynthesis.speak(u);
    });
  },
  cancel() { this.gen++; if ('speechSynthesis' in window) speechSynthesis.cancel(); Mic.deaf = false; },
};

const boxSay = i => SCALE.unit.spoken + ' ' + BOX_SPOKEN[i];


/* =====================================================================
   6. INTERFACCIA
   ===================================================================== */
const UI = {
  show({ kicker = '', big = '', sub = '', kind = '' }) {
    $('kicker').textContent = kicker;
    $('big').textContent = big;
    $('sub').textContent = sub;
    $('stage').dataset.kind = kind;
  },

  chips(items) {
    const el = $('chips');
    el.innerHTML = '';
    items.forEach(it => {
      const d = document.createElement('div');
      d.className = 'chip ' + (it.state || '');
      d.innerHTML = `<b>${it.big}</b><span>${it.small || ''}</span>`;
      el.appendChild(d);
    });
  },

  timer(frac, text) {
    $('timerWrap').classList.remove('hidden');
    const bar = $('timerBar');
    bar.style.width = Math.max(0, Math.min(1, frac)) * 100 + '%';
    bar.classList.toggle('low', frac < 0.25);
    $('timerText').textContent = text;
  },
  hideTimer() { $('timerWrap').classList.add('hidden'); },

  flash(ok) {
    const st = $('stage');
    st.classList.remove('flash-ok', 'flash-bad');
    void st.offsetWidth;
    st.classList.add(ok ? 'flash-ok' : 'flash-bad');
    setTimeout(() => st.classList.remove('flash-ok', 'flash-bad'), 700);
  },

  heard(info) {
    $('heard').textContent = info
      ? `${NOTE_NAMES[pcOf(info.midi)]} · ${info.f.toFixed(1)} Hz`
      : '–';
  },
  // Accordatore: nota, Hz, scostamento in cent. info null = silenzio.
  tunerHist: [],
  tuner(info) {
    if ($('tuner').hidden) return;
    const note = $('tunerNote'), needle = $('tunerNeedle');
    if (!info) {
      this.tunerHist = [];
      note.textContent = '–'; note.style.color = '';
      $('tunerInfo').textContent = Session.running ? 'Suona una corda' : 'Premi Avvia e suona una corda';
      needle.style.left = '50%'; needle.style.background = '';
      return;
    }
    const h = this.tunerHist; h.push(info.f); if (h.length > 5) h.shift();
    const f = [...h].sort((a, b) => a - b)[h.length >> 1];     // mediana: ago meno nervoso
    const midiF = 69 + 12 * Math.log2(f / CONFIG.a4), midi = Math.round(midiF), cents = (midiF - midi) * 100;
    const col = Math.abs(cents) < 5 ? 'var(--ok)' : Math.abs(cents) < 15 ? 'var(--warn)' : 'var(--bad)';
    note.textContent = NOTE_NAMES[pcOf(midi)] + (Math.floor(midi / 12) - 1);
    note.style.color = col; needle.style.background = col;
    needle.style.left = (50 + Math.max(-50, Math.min(50, cents))) + '%';
    $('tunerInfo').textContent = `${f.toFixed(1)} Hz · ${cents > 0 ? '+' : ''}${cents.toFixed(0)} cent (giusta: ${midiToFreq(midi).toFixed(1)} Hz)`;
  },

  level(rms) { $('level').style.width = Math.min(100, rms * 600) + '%'; },

  // Diagramma del manico con il box.
  //   boxIdx null  = nessun box
  //   opt.hidden   = nasconde il diagramma (mostra solo un messaggio)
  //   opt.msg      = messaggio al posto del diagramma
  //   opt.highlight = elenco di note (pc) da evidenziare in verde
  fretboard(rootPc, boxIdx, opt = {}) {
    const el = $('fretboard');
    if (boxIdx == null || opt.hidden) {
      const msg = opt.msg || (opt.hidden ? 'Diagramma nascosto: trova la nota a memoria.' : 'Nessun box di riferimento: suona dove vuoi sul manico.');
      el.innerHTML = `<p class="fb-empty">${msg}</p>`;
      return;
    }
    const notes = boxNotes(rootPc, boxIdx);
    const hl = opt.highlight || [];
    const fr = notes.map(n => n.fret);
    let lo = Math.max(0, Math.min(...fr) - 1), hi = Math.max(...fr) + 1;
    while (hi - lo < 5) { if (hi < CONFIG.maxFret) hi++; else if (lo > 0) lo--; else break; }
    const n = hi - lo + 1;
    const W = 680, H = 236, left = 54, right = 14, top = 26, sp = 34;
    const cw = (W - left - right) / n;
    const X = f => left + (f - lo + 0.5) * cw;
    const Y = s => top + (5 - s) * sp;          // 1ª corda in alto
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${SCALE.unit.cap} ${boxIdx + 1}">`;
    svg += `<rect class="fb-board" x="${left}" y="${top - 12}" width="${W - left - right}" height="${5 * sp + 24}" rx="6"/>`;
    // segnatasti
    [3, 5, 7, 9, 12, 15, 17, 19, 21].forEach(f => {
      if (f < lo || f > hi) return;
      const cy = top + 2.5 * sp;
      if (f === 12) svg += `<circle class="fb-inlay" cx="${X(f)}" cy="${cy - sp}" r="7"/><circle class="fb-inlay" cx="${X(f)}" cy="${cy + sp}" r="7"/>`;
      else svg += `<circle class="fb-inlay" cx="${X(f)}" cy="${cy}" r="7"/>`;
    });
    // barrette
    for (let i = 0; i <= n; i++) {
      const x = left + i * cw;
      const nut = (lo === 0 && i === 1);
      svg += `<line class="${nut ? 'fb-nut' : 'fb-fret'}" x1="${x}" y1="${top - 12}" x2="${x}" y2="${top + 5 * sp + 12}"/>`;
    }
    // corde e nomi
    for (let s = 0; s < 6; s++) {
      svg += `<line class="fb-string" stroke-width="${1 + (5 - s) * 0.35}" x1="${left}" y1="${Y(s)}" x2="${W - right}" y2="${Y(s)}"/>`;
      svg += `<text class="fb-name" x="${left - 22}" y="${Y(s)}">${STRING_LABELS[s]}</text>`;
    }
    // note
    notes.forEach(nt => {
      const cls = 'fb-dot' + (nt.deg === 0 ? ' root' : '') + (hl.includes(nt.pc) ? ' target' : '');
      svg += `<circle class="${cls}" cx="${X(nt.fret)}" cy="${Y(nt.string)}" r="13"/>`;
      svg += `<text class="fb-label" x="${X(nt.fret)}" y="${Y(nt.string)}">${DEGREES[nt.deg].label}</text>`;
    });
    // numeri dei tasti
    for (let f = lo; f <= hi; f++) svg += `<text class="fb-num" x="${X(f)}" y="${H - 8}">${f}</text>`;
    svg += '</svg>';
    const roots = noteSpots(rootPc, boxIdx, rootPc).map(spotText).join(' · ');
    el.innerHTML = svg + `<p class="fb-caption">Fondamentali (${NOTE_NAMES[rootPc]}) · ${roots}</p>`;
  },
};


/* =====================================================================
   7. STATISTICHE
   Salvate nel browser. Chiave = modalità:scala (es. "degrees:minpent").
   Per ogni chiave: round riusciti/mancati, tempi, record, e i risultati
   per singolo grado.
   ===================================================================== */
const MODE_LABELS = {
  box: 'Percorso nei box', degrees: 'Gradi a tempo', find: 'Trova la nota', ear: 'Allenamento a orecchio',
};

const Stats = {
  KEY: 'pentaTrainer.stats',
  data: { modes: {}, deg: {} },
  streaks: {},

  load() {
    try { const d = JSON.parse(localStorage.getItem(this.KEY)); if (d && d.modes && d.deg) this.data = d; } catch (e) {}
    // vecchie statistiche (senza scala) = pentatonica minore
    ['modes', 'deg'].forEach(part => Object.keys(this.data[part]).forEach(k => {
      if (!k.includes(':')) { this.data[part][k + ':minpent'] = this.data[part][k]; delete this.data[part][k]; }
    }));
    this.render();
  },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.data)); } catch (e) {} },

  key() {
    const running = Session.running && Session.S;
    return (running ? Session.S.mode : document.querySelector('input[name=mode]:checked').value) + ':' +
           (running ? Session.S.scale : $('scale').value);
  },
  m(k) { return this.data.modes[k] || (this.data.modes[k] = { hits: 0, misses: 0, stray: 0, tsum: 0, tn: 0, best: 0 }); },
  d(k, deg) {
    const o = this.data.deg[k] || (this.data.deg[k] = {});
    return o[deg] || (o[deg] = { hits: 0, misses: 0, tsum: 0, tn: 0 });
  },

  // Esito di un round intero
  round(ok, sec = 0) {
    const k = this.key(), m = this.m(k);
    if (ok) {
      m.hits++; m.tsum += sec; m.tn++;
      this.streaks[k] = (this.streaks[k] || 0) + 1;
      if (this.streaks[k] > m.best) m.best = this.streaks[k];
    } else { m.misses++; this.streaks[k] = 0; }
    this.save(); this.render();
  },
  // Esito di una singola nota (per grado)
  note(deg, ok, sec = 0) {
    const d = this.d(this.key(), deg);
    if (ok) { d.hits++; d.tsum += sec; d.tn++; } else d.misses++;
    this.save(); this.render();
  },
  strayNote() { this.m(this.key()).stray++; this.save(); this.render(); },

  reset(k) {
    delete this.data.modes[k]; delete this.data.deg[k]; this.streaks[k] = 0;
    this.save(); this.render();
  },

  render() {
    const k = this.key(), m = this.m(k), [mode, scaleId] = k.split(':'), sc = SCALES[scaleId];
    $('statsTitle').textContent = `Statistiche · ${MODE_LABELS[mode]} · ${sc.name}`;
    $('stHits').textContent = m.hits;
    $('stMiss').textContent = m.misses;
    $('stStreak').textContent = this.streaks[k] || 0;
    $('stBest').textContent = m.best;
    $('stStray').textContent = m.stray;
    $('stAvg').textContent = m.tn ? (m.tsum / m.tn).toFixed(1) + ' s' : '–';

    // tabella per grado
    const rows = sc.degrees.map((dg, i) => {
      const d = this.d(k, i), tot = d.hits + d.misses;
      return { label: dg.label + '°', hits: d.hits, tot, pct: tot ? Math.round(d.hits / tot * 100) : null,
               avg: d.tn ? (d.tsum / d.tn).toFixed(1) + ' s' : '–' };
    });
    const eligible = rows.filter(r => r.tot >= 3 && r.pct < 90);
    const weak = eligible.length ? eligible.reduce((a, b) => (b.pct < a.pct ? b : a)) : null;
    $('degBody').innerHTML = rows.map(r =>
      `<tr${r === weak ? ' class="weak"' : ''}><td>${r.label}</td><td>${r.hits}/${r.tot}</td>` +
      `<td>${r.pct == null ? '–' : r.pct + '%'}</td><td>${r.avg}</td></tr>`).join('');
    $('degNote').textContent = weak ? `Il grado da ripassare di più: ${weak.label}` : 'Servono almeno 3 tentativi per grado per capire dove sbagli di più.';
  },
};


/* =====================================================================
   8. MODALITÀ DI GIOCO
   Ogni modalità ha: start(S), stop(), tick(dt), onNote(n)
     S  = impostazioni lette dalla pagina
     n  = nota sentita { midi, pc, cents, f }
   ===================================================================== */
const rand = n => Math.floor(Math.random() * n);

// La nota sentita è quella giusta? (se c'è un box e il controllo ottava è attivo,
// deve anche essere un'altezza presente in quel box)
function matches(n, pc, boxIdx = null) {
  const S = Session.S;
  if (n.pc !== pc || Math.abs(n.cents) > S.tol) return false;
  if (S.strict && boxIdx != null) return boxMidis(S.keyPc, boxIdx).has(n.midi);
  return true;
}

/* ---------- Modalità 1: percorso nei box + sfida sulle note ---------- */
const BoxMode = {
  token: 0,

  start(S) {
    this.S = S; this.token++;
    this.step = -1; this.lastBox = -1; this.challenge = null;
    this.nextBox();
  },
  stop() { this.token++; },

  pickBox() {
    this.step++;
    const order = this.S.box.order, N = SCALE.boxes;
    if (order === 'seq') return this.step % N;
    if (order === 'pingpong') {
      const path = []; for (let i = 0; i < N; i++) path.push(i); for (let i = N - 2; i >= 1; i--) path.push(i);
      return path[this.step % path.length];
    }
    let b; do { b = rand(N); } while (b === this.lastBox);
    return b;
  },

  nextBox() {
    this.box = this.pickBox(); this.lastBox = this.box;
    this.elapsed = 0; this.dur = this.S.box.seconds;
    this.challengeAt = Math.random() < this.S.box.challengeP ? this.dur * (0.3 + Math.random() * 0.5) : null;
    this.showBox();
    Voice.say(boxSay(this.box));
  },

  showBox() {
    const [a, b] = boxRange(this.S.keyPc, this.box);
    UI.show({ kicker: SCALE.unit.vai, big: SCALE.unit.big + ' ' + (this.box + 1), sub: `tasti ${a}–${b}` });
    UI.chips([]);
    UI.fretboard(this.S.keyPc, this.box);
  },

  startChallenge() {
    const tok = this.token, S = this.S;
    this.challengeAt = null;
    // solo la fondamentale, oppure un grado qualsiasi della scala
    const deg = S.box.challengeTarget === 'any' ? rand(DEGREES.length) : 0;
    const pc = (S.keyPc + DEGREES[deg].semis) % 12;
    this.challenge = { left: S.box.challengeSeconds, armed: false, deg, pc };
    const hz = [...new Set(noteSpots(S.keyPc, this.box, pc).map(s => s.hz.toFixed(1)))].join(' · ');
    UI.show({
      kicker: deg === 0 ? 'Torna sulla fondamentale' : `Suona il ${DEGREES[deg].label}° grado`,
      big: NOTE_NAMES[pc].toUpperCase(), sub: `In questa zona: ${hz} Hz (vale qualsiasi ottava)`, kind: 'challenge',
    });
    UI.hideTimer();
    const say = deg === 0 ? 'Fondamentale: ' + spokenNote(pc) : DEGREES[deg].spoken + ': ' + spokenNote(pc);
    Voice.say(say).then(() => {
      if (tok === this.token && this.challenge) this.challenge.armed = true;
    });
  },

  endChallenge(ok) {
    this.challenge = null;
    UI.flash(ok);
    this.showBox();
  },

  tick(dt) {
    const c = this.challenge;
    if (c) {
      if (!c.armed) return;
      c.left -= dt;
      UI.timer(c.left / this.S.box.challengeSeconds, Math.max(0, c.left).toFixed(1) + ' s');
      if (c.left <= 0) { Stats.note(c.deg, false); Stats.round(false); Mic.buzz(); this.endChallenge(false); }
      return;
    }
    this.elapsed += dt;
    UI.timer(1 - this.elapsed / this.dur, Math.ceil(Math.max(0, this.dur - this.elapsed)) + ' s');
    if (this.challengeAt != null && this.elapsed >= this.challengeAt) { this.startChallenge(); return; }
    if (this.elapsed >= this.dur) this.nextBox();
  },

  onNote(n) {
    const c = this.challenge;
    if (!c || !c.armed) return;
    if (matches(n, c.pc, this.box)) {
      const t = this.S.box.challengeSeconds - c.left;
      Stats.note(c.deg, true, t); Stats.round(true, t);
      Mic.ding();
      this.endChallenge(true);
    } else Stats.strayNote();
  },
};

/* ---------- Base comune alle modalità "suona questa sequenza di note" ----------
   Chi la usa deve definire: key (nome in S), present(tok), chipLabel(deg, i)
   e, se vuole, pool(), reveal(), resultPause(). */
const SeqBase = {
  token: 0,

  start(S) {
    this.S = S; this.token++;
    this.prevLast = -1; this.pause = 0; this.armed = false; this.over = false;
    this.newRound();
  },
  stop() { this.token++; },

  cfg() { return this.S[this.key]; },
  pool() { return DEGREES.map((_, i) => i); },
  resultPause() { return CONFIG.resultPauseMs / 1000; },
  reveal() {},
  targetPc(i) { return (this.S.keyPc + DEGREES[this.seq[i]].semis) % 12; },
  pickBoxIdx(ref) { return (ref == null || ref === 'none') ? null : ref === 'random' ? rand(SCALE.boxes) : +ref; },

  newRound() {
    const tok = this.token, c = this.cfg(), pool = this.pool();
    this.seq = [];
    let prev = this.prevLast;                     // evito di iniziare con la nota appena suonata
    for (let i = 0; i < c.length; i++) {
      let d; do { d = pool[rand(pool.length)]; } while (d === prev);
      this.seq.push(d); prev = d;
    }
    this.prevLast = prev;
    this.idx = 0; this.over = false; this.armed = false;
    this.total = c.perNote * c.length; this.left = this.total; this.noteT = 0;
    this.boxIdx = this.pickBoxIdx(c.boxRef);
    this.present(tok);
  },

  arm(tok) { if (tok === this.token) { this.armed = true; this.noteT = 0; } },

  renderChips(failFrom = -1) {
    UI.chips(this.seq.map((d, i) => {
      const c = this.chipLabel(d, i);
      const state = failFrom >= 0 && i >= failFrom ? 'fail' : i < this.idx ? 'done' : i === this.idx ? 'current' : '';
      return { big: c.big, small: c.small, state };
    }));
  },

  finishRound(ok) {
    this.armed = false; this.over = true;
    this.pause = this.resultPause();
    if (ok) {
      Stats.round(true, this.total - this.left); Mic.ding();
      this.renderChips();
      UI.show({ kicker: 'Bravo!', big: '', sub: '' });
    } else {
      Stats.note(this.seq[this.idx], false);
      Stats.round(false); Mic.buzz();
      this.renderChips(this.idx);
      UI.show({ kicker: 'Tempo scaduto', big: '', sub: '' });
    }
    this.reveal();
    UI.flash(ok);
  },

  tick(dt) {
    if (this.pause > 0) {
      this.pause -= dt;
      if (this.pause <= 0) this.newRound();
      return;
    }
    if (!this.armed) return;
    this.left -= dt; this.noteT += dt;
    UI.timer(this.left / this.total, Math.max(0, this.left).toFixed(1) + ' s');
    if (this.left <= 0) this.finishRound(false);
  },

  onNote(n) {
    if (!this.armed) return;
    if (matches(n, this.targetPc(this.idx), this.boxIdx)) {
      Stats.note(this.seq[this.idx], true, this.noteT);
      this.noteT = 0; this.idx++;
      Mic.beep(660, 0.06);
      if (this.idx >= this.seq.length) this.finishRound(true); else this.renderChips();
    } else Stats.strayNote();
  },
};

/* ---------- Modalità 2: gradi a tempo ("suona il 4°, poi il 5°…") ---------- */
const DegreeMode = Object.assign(Object.create(SeqBase), {
  key: 'deg',

  chipLabel(d, i) {
    return { big: DEGREES[d].label + '°', small: this.S.deg.showNames ? NOTE_NAMES[(this.S.keyPc + DEGREES[d].semis) % 12] : '' };
  },

  present(tok) {
    const S = this.S, U = SCALE.unit;
    UI.show({ kicker: this.boxIdx == null ? 'Suona questi gradi' : `Suona questi gradi ${U.inn} ${this.boxIdx + 1}`, big: '', sub: '' });
    this.renderChips();
    UI.fretboard(S.keyPc, this.boxIdx);
    UI.timer(1, this.total.toFixed(1) + ' s');
    const spoken = this.seq.map(d => DEGREES[d].spoken).join(', ');
    const intro = this.boxIdx == null ? '' : boxSay(this.boxIdx) + '. ';
    Voice.say(intro + spoken).then(() => this.arm(tok));
  },
});

/* ---------- Modalità 3: trova la nota ("trova SOL nel box 3") ---------- */
const FindMode = Object.assign(Object.create(SeqBase), {
  key: 'find',
  resultPause() { return CONFIG.revealPauseMs / 1000; },

  chipLabel(d, i) {
    return { big: NOTE_NAMES[(this.S.keyPc + DEGREES[d].semis) % 12], small: this.cfg().showDeg ? DEGREES[d].label + '°' : '' };
  },

  fretOpts(hidden, highlight) {
    return { hidden, highlight, msg: this.boxIdx == null ? 'Cerca la nota dove vuoi sul manico.' : undefined };
  },

  present(tok) {
    const S = this.S, c = this.cfg(), U = SCALE.unit;
    UI.show({ kicker: this.boxIdx == null ? 'Trova la nota sul manico' : `Trova la nota ${U.inn} ${this.boxIdx + 1}`, big: '', sub: '' });
    this.renderChips();
    UI.fretboard(S.keyPc, this.boxIdx, this.fretOpts(!c.showBox));
    UI.timer(1, this.total.toFixed(1) + ' s');
    const names = this.seq.map(d => spokenNote((S.keyPc + DEGREES[d].semis) % 12)).join(', ');
    const intro = this.boxIdx == null ? '' : boxSay(this.boxIdx) + '. ';
    Voice.say(intro + names).then(() => this.arm(tok));
  },

  // a fine round mostro dove stavano le note
  reveal() {
    if (this.boxIdx != null) UI.fretboard(this.S.keyPc, this.boxIdx, { highlight: this.seq.map((d, i) => this.targetPc(i)) });
  },
});

/* ---------- Modalità 4: allenamento a orecchio ----------
   Il programma suona una (o più) note; tu le ripeti sulla chitarra. */
const EarMode = Object.assign(Object.create(SeqBase), {
  key: 'ear',
  playing: false,
  resultPause() { return CONFIG.revealPauseMs / 1000; },
  pool() { return this.S.ear.pool === 'easy' ? SCALE.easy : DEGREES.map((_, i) => i); },

  chipLabel(d, i) {
    if (i < this.idx || this.over) return { big: DEGREES[d].label + '°', small: NOTE_NAMES[(this.S.keyPc + DEGREES[d].semis) % 12] };
    return { big: '?', small: '' };
  },

  rootMidi() { return 48 + this.S.keyPc; },     // fondamentale tra Do3 e Si3

  phrase(withRoot) {
    const r = this.rootMidi(), out = [];
    if (withRoot) out.push(r, null);
    this.seq.forEach(d => out.push(r + DEGREES[d].semis));
    return out;
  },

  play(withRoot, tok) {
    this.playing = true; this.armed = false;
    return Mic.playSeq(this.phrase(withRoot)).then(() => {
      this.playing = false;
      if (tok === this.token) {
        UI.show({ kicker: 'Ora suona quello che hai sentito', big: '', sub: '' });
        this.arm(tok);
      }
    });
  },

  present(tok) {
    const S = this.S, c = this.cfg();
    UI.show({ kicker: 'Ascolta…', big: '', sub: '' });
    this.renderChips();
    UI.fretboard(S.keyPc, null, { msg: 'Ascolta e poi suona le note che senti, ad orecchio.' });
    UI.timer(1, this.total.toFixed(1) + ' s');
    this.firstRound = (this.firstRound === null);     // vero solo al primo round della sessione
    const withRoot = c.ref === 'each' || (c.ref === 'first' && this.firstRound);
    this.play(withRoot, tok);
  },

  // pulsante "Riascolta": rifà sentire fondamentale e note (il tempo è fermo)
  replay() {
    if (this.playing || this.pause > 0 || this.over) return;
    UI.show({ kicker: 'Ascolta…', big: '', sub: '' });
    this.play(this.cfg().ref !== 'none', this.token);
  },
});
EarMode.start = function (S) { this.firstRound = null; SeqBase.start.call(this, S); };

const MODES = { box: BoxMode, degrees: DegreeMode, find: FindMode, ear: EarMode };


/* =====================================================================
   9. SESSIONE E IMPOSTAZIONI
   ===================================================================== */
const Session = {
  running: false, mode: null, timer: null, last: 0, S: null,

  async start() {
    const S = readSettings();
    $('err').style.display = 'none';
    setScale(S.scale);
    Voice.configure();
    Mic.sfx = S.sfx;
    CONFIG.minRms = S.sens;
    const res = await Mic.start($('dev').value);
    if (!res.ok) {
      $('err').textContent = 'Impossibile accedere all’ingresso audio (' + res.error + '). Controlla i permessi del browser e l’ingresso predefinito del sistema.';
      $('err').style.display = 'block';
      return;
    }
    refreshDevices();
    this.S = S; this.running = true;
    Stats.streaks[S.mode + ':' + S.scale] = 0; Stats.render();
    Mic.onNote = n => this.mode && this.mode.onNote(n);
    Mic.onLevel = rms => UI.level(rms);
    Mic.onPitch = info => { UI.heard(info); UI.tuner(info); };
    UI.tuner(null);
    $('settingsSet').disabled = true;
    setBoxButtons(false);
    $('replayBtn').hidden = S.mode !== 'ear';
    $('startBtn').textContent = 'Ferma'; $('startBtn').classList.add('stop');
    this.mode = MODES[S.mode];
    this.mode.start(S);
    this.last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now(), dt = (now - this.last) / 1000;
      this.last = now;
      this.mode.tick(dt);
    }, 50);
  },

  stop() {
    clearInterval(this.timer);
    if (this.mode) this.mode.stop();
    Voice.cancel(); Mic.stop();
    this.running = false; this.mode = null;
    $('settingsSet').disabled = false;
    setBoxButtons(true);
    $('replayBtn').hidden = true;
    $('startBtn').textContent = 'Avvia'; $('startBtn').classList.remove('stop');
    UI.hideTimer(); UI.chips([]); UI.heard(null); UI.level(0); UI.tuner(null);
    UI.show({ kicker: 'Pronto', big: '–', sub: 'Scegli la tonalità e premi Avvia' });
    previewBox(0);
    Stats.render();
  },
};

function readSettings() {
  const num = (id, lo, hi) => Math.min(hi, Math.max(lo, +$(id).value || lo));
  return {
    keyPc: +$('key').value,
    scale: $('scale').value,
    mode: document.querySelector('input[name=mode]:checked').value,
    tol: +$('tol').value,
    sens: +$('sens').value,
    strict: $('strict').checked,
    sfx: +$('sfxVol').value,
    box: {
      seconds: num('boxSeconds', 5, 300),
      order: $('boxOrder').value,
      challengeP: +$('challengeFreq').value,
      challengeTarget: $('challengeTarget').value,
      challengeSeconds: num('challengeSeconds', 2, 30),
    },
    deg: {
      length: +$('degLength').value,
      perNote: num('degPerNote', 1, 20),
      showNames: $('degNames').checked,
      boxRef: $('degBox').value,
    },
    find: {
      length: +$('findLength').value,
      perNote: num('findPerNote', 2, 30),
      boxRef: $('findBox').value,
      showBox: $('findShowBox').checked,
      showDeg: $('findShowDeg').checked,
    },
    ear: {
      length: +$('earLength').value,
      perNote: num('earPerNote', 2, 30),
      ref: $('earRef').value,
      pool: $('earPool').value,
    },
  };
}

/* ----- anteprima dei box quando non si sta suonando ----- */
function previewBox(i) {
  const k = +$('key').value;
  const [a, b] = boxRange(k, i);
  UI.fretboard(k, i);
  $('stageKey').innerHTML = `Tonalità: <b>${NOTE_NAMES[k]} ${SCALE.quality}</b> · ${SCALE.name}`;
  if (!Session.running) UI.show({ kicker: `${SCALE.unit.cap} ${i + 1}`, big: '–', sub: `tasti ${a}–${b}` });
}
function setBoxButtons(on) { document.querySelectorAll('#boxbtns button').forEach(b => b.disabled = !on); }

async function refreshDevices() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    const sel = $('dev'), cur = sel.value;
    sel.innerHTML = '<option value="">Predefinito</option>';
    devs.forEach(d => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || 'Ingresso audio'; sel.appendChild(o); });
    sel.value = cur;
  } catch (e) {}
}

/* ----- tutto ciò che dipende dalla scala scelta ----- */
function applyScale() {
  setScale($('scale').value);
  const U = SCALE.unit, N = SCALE.boxes;

  // menu dei box/posizioni (mantengo la scelta se ancora valida)
  [['degBox', 'none'], ['findBox', 'random']].forEach(([id, def]) => {
    const sel = $(id), cur = sel.value;
    sel.innerHTML = '<option value="none">Nessuno (tutto il manico)</option><option value="random">Casuale ad ogni round</option>';
    for (let i = 0; i < N; i++) { const o = document.createElement('option'); o.value = String(i); o.textContent = `${U.cap} ${i + 1}`; sel.appendChild(o); }
    sel.value = cur;
    if (sel.value !== cur) sel.value = def;
  });

  // pulsanti "esplora"
  $('boxbtns').innerHTML = '';
  for (let i = 0; i < N; i++) {
    const b = document.createElement('button');
    b.textContent = `${U.cap} ${i + 1}`;
    b.onclick = () => previewBox(i);
    $('boxbtns').appendChild(b);
  }

  // testi
  const labels = ids => ids.map(i => DEGREES[i].label).join(', ');
  $('exploreLabel').textContent = `Esplora ${U.plural}:`;
  $('lblBoxSeconds').textContent = `Secondi per ogni ${U.one}`;
  $('optSeq').textContent = `1 → 2 → … → ${N} (poi ricomincia)`;
  $('optPing').textContent = `Avanti e indietro (1…${N}…1)`;
  $('lblDegBox').textContent = `${U.cap} di riferimento`;
  $('lblFindBox').textContent = U.cap;
  $('optEarAll').textContent = `Tutti i gradi (${labels(DEGREES.map((_, i) => i))})`;
  $('optEarEasy').textContent = `Solo ${labels(SCALE.easy)} (facile)`;
}

/* ----- salvataggio impostazioni nel browser ----- */
const SETTING_IDS = ['key', 'scale', 'modeBox', 'modeDeg', 'modeFind', 'modeEar',
  'boxSeconds', 'boxOrder', 'challengeFreq', 'challengeTarget', 'challengeSeconds',
  'degLength', 'degPerNote', 'degBox', 'degNames',
  'findLength', 'findPerNote', 'findBox', 'findShowBox', 'findShowDeg',
  'earLength', 'earPerNote', 'earRef', 'earPool',
  'voice', 'voiceName', 'voiceVol', 'voiceRate', 'sfxVol', 'tol', 'sens', 'strict', 'showBox', 'showTuner'];

function saveSettings() {
  try {
    const o = {};
    SETTING_IDS.forEach(id => { const e = $(id); o[id] = (e.type === 'checkbox' || e.type === 'radio') ? e.checked : e.value; });
    localStorage.setItem('pentaTrainer.settings', JSON.stringify(o));
  } catch (e) {}
}
function loadSettings() {
  try {
    const o = JSON.parse(localStorage.getItem('pentaTrainer.settings') || '{}');
    if (o.scale) $('scale').value = o.scale;
    applyScale();                                   // prima la scala: crea le opzioni dei box
    SETTING_IDS.forEach(id => {
      if (!(id in o) || id === 'voiceName') return; // la voce si ripristina quando l'elenco è pronto
      const e = $(id);
      if (e.type === 'checkbox' || e.type === 'radio') e.checked = o[id]; else e.value = o[id];
    });
  } catch (e) { applyScale(); }
}

function syncModeCfg() {
  const m = document.querySelector('input[name=mode]:checked').value;
  $('cfgBox').hidden = m !== 'box';
  $('cfgDeg').hidden = m !== 'degrees';
  $('cfgFind').hidden = m !== 'find';
  $('cfgEar').hidden = m !== 'ear';
}

/* ----- mostra/nascondi manico e accordatore (anche durante l'esercizio) ----- */
function syncVisibility() {
  $('fretboard').hidden = !$('showBox').checked;
  $('tuner').hidden = !$('showTuner').checked;
  UI.tuner(null);
}

/* ----- avvio della pagina ----- */
(function init() {
  NOTE_NAMES.forEach((n, i) => { const o = document.createElement('option'); o.value = i; o.textContent = n; $('key').appendChild(o); });
  $('key').value = 9;                       // La
  loadSettings();
  syncModeCfg();
  Voice.init(); Voice.configure(); Stats.load(); UI.hideTimer(); refreshDevices();

  document.querySelectorAll('#settings input, #settings select').forEach(e => e.addEventListener('change', () => {
    if (e.id === 'scale') { applyScale(); }
    saveSettings(); syncModeCfg(); Voice.configure();
    if ((e.id === 'key' || e.id === 'scale') && !Session.running) previewBox(0);
    if (e.name === 'mode' || e.id === 'scale') Stats.render();
  }));
  $('voiceTest').onclick = () => { Voice.configure(); Voice.say('Box tre. Fondamentale: ' + spokenNote(+$('key').value)); };
  $('startBtn').onclick = () => Session.running ? Session.stop() : Session.start();
  $('replayBtn').onclick = () => { if (Session.running && Session.mode === EarMode) EarMode.replay(); };
  document.addEventListener('keydown', e => {
    if ((e.key === 'r' || e.key === 'R') && Session.running && Session.mode === EarMode) EarMode.replay();
  });
  ['showBox', 'showTuner'].forEach(id => $(id).addEventListener('change', () => { saveSettings(); syncVisibility(); }));
  syncVisibility();
  $('resetStats').onclick = () => Stats.reset(Stats.key());
  previewBox(0);
})();
