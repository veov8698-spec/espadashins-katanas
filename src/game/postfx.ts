import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uTime: { value: 0 },
    uImpact: { value: 0 },        // Brutal sumi-e black-ink & crimson impact frame (0..1)
    uImpactInvert: { value: 0 },  // Flash invert phase
    uParryImpact: { value: 0 },   // Blazing gold-white-ink anime steel-clash Parry Impact Frame (0..1)
    uGoreVortex: { value: 0 },    // Swirling black-edged crimson slash arcs framing screen edges (0..1)
    uBlood: { value: 0 },         // Hemorrhage red vignette + pulse (0..1)
    uLensBlood: { value: 0 },     // Viscous blood splatters staining camera edges! (0..1)
    uLensSeed: { value: 1.0 },
    uPulse: { value: 0 },         // Heartbeat pulse
    uMotionVec: { value: new THREE.Vector2(0, 0) }, // Directional + radial motion blur
    uRadialBlur: { value: 0 },    // Zoom / dash radial motion blur
    uDashDistort: { value: 0 },   // Air distortion shockwave on dodge/dash
    uSprintWarp: { value: 0 },    // High-speed sprint camera velocity lens warp & speedlines (0..1)
    uXray: { value: 0 },          // X-ray dark dramatic grade
    uSunPos: { value: new THREE.Vector2(0.5, 0.72) }, // Screen UV of sun
    uSunVis: { value: 0 },        // How directly camera looks toward sun (0..1)
    uSunFactor: { value: 0 },     // Dynamic sunny weather factor (0=rain .. 1=sun)
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uImpact;
    uniform float uImpactInvert;
    uniform float uParryImpact;
    uniform float uGoreVortex;
    uniform float uBlood;
    uniform float uLensBlood;
    uniform float uLensSeed;
    uniform float uPulse;
    uniform vec2 uMotionVec;
    uniform float uRadialBlur;
    uniform float uDashDistort;
    uniform float uSprintWarp;
    uniform float uXray;
    uniform vec2 uSunPos;
    uniform float uSunVis;
    uniform float uSunFactor;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
    float vnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }

    vec3 acesFilm(vec3 x) {
      float a = 2.51; float b = 0.03; float c = 2.43; float d = 0.59; float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 safeTex(vec2 p) {
      vec3 s = texture2D(tDiffuse, clamp(p, 0.001, 0.999)).rgb;
      return clamp(s, 0.0, 16.0);
    }

    void main() {
      vec2 uv = vUv;
      vec2 centered = uv - 0.5;
      float dist = length(centered);
      vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);

      // 1. Dash Air Distortion + High-Speed Sprint Camera Velocity Lens Warp!
      if (uDashDistort > 0.005) {
        float wave = sin(dist * 34.0 - uTime * 28.0) * exp(-abs(dist - (0.18 + (1.0 - uDashDistort) * 0.42)) * 10.0);
        uv += dir * wave * 0.024 * uDashDistort;
        uv += vec2(-dir.y, dir.x) * sin(dist * 18.0 - uTime * 22.0) * 0.009 * uDashDistort * dist;
      }
      if (uSprintWarp > 0.01) {
        // Dynamic anamorphic edge-pulling velocity lens warp + wind turbulence ripples at outer periphery!
        float edgePow = pow(clamp(dist * 1.45, 0.0, 1.0), 2.1);
        float windRip = sin(atan(centered.y, centered.x) * 14.0 + uTime * 24.0) * 0.0032 * edgePow;
        uv -= dir * (edgePow * 0.042 + windRip) * uSprintWarp;
      }

      // 2. Directional + Radial Motion Blur (amplified smoothly along periphery when Sprinting!)
      float sprintRad = uSprintWarp * smoothstep(0.16, 0.72, dist) * 0.044;
      vec2 blurStep = uMotionVec * 0.016 + centered * (uRadialBlur * 0.044 + sprintRad);
      float blurLen = length(blurStep);
      vec3 col = vec3(0.0);
      if (blurLen > 0.0006) {
        for (int i = 0; i < 7; i++) {
          float t = (float(i) / 6.0 - 0.5);
          col += safeTex(uv + blurStep * t);
        }
        col /= 7.0;
      } else {
        col = safeTex(uv);
      }

      // 3. Soft single-pass highlight bloom (only true bright highlights > 0.88 so torches & blood stay natural!)
      vec2 px = 2.6 / max(uResolution, vec2(1.0));
      vec3 bloom = vec3(0.0);
      vec3 b0 = safeTex(uv + vec2( px.x,  px.y)); bloom += max(b0 - 0.88, 0.0);
      vec3 b1 = safeTex(uv + vec2(-px.x,  px.y)); bloom += max(b1 - 0.88, 0.0);
      vec3 b2 = safeTex(uv + vec2( px.x, -px.y)); bloom += max(b2 - 0.88, 0.0);
      vec3 b3 = safeTex(uv + vec2(-px.x, -px.y)); bloom += max(b3 - 0.88, 0.0);
      vec3 b4 = safeTex(uv + vec2( px.x * 2.0, 0.0)); bloom += max(b4 - 0.88, 0.0);
      vec3 b5 = safeTex(uv + vec2(-px.x * 2.0, 0.0)); bloom += max(b5 - 0.88, 0.0);
      vec3 b6 = safeTex(uv + vec2(0.0,  px.y * 2.0)); bloom += max(b6 - 0.88, 0.0);
      vec3 b7 = safeTex(uv + vec2(0.0, -px.y * 2.0)); bloom += max(b7 - 0.88, 0.0);
      col += (bloom / 8.0) * 0.24;

      // 3B. SILKY DITHERED VOLUMETRIC SUN RAYS (GOD RAYS — SKY-ONLY MASKED so wet mud NEVER smears!)
      //     + COLORFUL PRISMATIC OPTICAL LENS FLARE ORBS ("bolas coloridas quando olha em direção ao sol")!
      float sunPower = uSunFactor * uSunVis;
      if (sunPower > 0.015) {
        float aspect = uResolution.x / max(1.0, uResolution.y);
        // 1) 20-sample Jittered/Dithered Sky-Only God Rays (eliminates 100% of mud texture smearing & radial banding!)
        float jitter = hash(uv * uResolution + fract(uTime * 7.13));
        vec2 rayDelta = (uSunPos - uv) * (0.78 / 20.0);
        vec2 rUv = uv + rayDelta * jitter;
        float godAcc = 0.0;
        float decay = 1.0;
        for (int i = 0; i < 20; i++) {
          rUv += rayDelta;
          // CRITICAL: Only sample UPPER SKY/TREELINE pixels (rUv.y > 0.42) & near sun cone so bright wet mud NEVER smears!
          float skyZone = smoothstep(0.38, 0.62, rUv.y);
          float nearSun = exp(-length((rUv - uSunPos) * vec2(aspect, 1.0)) * 2.1);
          vec3 sCol = safeTex(rUv);
          float br = dot(sCol, vec3(0.30, 0.59, 0.11));
          godAcc += smoothstep(0.42, 0.90, br) * skyZone * nearSun * decay;
          decay *= 0.92;
        }
        vec2 dSun = (uv - uSunPos) * vec2(aspect, 1.0);
        float sunDist = length(dSun);
        float sunCorona = exp(-sunDist * 3.8) * smoothstep(0.24, 0.55, uv.y) * 0.42;
        // Soft radial crepuscular shafts fanning gently downward from the sunlit canopy
        float shaftFalloff = smoothstep(0.08, 0.48, uv.y) * exp(-sunDist * 1.15);
        vec3 shaftCol = vec3(1.0, 0.85, 0.56) * (godAcc / 20.0 * 0.85 * (0.45 + 0.55 * shaftFalloff) + sunCorona) * sunPower;
        col += shaftCol;

        // 2) Optical Camera Lens Occlusion Check (samples sky near sun so colorful flares shimmer cleanly through branches!)
        float sunOpen = smoothstep(0.32, 0.78, dot(safeTex(clamp(uSunPos, 0.02, 0.98)), vec3(0.30, 0.59, 0.11))) * smoothstep(0.30, 0.52, uSunPos.y);
        float flareAmt = sunPower * (0.28 + 0.72 * sunOpen);
        if (flareAmt > 0.02) {
          vec2 axis = vec2(0.5) - uSunPos;
          vec2 pUv = uv;
          vec3 flare = vec3(0.0);

          vec2 c1 = (pUv - (uSunPos + axis * 0.45)) * vec2(aspect, 1.0);
          float d1 = length(c1);
          flare += vec3(1.0, 0.72, 0.28) * (exp(-abs(d1 - 0.075) * 48.0) * 0.42 + smoothstep(0.075, 0.0, d1) * 0.10);

          vec2 c2 = (pUv - (uSunPos + axis * 0.88)) * vec2(aspect, 1.0);
          float d2 = length(c2);
          flare += vec3(0.18, 0.95, 0.78) * (smoothstep(0.055, 0.042, d2) * 0.20 + exp(-abs(d2 - 0.052) * 70.0) * 0.28);

          vec2 c3 = (pUv - (uSunPos + axis * 1.38)) * vec2(aspect, 1.0);
          float d3 = length(c3);
          float rR = exp(-abs(d3 - 0.128) * 62.0);
          float rG = exp(-abs(d3 - 0.118) * 62.0);
          float rB = exp(-abs(d3 - 0.108) * 62.0);
          flare += vec3(rR * 1.0, rG * 0.88, rB * 1.0) * 0.36;

          vec2 c4 = (pUv - (uSunPos + axis * 1.72)) * vec2(aspect, 1.0);
          float d4 = length(c4);
          flare += vec3(0.88, 0.28, 0.95) * (smoothstep(0.068, 0.052, d4) * 0.18 + exp(-abs(d4 - 0.064) * 58.0) * 0.24);

          vec2 c5 = (pUv - (uSunPos + axis * 2.08)) * vec2(aspect, 1.0);
          float d5 = length(c5);
          flare += vec3(1.0, 0.56, 0.16) * smoothstep(0.036, 0.022, d5) * 0.32;

          vec2 c6 = (pUv - (uSunPos + axis * 2.38)) * vec2(aspect, 1.0);
          float d6 = length(c6);
          flare += vec3(0.25, 0.68, 1.0) * (smoothstep(0.088, 0.072, d6) * 0.16 + exp(-abs(d6 - 0.084) * 52.0) * 0.20);

          float anam = exp(-abs(uv.y - uSunPos.y) * 55.0) * exp(-abs(uv.x - uSunPos.x) * 2.4);
          flare += vec3(0.92, 0.86, 1.0) * anam * 0.36;

          col += flare * flareAmt * 0.85;
        }
      }

      // 4. Chromatic Aberration (amplified during Impact Frame, Parry Clash, Sprint Rush, Dash & Hemorrhage!)
      float ca = (0.0012 + uImpact * 0.015 + uParryImpact * 0.018 + uDashDistort * 0.009 + uSprintWarp * 0.0068 + uBlood * 0.0045) * (0.4 + dist * 1.4);
      if (ca > 0.0018) {
        float r = safeTex(uv + dir * ca).r;
        float b = safeTex(uv - dir * ca).b;
        col.r = mix(col.r, r, 0.78);
        col.b = mix(col.b, b, 0.78);
      }

      // 5. ACES Filmic Tone Mapping + Linear -> sRGB encoding (crisp, bright, cinematic!)
      col = acesFilm(col * 1.18);
      col = pow(max(col, vec3(0.0001)), vec3(1.0 / 2.2));

      // 6. Moody Overcast Samurai Film Grading (cool desaturated overcast grey-slate + vivid crimson blood pop!)
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      float redMask = smoothstep(0.12, 0.42, col.r - max(col.g, col.b));
      col = pow(max(col, vec3(0.0001)), vec3(1.06));
      vec3 graded = mix(vec3(luma), col, 0.94); // subtle Kurosawa overcast film desaturation
      graded = mix(graded, graded * vec3(0.92, 0.96, 1.04), (1.0 - smoothstep(0.0, 0.55, luma)) * 0.32);
      graded = mix(graded, col * vec3(1.16, 0.88, 0.88), redMask * 0.48); // let blood pop against grey storm
      col = graded;

      // 7. X-Ray Atmospheric Darkening
      if (uXray > 0.01) {
        vec3 xr = mix(vec3(luma * 0.55, luma * 0.78, luma * 1.02), col, redMask * 0.92 + 0.14);
        col = mix(col, xr * 0.78, uXray * 0.85);
      }

      // 8. BRUTAL SUMI-E BLACK-INK & CRIMSON IMPACT FRAME (radial brush speedlines + jagged ink border!)
      if (uImpact > 0.01) {
        float ang = atan(centered.y, centered.x);
        float seedT = floor(uTime * 45.0) * 1.9;
        // Multi-frequency jagged sumi-e radial ink streaks converging on center
        float r1 = sin(ang * 22.0 + seedT) * 0.5 + 0.5;
        float r2 = sin(ang * 47.0 - seedT * 1.3 + vnoise(vec2(ang * 8.0, dist * 9.0)) * 3.2) * 0.5 + 0.5;
        float r3 = vnoise(vec2(ang * 14.0 + seedT, dist * 16.0));
        float inkStreaks = smoothstep(0.46, 0.84, r1 * 0.45 + r2 * 0.40 + r3 * 0.35) * smoothstep(0.08, 0.52, dist);
        float blackFrame = smoothstep(0.36, 0.72, dist + (r3 - 0.5) * 0.24);
        float hotCore = exp(-dist * 4.2);

        // Stark graphic high-contrast cinema ink base (deep black shadows + screaming crimson + white center flash)
        float bw = smoothstep(0.18, 0.52, luma);
        if (uImpactInvert > 0.5) bw = 1.0 - bw;
        vec3 crimsonFlash = mix(vec3(0.02, 0.0, 0.005), vec3(0.95, 0.05, 0.08), clamp(bw * 0.95 + redMask * 1.5, 0.0, 1.0));
        crimsonFlash = mix(crimsonFlash, vec3(1.0, 0.92, 0.90), clamp(hotCore * 0.85 + smoothstep(0.76, 0.96, bw) * 0.65, 0.0, 1.0));
        // Bold razor-sharp black sumi-e speedlines & outer ink frame slashing across the crimson flash!
        crimsonFlash = mix(crimsonFlash, vec3(0.01, 0.0, 0.005), clamp(inkStreaks * 0.88 + blackFrame * 0.82, 0.0, 0.96));
        col = mix(col, crimsonFlash, clamp(uImpact * 1.18, 0.0, 0.96));
      }

      // 8A. CINEMATIC STEEL-CLASH PARRY IMPACT FRAME (blazing white-gold slash + razor black sumi-e speedlines + ink invert!)
      if (uParryImpact > 0.01) {
        float ang = atan(centered.y, centered.x);
        float pSeed = floor(uTime * 52.0) * 2.3;
        float s1 = sin(ang * 28.0 + pSeed) * 0.5 + 0.5;
        float s2 = sin(ang * 64.0 - pSeed * 1.4 + vnoise(vec2(ang * 9.0, dist * 11.0)) * 3.4) * 0.5 + 0.5;
        float inkRays = smoothstep(0.50, 0.86, s1 * 0.48 + s2 * 0.52) * smoothstep(0.10, 0.48, dist);
        // Razor diagonal katana-clash flash bisecting the screen!
        float clashLine = exp(-abs(centered.y * 0.85 - centered.x * 0.52) * 44.0) * exp(-dist * 1.8);
        float clashCross = exp(-abs(centered.y * 0.52 + centered.x * 0.85) * 58.0) * exp(-dist * 3.2);
        float hotCore = exp(-dist * 3.8);
        float bwP = smoothstep(0.20, 0.54, luma);
        if (uParryImpact > 0.68) bwP = 1.0 - bwP; // crisp high-contrast ink inversion on initial steel clash!
        vec3 goldSteel = mix(vec3(0.015, 0.018, 0.032), vec3(1.0, 0.86, 0.42), clamp(bwP * 0.92, 0.0, 1.0));
        goldSteel = mix(goldSteel, vec3(0.72, 0.96, 1.0), smoothstep(0.32, 0.72, dist) * 0.35 * bwP);
        goldSteel = mix(goldSteel, vec3(1.0, 0.99, 0.94), clamp(hotCore * 0.92 + clashLine * 1.2 + clashCross * 0.95, 0.0, 1.0));
        // Bold black sumi-e speedlines framing the blazing clash center!
        float edgeInk = smoothstep(0.42, 0.78, dist) * 0.82;
        goldSteel = mix(goldSteel, vec3(0.008, 0.008, 0.014), clamp(inkRays * 0.88 + edgeInk * 0.55, 0.0, 0.95) * (1.0 - clamp(clashLine + hotCore * 0.8, 0.0, 1.0)));
        col = mix(col, goldSteel, clamp(uParryImpact * 1.15, 0.0, 0.96));
      }

      // 8B. SUBTLE OUTER-CORNER BLACK-BORDERED CRIMSON SLASH VORTEX (brief burst on critical — keeps center 100% clear!)
      if (uGoreVortex > 0.01) {
        float ang = atan(centered.y, centered.x);
        float swirl = ang + dist * 3.4 - uTime * 2.6;
        float arc1 = sin(swirl * 3.0 + vnoise(vec2(ang * 5.0, dist * 7.0)) * 2.1);
        float arc2 = sin((ang - dist * 2.6 + uTime * 1.9) * 4.0 + 1.4);
        float ribbon = smoothstep(0.45, 0.90, max(arc1, arc2 * 0.88)) * smoothstep(0.40, 0.78, dist);
        float inkOutline = smoothstep(0.18, 0.46, ribbon) - smoothstep(0.50, 0.74, ribbon);
        float crimsonCore = smoothstep(0.46, 0.80, ribbon);
        col = mix(col, vec3(0.01, 0.0, 0.004), clamp(inkOutline * 0.82 * uGoreVortex, 0.0, 0.65));
        col = mix(col, vec3(0.76, 0.025, 0.042), clamp(crimsonCore * uGoreVortex * 0.56, 0.0, 0.55));
      }

      // 9. Clean Cinema Vignette + Visceral Dark-Crimson Cutscene Screen-Border Blood Splatters & Drips!
      float vig = smoothstep(0.36, 0.96, dist);
      col *= 1.0 - vig * 0.38;
      if (uLensBlood > 0.01) {
        // Keep central action crystal clear while spattering dark dripping blood across the outer borders & corners!
        float rimMask = smoothstep(0.35, 0.76, dist);
        float cornerMask = smoothstep(0.48, 0.86, length(centered * vec2(1.18, 1.05)));
        float angL = atan(centered.y, centered.x);
        // Directional streak bursts spraying radially outward into the screen borders
        float sprayStreaks = vnoise(vec2(angL * 11.0 + uLensSeed * 2.7, dist * 7.5 - uLensSeed));
        vec2 bUv = uv * vec2(11.5, 6.8) + vec2(uLensSeed * 3.1, uTime * 0.07);
        float n1 = vnoise(bUv);
        float n2 = vnoise(bUv * 2.9 + vec2(4.2, -uTime * 0.16));
        float fineSpecks = vnoise(uv * vec2(32.0, 19.0) + vec2(uLensSeed * 7.3, uTime * 0.04));
        // Slow gravity drips creeping down from the top & side borders during slow-mo cutscenes
        float dripX = vnoise(vec2(uv.x * 26.0 + uLensSeed * 4.1, 1.7));
        float dripRun = smoothstep(0.52, 0.86, dripX) * smoothstep(0.42, 0.92, uv.y + (dripX - 0.5) * 0.42 + uLensBlood * 0.22);
        float bigSplat = smoothstep(0.64 - uLensBlood * 0.28, 0.82, n1 * 0.52 + sprayStreaks * 0.38 + n2 * 0.30) * rimMask;
        float microDrops = smoothstep(0.74 - uLensBlood * 0.14, 0.88, fineSpecks) * smoothstep(0.30, 0.70, dist);
        float bloodMask = clamp((bigSplat * 1.12 + dripRun * 0.78 * (0.35 + cornerMask * 0.85) + microDrops * 0.55) * uLensBlood, 0.0, 0.90);
        if (bloodMask > 0.01) {
          // Layered dark coagulated crimson + glistening wet edge (NEVER flat red!)
          vec3 darkCore = vec3(0.045, 0.001, 0.003);
          vec3 deepBlood = vec3(0.24, 0.005, 0.010);
          vec3 wetRim = vec3(0.48, 0.018, 0.024);
          vec3 wetBlood = mix(darkCore, mix(deepBlood, wetRim, smoothstep(0.40, 0.88, n2)), smoothstep(0.18, 0.75, n1 * 0.6 + n2 * 0.4));
          // Subtle wet glass highlight on thick droplets
          float gloss = smoothstep(0.76, 0.92, fineSpecks * n2) * smoothstep(0.25, 0.75, bloodMask);
          wetBlood += vec3(0.36, 0.06, 0.07) * gloss;
          // Darken underlying scene slightly where wet blood stains the lens
          col = mix(col * (1.0 - bloodMask * 0.28), wetBlood, clamp(bloodMask * 0.86, 0.0, 0.82));
        }
      }
      if (uBlood > 0.01) {
        float ang = atan(centered.y, centered.x);
        float drip = sin(ang * 9.0) * 0.06;
        float bEdge = smoothstep(0.42 + drip, 0.86, dist) * (0.65 + 0.35 * uPulse);
        col = mix(col, vec3(0.46, 0.008, 0.02), clamp(bEdge * uBlood * 0.52, 0.0, 0.38));
      }

      // 9B. Subtle Cinematic Peripheral Wind Speedlines while Sprinting at high speed!
      if (uSprintWarp > 0.04) {
        float sAng = atan(centered.y, centered.x);
        float sLine1 = smoothstep(0.74, 0.96, sin(sAng * 38.0 + floor(uTime * 28.0) * 1.7) * 0.5 + 0.5);
        float sLine2 = smoothstep(0.78, 0.98, vnoise(vec2(sAng * 22.0, dist * 5.0 - uTime * 16.0)));
        float sMask = (sLine1 * 0.55 + sLine2 * 0.65) * smoothstep(0.36, 0.78, dist) * uSprintWarp;
        col = mix(col, col + vec3(0.28, 0.34, 0.42), clamp(sMask * 0.36, 0.0, 0.28));
      }

      // 10. Subtle film grain
      float grain = (hash(uv * 800.0 + fract(uTime * 17.0)) - 0.5) * 0.022;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class PostFX {
  composer: EffectComposer;
  pass: ShaderPass;
  impactT = 0;
  impactDur = 0.12;
  parryImpactT = 0;
  parryImpactDur = 0.22;
  goreVortex = 0;
  dashDistort = 0;
  sprintWarp = 0;
  bloodLevel = 0;
  lensBlood = 0;
  xrayBlend = 0;
  motionVec = new THREE.Vector2();
  radialBlur = 0;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const sz = new THREE.Vector2();
    renderer.getDrawingBufferSize(sz);
    // Use UnsignedByteType render target so it works 100% reliably on ALL GPUs, ANGLE, Electron WebViews & SwiftShader!
    const rt = new THREE.WebGLRenderTarget(Math.max(2, sz.x), Math.max(2, sz.y), {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.pass = new ShaderPass(CinematicPostShader);
    this.composer.addPass(this.pass);
    this.pass.uniforms.uResolution.value.set(Math.max(2, sz.x), Math.max(2, sz.y));
  }

  triggerImpactFrame(duration = 0.13, brutal = false) {
    this.impactDur = Math.max(this.impactDur, duration);
    this.impactT = Math.max(this.impactT, duration);
    if (brutal) {
      this.bloodLevel = Math.max(this.bloodLevel, 0.42);
      this.goreVortex = Math.max(this.goreVortex, 0.85);
    } else {
      this.goreVortex = Math.max(this.goreVortex, 0.32);
    }
  }

  triggerParryImpactFrame(duration = 0.22) {
    this.parryImpactDur = Math.max(this.parryImpactDur, duration);
    this.parryImpactT = Math.max(this.parryImpactT, duration);
    this.radialBlur = Math.max(this.radialBlur, 0.82);
  }

  triggerDashDistortion(strength = 1.0) {
    this.dashDistort = Math.max(this.dashDistort, strength);
    this.radialBlur = Math.max(this.radialBlur, 0.65 * strength);
  }

  splatterLens(amount = 0.25, cutscene = false) {
    // Cutscene / X-Ray / Execution impacts splash dramatic dark blood across screen borders; regular hits stay light & clean!
    const cap = cutscene ? 0.96 : 0.34;
    const boost = cutscene ? Math.max(0.76, amount) : amount * 0.55;
    this.lensBlood = Math.min(cap, Math.max(this.lensBlood, boost));
    this.pass.uniforms.uLensSeed.value = (this.pass.uniforms.uLensSeed.value + 1.73) % 23.0;
  }

  setSize(w: number, h: number) {
    const ww = Math.max(2, w), hh = Math.max(2, h);
    this.composer.setSize(ww, hh);
    this.pass.uniforms.uResolution.value.set(ww, hh);
  }

  update(
    dt: number, time: number, targetBlood: number, targetXray: number, camDeltaYaw: number, speedNorm: number,
    sunUv?: THREE.Vector2, sunVis = 0, sunFactor = 0
  ) {
    const u = this.pass.uniforms;
    u.uTime.value = time;
    if (sunUv) u.uSunPos.value.copy(sunUv);
    u.uSunVis.value = sunVis;
    u.uSunFactor.value = sunFactor;

    if (this.impactT > 0) {
      this.impactT = Math.max(0, this.impactT - dt);
      const frac = this.impactT / Math.max(0.01, this.impactDur);
      u.uImpact.value = Math.min(1, frac * 1.45);
      u.uImpactInvert.value = (frac > 0.62 && frac < 0.88) ? 1.0 : 0.0;
    } else {
      u.uImpact.value = 0;
      u.uImpactInvert.value = 0;
    }

    if (this.parryImpactT > 0) {
      this.parryImpactT = Math.max(0, this.parryImpactT - dt);
      const pf = this.parryImpactT / Math.max(0.01, this.parryImpactDur);
      u.uParryImpact.value = Math.min(1, pf * 1.38);
    } else {
      u.uParryImpact.value = 0;
    }

    this.dashDistort = Math.max(0, this.dashDistort - dt * 2.6);
    u.uDashDistort.value = this.dashDistort;

    this.bloodLevel = THREE.MathUtils.lerp(this.bloodLevel, Math.min(0.45, targetBlood), Math.min(1, dt * (targetBlood > this.bloodLevel ? 6 : 2.8)));
    u.uBlood.value = this.bloodLevel;
    // Stay rich during slow-mo cutscenes, then drip and fade away smoothly once normal combat resumes!
    const lensDecay = targetXray > 0.5 ? 0.09 : 0.26;
    this.lensBlood = Math.max(0, this.lensBlood - dt * lensDecay);
    u.uLensBlood.value = this.lensBlood;
    const ph = (time * 1.6) % 1;
    u.uPulse.value = Math.exp(-Math.pow((ph - 0.14) * 12, 2)) + 0.6 * Math.exp(-Math.pow((ph - 0.30) * 14, 2));

    this.xrayBlend = THREE.MathUtils.lerp(this.xrayBlend, targetXray, Math.min(1, dt * 10));
    u.uXray.value = this.xrayBlend;

    // Brief punchy gore vortex ONLY right after critical strike — decays cleanly so screen stays clear!
    this.goreVortex = Math.max(0, this.goreVortex - dt * 2.2);
    u.uGoreVortex.value = this.goreVortex;

    const targetMx = THREE.MathUtils.clamp(camDeltaYaw * 0.42, -1.2, 1.2);
    const targetMy = THREE.MathUtils.clamp(-speedNorm * 0.14, -0.35, 0.35);
    this.motionVec.x = THREE.MathUtils.lerp(this.motionVec.x, targetMx, Math.min(1, dt * 14));
    this.motionVec.y = THREE.MathUtils.lerp(this.motionVec.y, targetMy, Math.min(1, dt * 14));
    u.uMotionVec.value.copy(this.motionVec);

    const targetRad = Math.max(speedNorm > 0.72 ? (speedNorm - 0.72) * 0.55 : 0, this.dashDistort * 0.75);
    this.radialBlur = THREE.MathUtils.lerp(this.radialBlur, targetRad, Math.min(1, dt * 10));
    u.uRadialBlur.value = this.radialBlur;

    // Smooth camera velocity distortion & speedlines when Ronin sprints!
    const targetSprint = speedNorm > 0.70 ? THREE.MathUtils.clamp((speedNorm - 0.70) / 0.38, 0, 1) : 0;
    this.sprintWarp = THREE.MathUtils.lerp(this.sprintWarp, targetSprint, Math.min(1, dt * 7.5));
    u.uSprintWarp.value = this.sprintWarp;
  }

  render() {
    this.composer.render();
  }

  dispose() {
    this.composer.dispose();
  }
}
