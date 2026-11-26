// Procedural audio: every sound is synthesised with the Web Audio API, no
// audio files. A turbine that follows the throttle, wind that follows the
// airspeed, an afterburner roar, a ring chime, a terrain warning and the
// thud of a landing or a crash. Created on the first user gesture.
export function createAudio() {
  let ctx = null;
  let master = null;
  let turbineOscA = null;
  let turbineOscB = null;
  let turbineFilter = null;
  let turbineGain = null;
  let windSource = null;
  let windFilter = null;
  let windGain = null;
  let boostSource = null;
  let boostGain = null;
  let noiseBuffer = null;
  let muted = false;
  let warnLast = 0;

  function makeNoiseBuffer() {
    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function loopNoise() {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    return source;
  }

  /** Create the graph; call from a user gesture (browsers block audio before one). */
  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    ctx = new AudioContext();
    noiseBuffer = makeNoiseBuffer();
    // Master gain into a compressor, so loud moments never clip.
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 12;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;
    compressor.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(compressor);

    turbineFilter = ctx.createBiquadFilter();
    turbineFilter.type = 'lowpass';
    turbineFilter.frequency.value = 420;
    turbineFilter.Q.value = 1.2;
    turbineGain = ctx.createGain();
    turbineGain.gain.value = 0;
    turbineFilter.connect(turbineGain);
    turbineGain.connect(master);
    turbineOscA = ctx.createOscillator();
    turbineOscA.type = 'sawtooth';
    turbineOscA.frequency.value = 62;
    turbineOscA.connect(turbineFilter);
    turbineOscA.start();
    turbineOscB = ctx.createOscillator();
    turbineOscB.type = 'sawtooth';
    turbineOscB.frequency.value = 93;
    turbineOscB.connect(turbineFilter);
    turbineOscB.start();

    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 620;
    windFilter.Q.value = 0.6;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    windFilter.connect(windGain);
    windGain.connect(master);
    windSource = loopNoise();
    windSource.connect(windFilter);
    windSource.start();

    const boostFilter = ctx.createBiquadFilter();
    boostFilter.type = 'lowpass';
    boostFilter.frequency.value = 240;
    boostGain = ctx.createGain();
    boostGain.gain.value = 0;
    boostFilter.connect(boostGain);
    boostGain.connect(master);
    boostSource = loopNoise();
    boostSource.connect(boostFilter);
    boostSource.start();
  }

  function tone(freq, dur, type, vol, when = 0, slideTo = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo > 0) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  function noiseBurst(dur, vol, filterFreq) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(t);
    source.stop(t + dur + 0.05);
  }

  return {
    ensure,
    get muted() { return muted; },
    setMuted(value) {
      muted = value;
      if (master) master.gain.value = muted ? 0 : 0.5;
    },
    /** Follow the flight state: turbine by throttle, wind by airspeed. */
    update(state) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const running = state.throttle > 0.02 && !state.crashed;
      const target = running ? 0.05 + state.throttle * 0.16 : 0;
      turbineGain.gain.setTargetAtTime(target, t, 0.12);
      turbineOscA.frequency.setTargetAtTime(52 + state.throttle * 68, t, 0.1);
      turbineOscB.frequency.setTargetAtTime(78 + state.throttle * 102, t, 0.1);
      turbineFilter.frequency.setTargetAtTime(320 + state.throttle * 900, t, 0.1);
      const windTarget = state.landed ? 0 : Math.min(0.22, state.speed * 0.0011);
      windGain.gain.setTargetAtTime(windTarget, t, 0.15);
      windFilter.frequency.setTargetAtTime(420 + state.speed * 2.4, t, 0.15);
      boostGain.gain.setTargetAtTime(state.afterburner && !state.crashed ? 0.3 : 0, t, 0.08);
    },
    /** Two-note capture chime, higher as the combo grows. */
    ring(combo) {
      const lift = Math.min(combo, 8) * 24;
      tone(660 + lift, 0.16, 'sine', 0.32);
      tone(990 + lift, 0.28, 'sine', 0.3, 0.09);
      tone(1320 + lift, 0.2, 'sine', 0.14, 0.09);
    },
    /** Short terrain warning beep; the caller spaces repeats. */
    warn() {
      const now = performance.now();
      if (now - warnLast < 620) return;
      warnLast = now;
      tone(880, 0.14, 'square', 0.16);
      tone(880, 0.14, 'square', 0.16, 0.18);
    },
    /** Stall warning: a falling two-tone warble. */
    stall() {
      const now = performance.now();
      if (now - warnLast < 700) return;
      warnLast = now;
      tone(620, 0.18, 'sawtooth', 0.14, 0, 420);
      tone(520, 0.18, 'sawtooth', 0.14, 0.2, 340);
    },
    /** Gear / flap clunk: a low thud and a click. */
    clunk() {
      noiseBurst(0.09, 0.5, 240);
      tone(95, 0.12, 'sine', 0.4, 0, 55);
      tone(1500, 0.04, 'square', 0.08, 0.05);
    },
    /** Touchdown thud. */
    landed() {
      noiseBurst(0.22, 0.5, 320);
      tone(120, 0.3, 'sine', 0.4, 0, 55);
    },
    /** Crash: noise burst and a falling tone. */
    crashed() {
      noiseBurst(0.7, 0.7, 900);
      tone(220, 0.8, 'sawtooth', 0.3, 0, 38);
      tone(90, 0.9, 'sine', 0.45, 0.05, 30);
    },
    /** UI click. */
    click() {
      tone(1200, 0.06, 'sine', 0.18);
    },
  };
}
