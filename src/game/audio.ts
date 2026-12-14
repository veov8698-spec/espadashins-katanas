/**
 * Cinematic Spatial & Slow-Motion Samurai Audio Engine:
 * - Real 12-asset audio suite (Katana slashes/flurry/heavy/draw, Parry & Block steel clashes,
 *   wet flesh blood hits & brutal Gore chops, Forest ambience, Bamboo Samurai soundtrack playlist)
 * - Procedural Stereo Forest Convolver Reverb (tree-trunk early reflections + damp canopy tail!)
 * - 3D Stereo Panning + Distance Attenuation & Air Absorption for true environmental immersion
 * - Dynamic Cutscene Slow-Motion Muffle Bus: sweeps forest/rain/BGM into a deep muffled cinema haze
 *   (340 Hz low-pass) while playing stretched, warm-muffled slow-mo Gore & arterial splashes!
 */
const SFX_FILES = {
  slashFast:   './audio/slash_fast.mp3',
  slash4:      './audio/slash_4.mp3',
  slashFlurry: './audio/slash_flurry.mp3',
  slashHeavy:  './audio/slash_heavy.mp3',
  drawScrape:  './audio/draw_scrape.mp3',
  parryClash:  './audio/parry_clash.mp3',
  blockClash:  './audio/block_clash.mp3',
  goreChop:    './audio/gore_chop.mp3',
  hitBlood:    './audio/hit_blood.mp3',
} as const;

type SfxKey = keyof typeof SFX_FILES;

export interface SpatialHint {
  pan?: number;  // -1 (left) .. +1 (right)
  dist?: number; // meters from camera
}

const BGM_TRACKS = ['./audio/bgm_bamboo.mp3', './audio/bgm_path.mp3'];
const FOREST_URL = './audio/forest_amb.mp3';

export class SoundFX {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private sfxBufs: Partial<Record<SfxKey, AudioBuffer>> = {};

  // Master & Spatial Forest Acoustic Buses
  private masterGain: GainNode | null = null;
  private sfxDryBus: GainNode | null = null;
  private sfxWetBus: GainNode | null = null;
  private sfxMuffle: BiquadFilterNode | null = null;
  private reverbWetGain: GainNode | null = null;

  // Ambient + BGM Muffle Bus (sweeps smoothly into muffled background during cutscenes!)
  private ambMuffle: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private forestGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private subDroneGain: GainNode | null = null;

  private forestEl: HTMLAudioElement | null = null;
  private bgmEl: HTMLAudioElement | null = null;
  private bgmIdx = 0;
  private started = false;
  private slowMoAmt = 0;   // 0 = real-time, 1 = deep slow-mo cutscene
  private inCutscene = false;
  private duckUntil = 0;
  private lastPlayAt: Partial<Record<SfxKey, number>> = {};
  private activeSfx: AudioBufferSourceNode[] = [];
  muted = false;

  unlock() {
    if (this.started) {
      if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
      this.ensureStreamingPlaying();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.started = true;

    // 1. Theatrical Master Dynamics Compressor -> Master Gain -> Speakers (punchy & clip-free!)
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 14;
    comp.ratio.value = 4.2;
    comp.attack.value = 0.004;
    comp.release.value = 0.16;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.96;
    comp.connect(master).connect(ctx.destination);
    this.masterGain = master;

    // 2. Procedural Stereo Forest Impulse Response (tree trunk early echoes + damp mossy canopy decay!)
    const sr = ctx.sampleRate;
    const irLen = Math.floor(sr * 1.65);
    const irBuf = ctx.createBuffer(2, irLen, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = irBuf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < irLen; i++) {
        const t = i / sr;
        // Soft natural forest decay + subtle mossy high-frequency absorption
        const env = Math.pow(Math.max(0, 1 - t / 1.65), 2.55) * (t < 0.014 ? t / 0.014 : 1.0);
        const raw = (Math.random() * 2 - 1) * env;
        lp = lp * 0.74 + raw * 0.26;
        d[i] = lp * 0.52;
      }
      // Distinct early reflections bouncing off surrounding cedar/bamboo trunks (18ms..95ms)
      const taps = ch === 0 ? [0.019, 0.037, 0.061, 0.089, 0.128] : [0.023, 0.044, 0.068, 0.097, 0.141];
      taps.forEach((sec, idx) => {
        const pos = Math.floor(sec * sr);
        if (pos < irLen - 4) {
          const amp = 0.36 * Math.pow(0.72, idx);
          d[pos] += amp;
          d[pos + 1] += amp * 0.55;
        }
      });
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = irBuf;

    // 3. SFX Bus: Dry + Forest Reverb Wet -> Cutscene Muffle Filter -> Compressor
    const sfxMuffle = ctx.createBiquadFilter();
    sfxMuffle.type = 'lowpass';
    sfxMuffle.frequency.value = 20000;
    sfxMuffle.Q.value = 0.65;
    sfxMuffle.connect(comp);
    this.sfxMuffle = sfxMuffle;

    const dryBus = ctx.createGain();
    dryBus.gain.value = 1.0;
    dryBus.connect(sfxMuffle);
    this.sfxDryBus = dryBus;

    const wetBus = ctx.createGain();
    wetBus.gain.value = 1.0;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.28; // natural outdoor forest reflections
    wetBus.connect(convolver).connect(wetGain).connect(sfxMuffle);
    this.sfxWetBus = wetBus;
    this.reverbWetGain = wetGain;

    // 4. Ambient & Soundtrack Muffle Bus (drops to warm 340Hz haze during slow-mo cutscenes!)
    const ambMuffle = ctx.createBiquadFilter();
    ambMuffle.type = 'lowpass';
    ambMuffle.frequency.value = 18000;
    ambMuffle.Q.value = 0.7;
    ambMuffle.connect(comp);
    this.ambMuffle = ambMuffle;

    // 5. Subtle 48Hz Cinema Tension Sub-Drone (breathes softly ONLY during slow-mo cutscenes!)
    const droneOsc = ctx.createOscillator();
    droneOsc.type = 'sine';
    droneOsc.frequency.value = 46;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.0001;
    droneOsc.connect(droneGain).connect(comp);
    droneOsc.start();
    this.subDroneGain = droneGain;

    // 6. 2s white noise buffer for rain whisper, mud squelch & slow-mo arterial mist
    const buf = ctx.createBuffer(2, sr * 2, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    this.noiseBuf = buf;

    this.startRain();
    this.startAmbienceAndMusic();
    this.preloadSfx();
  }

  private preloadSfx() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    (Object.keys(SFX_FILES) as SfxKey[]).forEach((key) => {
      fetch(SFX_FILES[key])
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((ab) => (ab ? ctx.decodeAudioData(ab) : null))
        .then((decoded) => { if (decoded) this.sfxBufs[key] = decoded; })
        .catch(() => {});
    });
  }

  private startAmbienceAndMusic() {
    if (!this.ctx || !this.ambMuffle) return;
    const ctx = this.ctx;

    // Forest Ambience routed through ambMuffle so cutscenes muffle the entire environment seamlessly!
    const amb = new Audio(FOREST_URL);
    amb.crossOrigin = 'anonymous';
    amb.loop = true;
    amb.volume = 1.0;
    const ambGain = ctx.createGain();
    ambGain.gain.value = 0.34;
    try {
      ctx.createMediaElementSource(amb).connect(ambGain).connect(this.ambMuffle);
      this.forestGain = ambGain;
    } catch {
      amb.volume = 0.34;
    }
    amb.play().catch(() => {});
    this.forestEl = amb;

    // Bamboo Samurai Soundtrack Playlist routed through ambMuffle
    const bgm = new Audio(BGM_TRACKS[this.bgmIdx]);
    bgm.crossOrigin = 'anonymous';
    bgm.loop = false;
    bgm.volume = 1.0;
    const bgmGain = ctx.createGain();
    bgmGain.gain.value = 0.25;
    try {
      ctx.createMediaElementSource(bgm).connect(bgmGain).connect(this.ambMuffle);
      this.bgmGain = bgmGain;
    } catch {
      bgm.volume = 0.25;
    }
    bgm.addEventListener('ended', () => {
      this.bgmIdx = (this.bgmIdx + 1) % BGM_TRACKS.length;
      bgm.src = BGM_TRACKS[this.bgmIdx];
      bgm.play().catch(() => {});
    });
    bgm.play().catch(() => {});
    this.bgmEl = bgm;
  }

  private ensureStreamingPlaying() {
    if (this.muted) return;
    if (this.forestEl && this.forestEl.paused) this.forestEl.play().catch(() => {});
    if (this.bgmEl && this.bgmEl.paused) this.bgmEl.play().catch(() => {});
  }

  private startRain() {
    if (!this.ctx || !this.noiseBuf || !this.ambMuffle) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass'; hp.frequency.value = 1650; hp.Q.value = 0.55;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 4200;
    const g = this.ctx.createGain();
    g.gain.value = 0.045;
    src.connect(hp).connect(lp).connect(g).connect(this.ambMuffle);
    src.start();
    this.rainGain = g;
  }

  /** Route any node through 3D stereo panning, distance air-absorption lowpass & Forest Reverb! */
  private routeSpatial(
    node: AudioNode, volume: number, spatial?: SpatialHint, reverbSend = 0.38, extraLowpassHz = 20000
  ) {
    if (!this.ctx || !this.sfxDryBus || !this.sfxWetBus) return;
    const ctx = this.ctx;
    const dist = Math.max(0, spatial?.dist ?? 2.5);
    const atten = 1 / (1 + Math.max(0, dist - 2.2) * 0.15);
    const g = ctx.createGain();
    g.gain.value = volume * atten;

    // Distance air absorption + optional muffled cutscene timbre
    const airHz = Math.min(extraLowpassHz, Math.max(1400, 20000 - Math.max(0, dist - 3.0) * 1450));
    let tail: AudioNode = node;
    if (airHz < 18500) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = airHz;
      tail.connect(lp);
      tail = lp;
    }

    tail.connect(g);
    let panned: AudioNode = g;
    if (typeof ctx.createStereoPanner === 'function' && spatial?.pan !== undefined) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, spatial.pan));
      g.connect(panner);
      panned = panner;
    }

    panned.connect(this.sfxDryBus);
    if (reverbSend > 0.01) {
      const send = ctx.createGain();
      // Farther sounds carry proportionally more lush forest echo!
      send.gain.value = Math.min(1.15, reverbSend * (0.85 + Math.min(0.85, dist * 0.08)));
      panned.connect(send).connect(this.sfxWetBus);
    }
  }

  private playSample(
    key: SfxKey, volume = 0.75, rate = 1.0, rateJitter = 0.07, delay = 0,
    spatial?: SpatialHint, reverbSend = 0.36, lowpassHz = 20000
  ): boolean {
    if (this.muted || !this.ctx) return false;
    const buf = this.sfxBufs[key];
    if (!buf) return false;
    const nowMs = performance.now();
    // Anti-spam gate so multi-window combos or rapid parry collisions NEVER stack repeating sounds
    if (nowMs - (this.lastPlayAt[key] ?? 0) < 75) return true;
    this.lastPlayAt[key] = nowMs;

    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const slowPitch = 1.0 - this.slowMoAmt * 0.40;
    const finalRate = Math.max(0.38, rate * slowPitch * (1 + (Math.random() - 0.5) * 2 * rateJitter));
    src.playbackRate.value = finalRate;
    this.routeSpatial(src, volume, spatial, reverbSend + this.slowMoAmt * 0.32, lowpassHz);

    // Cap active overlapping SFX voices (max 8) & force crisp stop at buffer end so NOTHING lingers after stopping!
    if (this.activeSfx.length >= 8) {
      const oldest = this.activeSfx.shift();
      try { oldest?.stop(); } catch { /* ignore */ }
    }
    this.activeSfx.push(src);
    src.onended = () => {
      const idx = this.activeSfx.indexOf(src);
      if (idx >= 0) this.activeSfx.splice(idx, 1);
    };
    const playDur = Math.min(0.85, buf.duration / finalRate + 0.02);
    src.start(t);
    src.stop(t + playDur);
    return true;
  }

  private duckBgm(sec = 0.7) {
    this.duckUntil = Math.max(this.duckUntil, performance.now() + sec * 1000);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.96, this.ctx.currentTime, 0.04);
    }
    if (!this.forestGain && this.forestEl) this.forestEl.volume = this.muted ? 0 : 0.34;
    if (!this.bgmGain && this.bgmEl) this.bgmEl.volume = this.muted ? 0 : 0.25;
    if (!this.muted) this.ensureStreamingPlaying();
    return this.muted;
  }

  /**
   * Dynamic Cinema Environment & Slow-Mo Cutscene Mix (called every frame!):
   * - Sweeps forest ambience, rain & soundtrack into a deep muffled background (340 Hz) during cutscenes!
   * - Expands lush forest reverb & gentle 46Hz tension sub-drone in slow-motion!
   */
  setCinematicMix(simScale: number, inCutscene: boolean, rainIntensity: number) {
    this.inCutscene = inCutscene;
    const targetSlow = inCutscene
      ? Math.max(0.55, Math.min(1.0, (1.0 - simScale) * 1.25))
      : Math.max(0.0, Math.min(1.0, (1.0 - simScale) * 1.15));
    this.slowMoAmt += (targetSlow - this.slowMoAmt) * 0.16;

    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.slowMoAmt;

    // 1. Background Ambience + BGM Muffle Sweep: crisp 18 kHz -> submerged 340 Hz during cutscenes!
    if (this.ambMuffle) {
      const targetAmbHz = 18000 * Math.pow(340 / 18000, s);
      this.ambMuffle.frequency.setTargetAtTime(targetAmbHz, t, 0.08);
    }
    // 2. SFX Bus: crisp 20 kHz in combat -> warm muffled 1650 Hz in slow-mo cutscenes + deepened forest echo!
    if (this.sfxMuffle) {
      const targetSfxHz = 20000 * Math.pow(1550 / 20000, s);
      this.sfxMuffle.frequency.setTargetAtTime(targetSfxHz, t, 0.07);
    }
    if (this.reverbWetGain) {
      this.reverbWetGain.gain.setTargetAtTime(0.28 + s * 0.34, t, 0.10);
    }
    // 3. Subtle visceral 46Hz low tension hum ONLY during slow-mo cutscenes
    if (this.subDroneGain) {
      this.subDroneGain.gain.setTargetAtTime(this.muted ? 0.0001 : (0.0001 + s * 0.14), t, 0.12);
    }

    // 4. Weather + Cutscene Ducking Balance for Rain, Forest Ambience & Soundtrack
    const cutBgScale = 1.0 - s * 0.42;
    if (this.rainGain) {
      const targetRain = this.muted ? 0 : Math.max(0, rainIntensity * 0.068 * cutBgScale);
      this.rainGain.gain.setTargetAtTime(targetRain, t, 0.18);
    }
    const targetAmb = this.muted ? 0 : (0.24 + (1.0 - Math.min(1, rainIntensity)) * 0.18) * cutBgScale;
    if (this.forestGain) {
      this.forestGain.gain.setTargetAtTime(targetAmb, t, 0.18);
    } else if (this.forestEl) {
      this.forestEl.volume = this.forestEl.volume * 0.92 + targetAmb * 0.08;
    }

    const ducked = performance.now() < this.duckUntil || inCutscene;
    const targetBgm = this.muted ? 0 : (ducked ? 0.13 : 0.25);
    if (this.bgmGain) {
      this.bgmGain.gain.setTargetAtTime(targetBgm, t, 0.18);
    } else if (this.bgmEl) {
      this.bgmEl.volume = this.bgmEl.volume * 0.90 + targetBgm * 0.10;
    }
  }

  setRainIntensity(v: number) {
    this.setCinematicMix(1.0, this.inCutscene, v);
  }

  /** Weapon draw / unsheathe metallic scabbard scrape */
  draw(spatial?: SpatialHint) {
    if (this.muted || !this.ctx) return;
    this.playSample('drawScrape', 0.65, 1.0, 0.05, 0, spatial, 0.44);
  }

  /** Katana / Spear swing audio matched cleanly to light, rapid flurry, or heavy brutal strike! */
  slash(heavy = false, spear = false, flurry = false, spatial?: SpatialHint) {
    if (this.muted || !this.ctx) return;
    const muffleHz = this.inCutscene ? 1600 : 20000;
    if (heavy) {
      if (this.playSample('slashHeavy', 0.80, spear ? 0.90 : 1.0, 0.06, 0, spatial, 0.48, muffleHz)) return;
    } else if (flurry) {
      if (this.playSample('slashFlurry', 0.70, spear ? 0.92 : 1.04, 0.05, 0, spatial, 0.40, muffleHz)) return;
    } else {
      const k: SfxKey = Math.random() < 0.55 ? 'slashFast' : 'slash4';
      if (this.playSample(k, 0.66, spear ? 0.88 : 1.02, 0.09, 0, spatial, 0.36, muffleHz)) return;
    }
    if (!this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = spear ? 2.4 : 1.8;
    const f0 = heavy ? 520 : (spear ? 880 : 1200);
    f.frequency.setValueAtTime(f0 * 2.1, t);
    f.frequency.exponentialRampToValueAtTime(f0 * 0.32, t + (heavy ? 0.28 : 0.16));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(heavy ? 0.34 : 0.22, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.30 : 0.18));
    src.connect(f).connect(g);
    this.routeSpatial(g, 1.0, spatial, 0.42);
    src.start(t); src.stop(t + 0.32);
  }

  /** Visceral wet flesh cut + muffled slow-mo Gore layers during cutscenes & dismemberments! */
  fleshCut(brutal = false, spatial?: SpatialHint, slowCutscene = false) {
    if (this.muted || !this.ctx) return;
    const isSlow = slowCutscene || this.inCutscene || this.slowMoAmt > 0.25;
    if (brutal || isSlow) {
      this.duckBgm(1.5);
      // Slow-mo muffled gore: deep stretched flesh/bone chop + wet arterial spray echoing in the muffled forest!
      const rate1 = isSlow ? 0.62 : 0.96;
      const rate2 = isSlow ? 0.52 : 0.90;
      const lpHz  = isSlow ? 1050 : 20000;
      const ok1 = this.playSample('goreChop', isSlow ? 0.98 : 0.92, rate1, 0.05, 0, spatial, isSlow ? 0.72 : 0.45, lpHz);
      const ok2 = this.playSample('hitBlood', isSlow ? 0.85 : 0.72, rate2, 0.06, isSlow ? 0.06 : 0.02, spatial, isSlow ? 0.68 : 0.38, isSlow ? 880 : 20000);
      if (isSlow) this.spawnSlowMoBloodSprayTail(spatial);
      if (ok1 || ok2) return;
    } else {
      if (this.playSample('hitBlood', 0.78, 1.02, 0.09, 0, spatial, 0.38)) return;
    }
    if (!this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.6;
    f.frequency.setValueAtTime(brutal ? 1900 : 1400, t);
    f.frequency.exponentialRampToValueAtTime(220, t + (brutal ? 0.32 : 0.18));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(brutal ? 0.45 : 0.28, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + (brutal ? 0.36 : 0.20));
    src.connect(f).connect(g);
    this.routeSpatial(g, 1.0, spatial, 0.45);
    src.start(t); src.stop(t + 0.38);
  }

  /** Deep muffled slow-motion wet arterial spray & visceral echo tail during cutscenes! */
  private spawnSlowMoBloodSprayTail(spatial?: SpatialHint) {
    if (!this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(640, t);
    bp.frequency.exponentialRampToValueAtTime(175, t + 0.95);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.05);
    src.connect(bp).connect(g);
    this.routeSpatial(g, 1.0, spatial, 0.78, 820);
    src.start(t);
    src.stop(t + 1.1);
  }

  /** Brutal X-Ray / Dismemberment slow-mo muffled bone crunch + cinematic sub-bass impact drop! */
  boneCrack(spatial?: SpatialHint, fullBody = false) {
    if (this.muted || !this.ctx) return;
    this.duckBgm(2.0);
    // Layered slow-motion muffled bone & flesh cleavage!
    this.playSample('goreChop', 0.96, 0.56, 0.05, 0, spatial, 0.78, 980);
    this.playSample('hitBlood', 0.80, 0.48, 0.05, 0.14, spatial, 0.72, 760);
    if (fullBody) {
      // Staggered muffled multi-limb sever echoes for Total Full-Body Dismemberment!
      this.playSample('goreChop', 0.82, 0.46, 0.06, 0.24, spatial, 0.85, 820);
    }
    this.spawnSlowMoBloodSprayTail(spatial);
    const t = this.ctx.currentTime;
    // Deep theatrical sub-bass shock drop (felt in chest during slow-mo!)
    const sub = this.ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(fullBody ? 105 : 90, t);
    sub.frequency.exponentialRampToValueAtTime(22, t + (fullBody ? 0.85 : 0.58));
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(fullBody ? 0.68 : 0.54, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + (fullBody ? 0.92 : 0.64));
    sub.connect(sg);
    if (this.sfxDryBus) sg.connect(this.sfxDryBus);
    sub.start(t); sub.stop(t + 0.95);
  }

  /** Authentic steel Parry clang (echoing richly through the forest!) vs Block clash! */
  metalClash(parry = false, spatial?: SpatialHint) {
    if (this.muted || !this.ctx) return;
    if (parry) {
      this.duckBgm(1.1);
      const ok = this.playSample('parryClash', 0.98, 1.0, 0.05, 0, spatial, 0.74);
      // Resonant metallic ringing harmonic carried through the trees!
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(2880 * (0.98 + Math.random() * 0.04), t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0006, t + 0.65);
      osc.connect(g);
      this.routeSpatial(g, 1.0, spatial, 0.85);
      osc.start(t); osc.stop(t + 0.68);
      if (ok) return;
    } else {
      if (this.playSample('blockClash', 0.72, 1.0, 0.08, 0, spatial, 0.46)) return;
    }
    const t = this.ctx.currentTime;
    const freqs = parry ? [1840, 2760, 4120] : [920, 1480, 2340];
    for (const fr of freqs) {
      const osc = this.ctx.createOscillator(); osc.type = parry ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(fr * (0.97 + Math.random() * 0.06), t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(parry ? 0.14 : 0.09, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + (parry ? 0.55 : 0.22));
      osc.connect(g);
      this.routeSpatial(g, 1.0, spatial, 0.55);
      osc.start(t); osc.stop(t + (parry ? 0.58 : 0.24));
    }
  }

  dash(spatial?: SpatialHint) {
    if (this.muted || !this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(240, t);
    f.frequency.exponentialRampToValueAtTime(1600, t + 0.08);
    f.frequency.exponentialRampToValueAtTime(180, t + 0.26);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    src.connect(f).connect(g);
    this.routeSpatial(g, 1.0, spatial, 0.35);
    src.start(t); src.stop(t + 0.30);
  }

  /** Soft, organic wet-mud footstep (gentle damp boot thud + viscous mud squelch inside forest reverb!) */
  mudStep(run = false, spatial?: SpatialHint) {
    if (this.muted || !this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const pitchJ = 0.88 + Math.random() * 0.24;

    // 1. Soft damp boot thud sinking into wet earth
    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime((run ? 112 : 88) * pitchJ, t);
    thud.frequency.exponentialRampToValueAtTime(38, t + (run ? 0.085 : 0.075));
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.001, t);
    tg.gain.linearRampToValueAtTime(run ? 0.11 : 0.052, t + 0.012);
    tg.gain.exponentialRampToValueAtTime(0.001, t + (run ? 0.095 : 0.085));
    thud.connect(tg);
    this.routeSpatial(tg, 1.0, spatial, 0.22, 950);
    thud.start(t); thud.stop(t + 0.105);

    // 2. Soft viscous wet-mud squelch & suction release (very subtle & pleasant!)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.8;
    bp.frequency.setValueAtTime((run ? 420 : 320) * pitchJ, t);
    bp.frequency.exponentialRampToValueAtTime((run ? 690 : 520) * pitchJ, t + 0.032);
    bp.frequency.exponentialRampToValueAtTime(185, t + (run ? 0.115 : 0.095));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(run ? 0.095 : 0.044, t + 0.022);
    g.gain.exponentialRampToValueAtTime(0.001, t + (run ? 0.125 : 0.105));
    src.connect(bp).connect(g);
    this.routeSpatial(g, 1.0, spatial, 0.26, 2400);
    src.start(t); src.stop(t + 0.135);
  }

  heartbeat() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [dt, amp, fr] of [[0, 0.35, 62], [0.18, 0.22, 54]] as const) {
      const osc = this.ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(fr, t + dt);
      osc.frequency.exponentialRampToValueAtTime(28, t + dt + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t + dt);
      g.gain.linearRampToValueAtTime(amp, t + dt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.16);
      osc.connect(g);
      if (this.sfxDryBus) g.connect(this.sfxDryBus);
      osc.start(t + dt); osc.stop(t + dt + 0.18);
    }
  }
}
