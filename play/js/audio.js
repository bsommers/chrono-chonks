// audio.js — procedural Web Audio sound module for
// "Chrono-Chonks & The Tardy Jessie".
//
// No samples, no dependencies. Everything is synthesized at runtime.
//
//   import { createAudio } from './audio.js';
//   const audio = createAudio();      // does NOT create an AudioContext
//   button.onclick = () => audio.init();   // must come from a user gesture
//
// Every method is a safe no-op before init() and never throws.

const MASTER_LEVEL = 0.8;
const SFX_LEVEL = 1.0;
const MUSIC_LEVEL = 0.2; // about -14 dB below the sfx bus

const BPM_MIN = 92;
const BPM_MAX = 132;
const SCHEDULER_INTERVAL_MS = 25;
const SCHEDULE_AHEAD = 0.1; // seconds
const SWING = 0.1; // fraction of a 16th that odd 16ths are delayed by
const SILENT = 0.0001;

const MOOD_NAMES = ['title', 'room1', 'room2', 'room3', 'victory'];

// Chords: bass root (MIDI) + a close voicing around middle C.
const CHORDS = {
  C: { root: 48, tones: [60, 64, 67] },
  Am: { root: 45, tones: [57, 60, 64] },
  F: { root: 53, tones: [57, 60, 65] },
  G: { root: 55, tones: [59, 62, 67] },
  Em: { root: 52, tones: [59, 64, 67] },
  Dm: { root: 50, tones: [57, 62, 65] },
};

const PROGRESSIONS = {
  title: ['C', 'Am', 'F', 'G', 'C', 'Em', 'F', 'G'],
  room1: ['C', 'Am', 'F', 'G', 'C', 'Em', 'F', 'G'],
  room2: ['C', 'Am', 'F', 'G', 'C', 'Em', 'F', 'G'],
  room3: ['Am', 'F', 'C', 'G', 'Am', 'Dm', 'F', 'Em'],
  victory: ['C', 'F', 'G', 'C', 'Am', 'F', 'G', 'C'],
};

// Melody note pools. Major pentatonic on C; room3 adds B and F for a minor tinge.
const SCALE_MAJOR = [64, 67, 69, 72, 74, 76, 79, 81, 84];
const SCALE_MINORISH = [64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81];

// Melody rhythms as 16th-note positions within a bar.
const RHYTHMS = {
  title: [[0, 8], [4, 12], [0, 6, 12], [8], [0, 10]],
  normal: [
    [0, 4, 6, 8, 12],
    [0, 3, 6, 8, 10, 12],
    [0, 2, 4, 8, 11, 12, 14],
    [4, 6, 8, 12, 14],
    [0, 6, 8, 10],
    [0, 4, 8, 10, 12, 14],
    [2, 4, 6, 10, 12],
  ],
  victory: [
    [0, 2, 4, 6, 8, 10, 12, 14],
    [0, 3, 6, 8, 10, 12, 14],
    [0, 2, 4, 7, 8, 12],
    [0, 2, 3, 4, 8, 10, 11, 12],
  ],
  ending: [[0, 4, 8], [0, 6, 8], [0, 2, 4, 8]],
};

const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function rand(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function mtof(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function createAudio() {
  let ctx = null;
  let master = null;
  let compressor = null;
  let sfxBus = null;
  let musicBus = null;
  let musicVoices = null; // fades in/out on startMusic/stopMusic
  let noiseBuffer = null;
  let muted = false;

  // Music state (kept even before init so settings are not lost).
  let musicWanted = false;
  let musicTimer = null;
  let mood = 'room1';
  let pendingMood = null;
  let urgencyTarget = 0;
  let urgency = 0;
  let nextStepTime = 0;
  let step = 0;
  let bar = 0;
  let plan = null;
  let motifs = [];
  let bubbleMotif = null;
  let lastMelodyIndex = 4;

  // ------------------------------------------------------------------
  // Low-level helpers
  // ------------------------------------------------------------------

  function now() {
    return ctx.currentTime + 0.005;
  }

  function getNoise() {
    if (!noiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 2);
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    return noiseBuffer;
  }

  function oscNode(type, freq, t, stopAt) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.start(t);
    if (stopAt !== undefined) o.stop(stopAt);
    return o;
  }

  function noiseNode(t, stopAt) {
    const s = ctx.createBufferSource();
    s.buffer = getNoise();
    s.loop = true;
    s.start(t, Math.random() * 1.5);
    if (stopAt !== undefined) s.stop(stopAt);
    return s;
  }

  function gainNode(value) {
    const g = ctx.createGain();
    g.gain.value = value;
    return g;
  }

  function filterNode(type, freq, q) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    if (q !== undefined) f.Q.value = q;
    return f;
  }

  function disconnectAll(nodes) {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch (e) {
        /* already disconnected */
      }
    }
  }

  // Connect src -> nodes[0] -> ... -> nodes[last]. The last node is the
  // destination bus and is left alone; everything before it is disconnected
  // once the source finishes playing.
  function wire(src, ...nodes) {
    let prev = src;
    for (const n of nodes) {
      prev.connect(n);
      prev = n;
    }
    const owned = [src, ...nodes.slice(0, -1)];
    src.onended = () => disconnectAll(owned);
  }

  // Percussive envelope: silent -> peak (linear attack) -> silent (exp decay).
  function perc(param, t, peak, attack, decay) {
    const p = Math.max(peak, SILENT * 2);
    param.setValueAtTime(SILENT, t);
    param.linearRampToValueAtTime(p, t + attack);
    param.exponentialRampToValueAtTime(SILENT, t + attack + decay);
  }

  // Sustained envelope: attack, hold, release.
  function hold(param, t, peak, attack, sustain, release) {
    const p = Math.max(peak, SILENT * 2);
    param.setValueAtTime(SILENT, t);
    param.linearRampToValueAtTime(p, t + attack);
    param.setValueAtTime(p, t + attack + sustain);
    param.exponentialRampToValueAtTime(SILENT, t + attack + sustain + release);
  }

  // One enveloped oscillator, optionally gliding in pitch.
  function tone(type, freq, t, dur, peak, dest, opts) {
    const o = opts || {};
    const attack = o.attack !== undefined ? o.attack : 0.004;
    const osc = oscNode(type, freq, t, t + attack + dur + 0.05);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(o.to, 1), t + (o.glide || dur));
    const g = gainNode(0);
    perc(g.gain, t, peak, attack, dur);
    wire(osc, g, dest);
    return osc;
  }

  // One enveloped, filtered noise burst, optionally sweeping the filter.
  function burst(filterType, freq, q, t, dur, peak, dest, opts) {
    const o = opts || {};
    const attack = o.attack !== undefined ? o.attack : 0.002;
    const src = noiseNode(t, t + attack + dur + 0.05);
    const f = filterNode(filterType, freq, q);
    f.frequency.setValueAtTime(freq, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(Math.max(o.to, 10), t + (o.glide || dur));
    const g = gainNode(0);
    perc(g.gain, t, peak, attack, dur);
    wire(src, f, g, dest);
    return src;
  }

  // ------------------------------------------------------------------
  // Instrument voices
  // ------------------------------------------------------------------

  // Marimba: sine fundamental + 4x partial that dies away quickly.
  function marimba(midi, t, vel, dest, length) {
    const f = mtof(midi);
    const dur = (0.32 + 28 / Math.max(f, 40)) * (length || 1);
    tone('sine', f, t, dur, vel, dest, { attack: 0.004 });
    if (f * 4 < 9000) tone('sine', f * 4, t, dur * 0.22, vel * 0.25, dest, { attack: 0.002 });
  }

  // Kalimba: slightly detuned sine pair + a short noise pluck.
  function kalimba(midi, t, vel, dest, length) {
    const f = mtof(midi);
    const dur = (0.55 + 110 / Math.max(f, 80)) * (length || 1);
    const stopAt = t + dur + 0.06;
    const g = gainNode(0);
    perc(g.gain, t, vel * 0.5, 0.003, dur);
    const a = oscNode('sine', f, t, stopAt);
    const b = oscNode('sine', f, t, stopAt);
    a.detune.setValueAtTime(-5, t);
    b.detune.setValueAtTime(6, t);
    wire(a, g, dest);
    b.connect(g);
    b.onended = () => disconnectAll([b]);
    burst('bandpass', Math.min(f * 4, 6000), 2, t, 0.025, vel * 0.45, dest, { attack: 0.001 });
  }

  // Glassy bell built from inharmonic partials.
  function bell(freq, t, dur, peak, dest, soft) {
    const partials = soft
      ? [[1, 1, 1], [2.0, 0.3, 0.7], [3.01, 0.12, 0.4]]
      : [[1, 1, 1], [2.76, 0.35, 0.6], [5.4, 0.15, 0.35], [8.93, 0.06, 0.2]];
    let total = 0;
    for (const p of partials) total += p[1];
    for (const [ratio, amp, durScale] of partials) {
      const f = freq * ratio;
      if (f > 12000) continue;
      tone('sine', f, t, dur * durScale, (peak * amp) / total, dest, { attack: 0.002 });
    }
  }

  // Bubbly blip: sine with a quick upward glide.
  function bubble(midi, t, vel, dest) {
    const f = mtof(midi);
    tone('sine', f * 0.7, t, 0.12, vel, dest, { attack: 0.003, to: f, glide: 0.04 });
  }

  // Soft clock-style percussion tick.
  function percTick(t, high, vel, dest) {
    burst('bandpass', high ? 3200 : 2100, 9, t, 0.03, Math.min(vel * 2.2, 0.5), dest, { attack: 0.001 });
    tone('sine', high ? 2400 : 1600, t, 0.012, vel * 0.4, dest, { attack: 0.001 });
  }

  // ------------------------------------------------------------------
  // Looping layers (purr, lift, rumble)
  // ------------------------------------------------------------------

  // build(out, t) must connect its graph into `out` and return every node it
  // created; anything with a stop() method is stopped when the layer fades out.
  function loopLayer(build, level, fade) {
    let current = null;
    return {
      start() {
        if (!ctx || current) return;
        const t = now();
        const out = gainNode(0);
        out.gain.setValueAtTime(SILENT, t);
        out.gain.linearRampToValueAtTime(level, t + fade);
        out.connect(sfxBus);
        let nodes = [];
        try {
          nodes = build(out, t) || [];
        } catch (e) {
          disconnectAll([out]);
          return;
        }
        current = { out, nodes };
      },
      stop() {
        if (!ctx || !current) return;
        const layer = current;
        current = null;
        const t = ctx.currentTime;
        try {
          const g = layer.out.gain;
          const value = Math.max(g.value, SILENT);
          g.cancelScheduledValues(t);
          g.setValueAtTime(value, t);
          g.linearRampToValueAtTime(SILENT, t + fade);
          for (const n of layer.nodes) {
            if (typeof n.stop === 'function') {
              try {
                n.stop(t + fade + 0.05);
              } catch (e) {
                /* never started or already stopped */
              }
            }
          }
        } catch (e) {
          /* fall through to cleanup */
        }
        setTimeout(() => disconnectAll([...layer.nodes, layer.out]), (fade + 0.2) * 1000);
      },
      isOn() {
        return !!current;
      },
    };
  }

  // Deep resonant purr: low sawtooths + a little breathy noise through a
  // lowpass, amplitude-modulated at ~25 Hz, with a slow inhale/exhale swell.
  const purrLayer = loopLayer(
    (out, t) => {
      const body = filterNode('lowpass', 170, 1.2);
      const am = gainNode(0.55);
      const breath = gainNode(0.85);

      const saw1 = oscNode('sawtooth', 46, t);
      const saw2 = oscNode('sawtooth', 69.5, t);
      const saw2Gain = gainNode(0.45);
      saw1.connect(body);
      saw2.connect(saw2Gain);
      saw2Gain.connect(body);

      const noise = noiseNode(t);
      const noiseBand = filterNode('bandpass', 280, 0.8);
      const noiseGain = gainNode(0.12);
      noise.connect(noiseBand);
      noiseBand.connect(noiseGain);
      noiseGain.connect(am);

      const flutter = oscNode('sine', 25, t);
      const flutterDepth = gainNode(0.45);
      flutter.connect(flutterDepth);
      flutterDepth.connect(am.gain);

      const breathLfo = oscNode('sine', 0.45, t);
      const breathDepth = gainNode(0.15);
      const pitchDepth = gainNode(3);
      breathLfo.connect(breathDepth);
      breathDepth.connect(breath.gain);
      breathLfo.connect(pitchDepth);
      pitchDepth.connect(saw1.frequency);

      body.connect(am);
      am.connect(breath);
      breath.connect(out);
      return [
        saw1, saw2, saw2Gain, noise, noiseBand, noiseGain, flutter, flutterDepth,
        breathLfo, breathDepth, pitchDepth, body, am, breath,
      ];
    },
    0.45,
    0.15
  );

  // Dumbwaiter lift: gentle motor hum + a soft ratchet clicking along.
  const liftLayer = loopLayer(
    (out, t) => {
      const hum1 = oscNode('triangle', 110, t);
      const hum2 = oscNode('sine', 165.4, t);
      const humGain = gainNode(0.22);
      const humFilter = filterNode('lowpass', 600, 0.7);
      hum1.connect(humGain);
      hum2.connect(humGain);
      humGain.connect(humFilter);
      humFilter.connect(out);

      const wobble = oscNode('sine', 3.1, t);
      const wobbleDepth = gainNode(1.6);
      wobble.connect(wobbleDepth);
      wobbleDepth.connect(hum1.frequency);

      const noise = noiseNode(t);
      const ratchetBand = filterNode('bandpass', 1900, 5);
      const gate = gainNode(0.2);
      const ratchetLfo = oscNode('sawtooth', 9, t);
      const ratchetDepth = gainNode(-0.2); // inverted saw = sharp attack, quick decay
      ratchetLfo.connect(ratchetDepth);
      ratchetDepth.connect(gate.gain);
      noise.connect(ratchetBand);
      ratchetBand.connect(gate);
      gate.connect(out);
      return [
        hum1, hum2, humGain, humFilter, wobble, wobbleDepth,
        noise, ratchetBand, gate, ratchetLfo, ratchetDepth,
      ];
    },
    0.3,
    0.15
  );

  // Purr-quake charge: low filtered noise + a trembling sub tone.
  const rumbleLayer = loopLayer(
    (out, t) => {
      const noise = noiseNode(t);
      const low = filterNode('lowpass', 90, 1.5);
      const noiseGain = gainNode(1.4);
      noise.connect(low);
      low.connect(noiseGain);

      const sub = oscNode('sine', 38, t);
      const sub2 = oscNode('triangle', 57, t);
      const subGain = gainNode(0.5);
      sub.connect(subGain);
      sub2.connect(subGain);

      const trem = gainNode(0.7);
      const tremLfo = oscNode('sine', 6.5, t);
      const tremDepth = gainNode(0.3);
      tremLfo.connect(tremDepth);
      tremDepth.connect(trem.gain);

      noiseGain.connect(trem);
      subGain.connect(trem);
      trem.connect(out);
      return [noise, low, noiseGain, sub, sub2, subGain, trem, tremLfo, tremDepth];
    },
    0.4,
    0.2
  );

  // ------------------------------------------------------------------
  // Lifecycle
  // ------------------------------------------------------------------

  function init() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return false;
    if (!ctx) {
      const created = new AC();
      const comp = created.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.005;
      comp.release.value = 0.2;
      const m = created.createGain();
      m.gain.value = muted ? 0 : MASTER_LEVEL;
      const sfx = created.createGain();
      sfx.gain.value = SFX_LEVEL;
      const music = created.createGain();
      music.gain.value = MUSIC_LEVEL;
      const voices = created.createGain();
      voices.gain.value = 1;
      voices.connect(music);
      sfx.connect(m);
      music.connect(m);
      m.connect(comp);
      comp.connect(created.destination);

      ctx = created;
      master = m;
      compressor = comp;
      sfxBus = sfx;
      musicBus = music;
      musicVoices = voices;
    }
    if (ctx.state !== 'running' && typeof ctx.resume === 'function') {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    // Honour a startMusic() that arrived before the first user gesture.
    if (musicWanted && !musicTimer) beginMusic();
    return true;
  }

  function setMuted(value) {
    muted = !!value;
    if (!ctx) return;
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(master.gain.value, t);
    master.gain.linearRampToValueAtTime(muted ? 0 : MASTER_LEVEL, t + 0.05);
  }

  function isMuted() {
    return muted;
  }

  // ------------------------------------------------------------------
  // Sound effects
  // ------------------------------------------------------------------

  function thud(intensity) {
    if (!ctx) return;
    const i = clamp(typeof intensity === 'number' && isFinite(intensity) ? intensity : 0.6, 0, 1);
    const t = now();
    // Body: pitch-dropping sine.
    tone('sine', 120 - 28 * i, t, 0.26 + 0.22 * i, 0.22 + 0.26 * i, sfxBus, {
      attack: 0.005,
      to: 50 - 12 * i,
      glide: 0.16 + 0.08 * i,
    });
    // Slap: short filtered noise.
    burst('lowpass', 900 - 250 * i, 0.7, t, 0.05 + 0.03 * i, 0.1 + 0.12 * i, sfxBus, { attack: 0.001 });
    // Hollow, slightly woody resonance (like knocking a big empty barrel).
    burst('bandpass', 215 - 40 * i, 14, t, 0.16 + 0.1 * i, 0.3 + 0.2 * i, sfxBus, { attack: 0.002 });
    burst('bandpass', 345 - 50 * i, 11, t, 0.1 + 0.05 * i, 0.16 + 0.12 * i, sfxBus, { attack: 0.002 });
    // Tiny comedic belly-jiggle after a big landing.
    if (i > 0.7) {
      tone('sine', 78, t + 0.13, 0.12, 0.1, sfxBus, { attack: 0.01, to: 55, glide: 0.1 });
    }
  }

  function mew(pitch) {
    if (!ctx) return;
    const p = (typeof pitch === 'number' && isFinite(pitch) && pitch > 0 ? pitch : 1) * rand(0.94, 1.07);
    const t = now();
    const dur = rand(0.22, 0.28);
    const stopAt = t + dur + 0.06;

    const osc = oscNode('sawtooth', 900 * p, t, stopAt);
    osc.frequency.linearRampToValueAtTime(1400 * p, t + dur * 0.38);
    osc.frequency.linearRampToValueAtTime(1000 * p, t + dur);

    const vibrato = oscNode('sine', rand(11, 15), t, stopAt);
    const vibratoDepth = gainNode(22 * p);
    wire(vibrato, vibratoDepth, osc.frequency);

    const formant = filterNode('bandpass', 1500 * p, 2.2);
    formant.frequency.setValueAtTime(1500 * p, t);
    formant.frequency.linearRampToValueAtTime(2700 * p, t + dur * 0.4);
    formant.frequency.linearRampToValueAtTime(1800 * p, t + dur);
    const soften = filterNode('lowpass', 5200, 0.5);
    const g = gainNode(0);
    hold(g.gain, t, 0.3, 0.035, dur * 0.35, dur * 0.6);
    wire(osc, formant, soften, g, sfxBus);

    // A pure, sweet fundamental underneath keeps it "tiny kitten".
    const pure = oscNode('sine', 900 * p, t, stopAt);
    pure.frequency.linearRampToValueAtTime(1400 * p, t + dur * 0.38);
    pure.frequency.linearRampToValueAtTime(1000 * p, t + dur);
    const pureGain = gainNode(0);
    hold(pureGain.gain, t, 0.1, 0.03, dur * 0.35, dur * 0.6);
    wire(pure, pureGain, sfxBus);
  }

  function meowLow() {
    if (!ctx) return;
    const t = now();
    const dur = 0.42;
    const stopAt = t + dur + 0.08;
    const p = rand(0.95, 1.05);

    const osc = oscNode('sawtooth', 205 * p, t, stopAt);
    osc.frequency.linearRampToValueAtTime(300 * p, t + 0.17);
    osc.frequency.linearRampToValueAtTime(165 * p, t + dur);

    // "mrr": a rolled flutter at the start that smooths out into the "ow".
    const roll = gainNode(0.7);
    const rollLfo = oscNode('sine', 27, t, stopAt);
    const rollDepth = gainNode(0);
    rollDepth.gain.setValueAtTime(0.3, t);
    rollDepth.gain.linearRampToValueAtTime(0.0, t + 0.16);
    wire(rollLfo, rollDepth, roll.gain);

    const formant = filterNode('bandpass', 650, 2.4);
    formant.frequency.setValueAtTime(650, t);
    formant.frequency.linearRampToValueAtTime(1150, t + 0.2);
    formant.frequency.linearRampToValueAtTime(560, t + dur);
    const soften = filterNode('lowpass', 2600, 0.5);
    const g = gainNode(0);
    hold(g.gain, t, 0.42, 0.05, 0.17, 0.2);
    wire(osc, roll, formant, soften, g, sfxBus);

    const chest = oscNode('sine', 205 * p, t, stopAt);
    chest.frequency.linearRampToValueAtTime(300 * p, t + 0.17);
    chest.frequency.linearRampToValueAtTime(165 * p, t + dur);
    const chestGain = gainNode(0);
    hold(chestGain.gain, t, 0.12, 0.05, 0.17, 0.2);
    wire(chest, chestGain, sfxBus);
  }

  function rewind() {
    if (!ctx) return;
    const t = now();

    // Private echo network for this one chime; torn down afterwards.
    const input = gainNode(1);
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.105;
    const feedback = gainNode(0.36);
    const wet = gainNode(0.38);
    input.connect(sfxBus);
    input.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(sfxBus);
    // Let the echo tail die before unhooking.
    feedback.gain.setValueAtTime(0.36, t + 0.95);
    feedback.gain.linearRampToValueAtTime(0, t + 1.5);
    setTimeout(() => disconnectAll([input, delay, feedback, wet]), 2200);

    // Time folding back: quick descending run...
    const down = [100, 96, 93, 91, 88, 84];
    down.forEach((m, k) => {
      bell(mtof(m), t + k * 0.042, 0.22, 0.2, input);
    });
    // ...a glassy backwards swoosh...
    burst('bandpass', 7000, 3, t, 0.3, 0.05, input, { attack: 0.05, to: 1400, glide: 0.3 });
    // ...then it sparkles back up.
    const up = [88, 93, 96, 100, 103, 108];
    let at = t + down.length * 0.042 + 0.04;
    up.forEach((m, k) => {
      bell(mtof(m + (Math.random() < 0.25 ? 12 : 0)), at, 0.3 + k * 0.03, 0.16, input);
      at += rand(0.045, 0.075);
    });
    tone('triangle', mtof(96), at, 0.35, 0.06, input, { attack: 0.01 });
  }

  function collect(kind) {
    if (!ctx) return;
    const t = now();
    if (kind === 'second') {
      // tick-tock...
      percTick(t, true, 0.2, sfxBus);
      percTick(t + 0.09, false, 0.2, sfxBus);
      // ...and a sparkle.
      const notes = [2093, 2637, 3136];
      notes.forEach((f, k) => bell(f * rand(0.995, 1.005), t + 0.17 + k * 0.05, 0.3, 0.16, sfxBus));
      return;
    }
    // 'sunbeam' (and anything unrecognised): warm rising two-note glow.
    const warm = (freq, at, peak) => {
      tone('sine', freq, at, 0.55, peak, sfxBus, { attack: 0.03 });
      tone('triangle', freq, at, 0.4, peak * 0.3, sfxBus, { attack: 0.04 });
      tone('sine', freq * 2, at, 0.3, peak * 0.18, sfxBus, { attack: 0.03 });
    };
    warm(523.25, t, 0.24);
    warm(783.99, t + 0.13, 0.26);
    tone('sine', 1567.98, t + 0.2, 0.5, 0.05, sfxBus, { attack: 0.08 });
  }

  function shatter() {
    if (!ctx) return;
    const t = now();
    // The crack.
    burst('bandpass', 850, 1.2, t, 0.04, 0.3, sfxBus, { attack: 0.001 });
    // Shards.
    burst('highpass', 2600, 0.7, t, 0.09, 0.3, sfxBus, { attack: 0.001 });
    burst('highpass', 3800, 0.7, t + 0.035, 0.16, 0.2, sfxBus, { attack: 0.001 });
    burst('highpass', 5000, 0.7, t + 0.09, 0.28, 0.12, sfxBus, { attack: 0.002 });
    // Ceramic pings skittering away.
    const count = 6 + Math.floor(Math.random() * 3);
    for (let k = 0; k < count; k++) {
      const at = t + 0.01 + Math.random() * 0.32;
      tone('sine', rand(2400, 7200), at, rand(0.05, 0.2), rand(0.04, 0.1), sfxBus, { attack: 0.001 });
    }
  }

  function boing() {
    if (!ctx) return;
    const t = now();
    // Woody thwack of the spoon.
    burst('bandpass', 520, 2.5, t, 0.05, 0.4, sfxBus, { attack: 0.001 });
    tone('triangle', 190, t, 0.07, 0.3, sfxBus, { attack: 0.002, to: 95, glide: 0.06 });
    burst('bandpass', 1300, 6, t, 0.03, 0.2, sfxBus, { attack: 0.001 });
    // Rising spring whistle with a wobble that settles.
    const dur = 0.5;
    const stopAt = t + dur + 0.08;
    const osc = oscNode('sine', 280, t + 0.02, stopAt);
    osc.frequency.setValueAtTime(280, t + 0.02);
    osc.frequency.exponentialRampToValueAtTime(1650, t + dur);
    const wobble = oscNode('sine', 31, t + 0.02, stopAt);
    const wobbleDepth = gainNode(0);
    wobbleDepth.gain.setValueAtTime(90, t + 0.02);
    wobbleDepth.gain.exponentialRampToValueAtTime(4, t + dur);
    wire(wobble, wobbleDepth, osc.frequency);
    const g = gainNode(0);
    perc(g.gain, t + 0.02, 0.2, 0.02, dur - 0.04);
    wire(osc, g, sfxBus);
    tone('triangle', 560, t + 0.02, dur * 0.7, 0.05, sfxBus, { attack: 0.02, to: 3300, glide: dur });
  }

  function lever() {
    if (!ctx) return;
    const t = now();
    // Clunk.
    tone('triangle', 150, t, 0.09, 0.34, sfxBus, { attack: 0.002, to: 78, glide: 0.07 });
    burst('bandpass', 420, 3, t, 0.05, 0.4, sfxBus, { attack: 0.001 });
    burst('bandpass', 950, 6, t, 0.03, 0.2, sfxBus, { attack: 0.001 });
    // Click as it seats.
    const c = t + 0.095;
    burst('highpass', 2200, 0.8, c, 0.015, 0.16, sfxBus, { attack: 0.001 });
    tone('square', 1250, c, 0.012, 0.05, sfxBus, { attack: 0.001 });
    tone('triangle', 310, c, 0.04, 0.14, sfxBus, { attack: 0.001, to: 220, glide: 0.03 });
  }

  function click() {
    if (!ctx) return;
    const t = now();
    tone('sine', 1150, t, 0.035, 0.14, sfxBus, { attack: 0.001, to: 720, glide: 0.03 });
    burst('highpass', 3000, 0.7, t, 0.01, 0.05, sfxBus, { attack: 0.001 });
  }

  function chime(n) {
    if (!ctx) return;
    const index = Math.max(0, Math.floor(typeof n === 'number' && isFinite(n) ? n : 0));
    const octave = Math.min(Math.floor(index / PENTATONIC_HZ.length), 2);
    const freq = PENTATONIC_HZ[index % PENTATONIC_HZ.length] * Math.pow(2, octave);
    const t = now();
    bell(freq, t, 1.1, 0.32, sfxBus, true);
    tone('sine', freq * 4.2, t, 0.12, 0.03, sfxBus, { attack: 0.001 });
  }

  function success() {
    if (!ctx) return;
    const t = now();
    const notes = [72, 76, 79, 84];
    notes.forEach((m, k) => {
      kalimba(m, t + k * 0.105, k === 3 ? 0.42 : 0.34, sfxBus, k === 3 ? 1.4 : 0.8);
    });
    kalimba(88, t + 3 * 0.105 + 0.02, 0.14, sfxBus, 1.2);
  }

  function splash() {
    if (!ctx) return;
    const t = now();
    // Plunge.
    tone('sine', 170, t, 0.12, 0.2, sfxBus, { attack: 0.004, to: 70, glide: 0.1 });
    // Body of water thrown up and falling back.
    burst('bandpass', 1500, 0.9, t, 0.42, 0.34, sfxBus, { attack: 0.012, to: 380, glide: 0.4 });
    // Spray.
    burst('highpass', 4200, 0.7, t + 0.02, 0.28, 0.1, sfxBus, { attack: 0.02 });
    // Droplets.
    const drops = 4 + Math.floor(Math.random() * 3);
    for (let k = 0; k < drops; k++) {
      const at = t + 0.12 + Math.random() * 0.4;
      const f = rand(420, 1100);
      tone('sine', f, at, 0.06, rand(0.04, 0.09), sfxBus, { attack: 0.003, to: f * 2.1, glide: 0.05 });
    }
  }

  function poof() {
    if (!ctx) return;
    const t = now();
    burst('lowpass', 1500, 0.6, t, 0.26, 0.26, sfxBus, { attack: 0.025, to: 260, glide: 0.26 });
    burst('bandpass', 2400, 1, t, 0.12, 0.06, sfxBus, { attack: 0.03 });
    tone('sine', 480, t, 0.2, 0.07, sfxBus, { attack: 0.02, to: 230, glide: 0.2 });
  }

  function swap(which) {
    if (!ctx) return;
    const t = now();
    if (which === 'jessie') {
      tone('sine', 880, t, 0.1, 0.2, sfxBus, { attack: 0.004, to: 1174.66, glide: 0.06 });
      tone('triangle', 1760, t + 0.05, 0.07, 0.05, sfxBus, { attack: 0.003 });
      return;
    }
    // 'barnaby' (default): low, round, friendly.
    tone('triangle', 196, t, 0.16, 0.26, sfxBus, { attack: 0.006, to: 261.63, glide: 0.09 });
    tone('sine', 98, t, 0.14, 0.16, sfxBus, { attack: 0.006, to: 130.81, glide: 0.09 });
  }

  function tick() {
    if (!ctx) return;
    percTick(now(), true, 0.13, sfxBus);
  }

  function gong() {
    if (!ctx) return;
    const t = now();
    const base = 98; // G2
    // [ratio, amplitude, decay seconds] — a hum, a strike tone and bell partials.
    const partials = [
      [0.5, 0.1, 3.2],
      [1, 0.17, 3.0],
      [1.19, 0.07, 2.4],
      [1.5, 0.05, 2.0],
      [2, 0.08, 1.8],
      [2.74, 0.04, 1.2],
      [3.0, 0.03, 1.0],
      [4.07, 0.025, 0.7],
      [5.43, 0.015, 0.45],
    ];
    for (const [ratio, amp, decay] of partials) {
      const osc = tone('sine', base * ratio, t, decay, amp, sfxBus, { attack: 0.006 });
      osc.detune.setValueAtTime(rand(-4, 4), t);
    }
    // Hammer strike.
    burst('lowpass', 700, 0.8, t, 0.06, 0.16, sfxBus, { attack: 0.001 });
    burst('bandpass', 1800, 3, t, 0.04, 0.06, sfxBus, { attack: 0.001 });
  }

  function victoryFanfare() {
    if (!ctx) return;
    const t = now();
    const out = sfxBus;
    // Rising pickup.
    [67, 72, 76, 79].forEach((m, k) => kalimba(m, t + k * 0.12, 0.34, out, 0.8));
    // First landing.
    const a = t + 0.5;
    [72, 76, 79, 84].forEach((m) => kalimba(m, a, 0.2, out, 1.3));
    marimba(48, a, 0.3, out, 1.3);
    // Skipping answer phrase.
    const run = [76, 79, 84, 81, 84, 88];
    run.forEach((m, k) => kalimba(m, t + 1.0 + k * 0.13, 0.3, out, 0.8));
    // F -> G lift.
    const b = t + 1.52;
    [65, 69, 72, 77].forEach((m) => kalimba(m, b + 0.28, 0.14, out, 1));
    marimba(53, b + 0.28, 0.24, out, 1);
    [67, 71, 74, 79].forEach((m) => kalimba(m, b + 0.52, 0.14, out, 1));
    marimba(55, b + 0.52, 0.24, out, 1);
    // Big final chord, rolled, with sparkles on top.
    const c = t + 2.3;
    [60, 67, 72, 76, 79, 84].forEach((m, k) => kalimba(m, c + k * 0.022, 0.17, out, 2));
    marimba(48, c, 0.34, out, 2);
    marimba(36, c, 0.2, out, 2);
    [96, 100, 103, 108].forEach((m, k) => bell(mtof(m), c + 0.12 + k * 0.07, 0.5, 0.07, out));
  }

  // ------------------------------------------------------------------
  // Music: lookahead-scheduled marimba / kalimba track
  // ------------------------------------------------------------------

  function currentScale() {
    return mood === 'room3' ? SCALE_MINORISH : SCALE_MAJOR;
  }

  // Scale index of a chord tone close to where the melody last was, gently
  // pulled back toward the middle of the range.
  function chordToneIndex(chord, scale) {
    const classes = chord.tones.map((m) => m % 12);
    const centre = (scale.length - 1) / 2;
    let best = -1;
    let bestCost = Infinity;
    for (let i = 0; i < scale.length; i++) {
      if (!classes.includes(scale[i] % 12)) continue;
      const cost = Math.abs(i - lastMelodyIndex) + 0.35 * Math.abs(i - centre) + Math.random() * 1.2;
      if (cost < bestCost) {
        bestCost = cost;
        best = i;
      }
    }
    return best >= 0 ? best : Math.round(centre);
  }

  function newMotif(barIndex) {
    let pool = RHYTHMS.normal;
    if (mood === 'title') pool = RHYTHMS.title;
    else if (mood === 'victory') pool = RHYTHMS.victory;
    if (barIndex === 7 && mood !== 'title' && Math.random() < 0.7) pool = RHYTHMS.ending;
    const rhythm = pick(pool);
    const stepPool = mood === 'victory' ? [1, 1, 2, -1, 1, -2, 0] : [-2, -1, -1, 1, 1, 2, 0];
    const deltas = [];
    for (let k = 1; k < rhythm.length; k++) deltas.push(pick(stepPool));
    return { rhythm, deltas };
  }

  function motifFor(barIndex) {
    const slot = barIndex % 4;
    const existing = motifs[slot];
    const refreshChance = barIndex < 4 ? 0.45 : 0.3;
    if (!existing || Math.random() < refreshChance) {
      motifs[slot] = newMotif(barIndex);
      return motifs[slot];
    }
    // Reuse, sometimes with one note nudged, so repeats feel played not looped.
    if (existing.deltas.length && Math.random() < 0.3) {
      const copy = { rhythm: existing.rhythm, deltas: existing.deltas.slice() };
      copy.deltas[Math.floor(Math.random() * copy.deltas.length)] = pick([-2, -1, 1, 2]);
      return copy;
    }
    return existing;
  }

  function makeBarPlan() {
    const progression = PROGRESSIONS[mood] || PROGRESSIONS.room1;
    const chord = CHORDS[progression[bar % progression.length]];
    const scale = currentScale();
    const bass = new Array(16).fill(null);
    const comp = new Array(16).fill(null);
    const melody = new Array(16).fill(null);
    const bubbles = new Array(16).fill(null);
    const fifth = chord.root + 7;

    // Bass marimba.
    if (mood === 'title') {
      bass[0] = chord.root;
    } else if (mood === 'victory') {
      bass[0] = chord.root;
      bass[4] = fifth;
      bass[8] = chord.root + 12;
      bass[12] = fifth;
      if (Math.random() < 0.5) bass[14] = chord.root;
    } else {
      bass[0] = chord.root;
      bass[8] = Math.random() < 0.3 ? fifth : chord.root;
      if (Math.random() < 0.5) bass[12] = fifth;
      if (Math.random() < 0.2) bass[14] = chord.root + 12;
    }

    // Kalimba accompaniment.
    const order = Math.random() < 0.5 ? [0, 1, 2, 1] : [0, 2, 1, 2];
    if (mood === 'title') {
      [0, 4, 8, 12].forEach((s, k) => {
        if (k === 0 || Math.random() < 0.8) comp[s] = chord.tones[order[k]] + 12;
      });
    } else {
      [2, 6, 10, 14].forEach((s, k) => {
        if (Math.random() < 0.9) comp[s] = chord.tones[order[k]] + (mood === 'victory' ? 12 : 0);
      });
    }

    // Melody.
    const motif = motifFor(bar);
    if (scale.length) {
      let idx = chordToneIndex(chord, scale);
      motif.rhythm.forEach((s, k) => {
        if (k > 0) {
          idx += motif.deltas[k - 1] || 0;
          if (idx < 0) idx = -idx;
          if (idx > scale.length - 1) idx = 2 * (scale.length - 1) - idx;
          idx = clamp(idx, 0, scale.length - 1);
        }
        melody[s] = scale[idx];
      });
      lastMelodyIndex = idx;
    }

    // Bubbly counter-melody (room2): a two-bar pattern over the chord tones.
    if (mood === 'room2') {
      if (!bubbleMotif || bar % 2 === 0) {
        const slots = [1, 3, 5, 7, 9, 10, 11, 13, 14, 15];
        const count = 3 + Math.floor(Math.random() * 3);
        bubbleMotif = [];
        for (let k = 0; k < count; k++) {
          bubbleMotif.push({ s: pick(slots), tone: Math.floor(Math.random() * 3), up: Math.random() < 0.4 });
        }
      }
      for (const b of bubbleMotif) bubbles[b.s] = chord.tones[b.tone] + (b.up ? 36 : 24);
    }

    plan = { bass, comp, melody, bubbles };
  }

  function scheduleStep(s, t) {
    if (!plan) return;
    const out = musicVoices;
    const human = () => 0.85 + Math.random() * 0.3;
    const jitter = () => Math.random() * 0.006;
    const isTitle = mood === 'title';
    const isVictory = mood === 'victory';

    const bassNote = plan.bass[s];
    if (bassNote !== null) marimba(bassNote, t, (isTitle ? 0.3 : 0.42) * human(), out, 1.4);

    const compNote = plan.comp[s];
    if (compNote !== null) kalimba(compNote, t + jitter(), (isTitle ? 0.22 : 0.17) * human(), out, isTitle ? 1.8 : 1);

    const melodyNote = plan.melody[s];
    if (melodyNote !== null) {
      const at = t + jitter();
      if (isTitle) {
        kalimba(melodyNote, at, 0.32 * human(), out, 2);
      } else if (isVictory) {
        marimba(melodyNote, at, 0.4 * human(), out, 1);
        kalimba(melodyNote + 12, at, 0.17 * human(), out, 0.9);
      } else {
        marimba(melodyNote, at, 0.42 * human(), out, 1);
      }
    }

    const bubbleNote = plan.bubbles[s];
    if (bubbleNote !== null) bubble(bubbleNote, t + jitter(), 0.15 * human(), out);

    // Clockwork tick-tock (room3).
    let ticked = false;
    if (mood === 'room3') {
      if (s % 8 === 0) {
        percTick(t, true, 0.2, out);
        ticked = true;
      } else if (s % 8 === 4) {
        percTick(t, false, 0.2, out);
        ticked = true;
      } else if (bar % 2 === 1 && (s === 13 || s === 15)) {
        percTick(t, true, 0.07, out); // little escapement flutter
      }
    }

    // Soft ticking layer once the clock is nearly at 6:00.
    if (urgency > 0.8 && !isTitle && !isVictory && s % 2 === 0 && !ticked) {
      const amount = clamp((urgency - 0.8) / 0.2, 0, 1);
      percTick(t, s % 4 === 0, 0.07 + 0.11 * amount, out);
    }
  }

  function applyMood(name) {
    mood = name;
    pendingMood = null;
    bar = 0;
    motifs = [];
    bubbleMotif = null;
  }

  function schedulerTick() {
    try {
      if (!ctx || !musicTimer) return;
      // Glide toward the requested urgency so tempo never jumps.
      urgency += (urgencyTarget - urgency) * 0.06;
      if (Math.abs(urgencyTarget - urgency) < 0.001) urgency = urgencyTarget;

      const t = ctx.currentTime;
      // If the tab was throttled, skip ahead rather than firing a burst of late notes.
      if (nextStepTime < t - 0.25) nextStepTime = t + 0.05;

      let guard = 0;
      while (nextStepTime < t + SCHEDULE_AHEAD && guard++ < 32) {
        if (step === 0) {
          if (pendingMood && pendingMood !== mood) applyMood(pendingMood);
          pendingMood = null;
          makeBarPlan();
        }
        const bpm = BPM_MIN + (BPM_MAX - BPM_MIN) * clamp(urgency, 0, 1);
        const sixteenth = 60 / bpm / 4;
        const swing = step % 2 === 1 ? sixteenth * SWING : 0;
        try {
          scheduleStep(step, Math.max(nextStepTime + swing, t + 0.001));
        } catch (e) {
          /* one bad step must not stop the band */
        }
        nextStepTime += sixteenth;
        step += 1;
        if (step >= 16) {
          step = 0;
          bar = (bar + 1) % 8;
        }
      }
    } catch (e) {
      /* never let the scheduler throw into the host page */
    }
  }

  function beginMusic() {
    if (!ctx || musicTimer) return;
    const t = ctx.currentTime;
    if (pendingMood) applyMood(pendingMood);
    step = 0;
    bar = 0;
    plan = null;
    nextStepTime = t + 0.08;
    musicVoices.gain.cancelScheduledValues(t);
    musicVoices.gain.setValueAtTime(Math.max(musicVoices.gain.value, SILENT), t);
    musicVoices.gain.linearRampToValueAtTime(1, t + 0.25);
    musicTimer = setInterval(schedulerTick, SCHEDULER_INTERVAL_MS);
  }

  function startMusic() {
    musicWanted = true;
    beginMusic();
  }

  function stopMusic() {
    musicWanted = false;
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
    if (!ctx) return;
    const t = ctx.currentTime;
    musicVoices.gain.cancelScheduledValues(t);
    musicVoices.gain.setValueAtTime(Math.max(musicVoices.gain.value, SILENT), t);
    musicVoices.gain.linearRampToValueAtTime(SILENT, t + 0.35);
  }

  function setUrgency(u) {
    if (typeof u !== 'number' || !isFinite(u)) return;
    urgencyTarget = clamp(u, 0, 1);
    if (!musicTimer) urgency = urgencyTarget; // nothing audible to smooth yet
  }

  function setMood(name) {
    if (!MOOD_NAMES.includes(name)) return;
    if (musicTimer) {
      pendingMood = name; // picked up at the next bar line
    } else {
      applyMood(name);
    }
  }

  // ------------------------------------------------------------------
  // Public API — every entry point is wrapped so it can never throw.
  // ------------------------------------------------------------------

  function safe(fn, fallback) {
    return (...args) => {
      try {
        return fn(...args);
      } catch (e) {
        return fallback;
      }
    };
  }

  return {
    init: safe(init, false),
    setMuted: safe(setMuted),
    isMuted: safe(isMuted, false),
    isMusicOn: safe(() => musicWanted, false),
    getMood: safe(() => pendingMood || mood, 'room1'),

    purrStart: safe(() => purrLayer.start()),
    purrStop: safe(() => purrLayer.stop()),
    thud: safe(thud),
    mew: safe(mew),
    meowLow: safe(meowLow),
    rewind: safe(rewind),
    collect: safe(collect),
    shatter: safe(shatter),
    boing: safe(boing),
    lever: safe(lever),
    click: safe(click),
    chime: safe(chime),
    success: safe(success),
    splash: safe(splash),
    poof: safe(poof),
    swap: safe(swap),
    tick: safe(tick),
    gong: safe(gong),
    liftStart: safe(() => liftLayer.start()),
    liftStop: safe(() => liftLayer.stop()),
    quakeRumble: safe((on) => (on ? rumbleLayer.start() : rumbleLayer.stop())),

    startMusic: safe(startMusic),
    stopMusic: safe(stopMusic),
    setUrgency: safe(setUrgency),
    setMood: safe(setMood),
    victoryFanfare: safe(victoryFanfare),
  };
}
