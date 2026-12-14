import * as THREE from 'three';
import { LimbId, XrayZone } from './assets';

export interface XrayEvent {
  zone: XrayZone;
  limb: LimbId;
  title: string;
  subtitle: string;
  dismembered: boolean;
  hemorrhage: boolean;
  slashAngle: number;
  timer: number;
  duration: number;
}

// =====================================================================
// Procedural hyper-realistic wet flesh / muscle / organ / bone PBR textures
// + 16-Variant Chaotic Liquid Blood Splatter Sprite Atlas (ZERO circles/spheres!)
// =====================================================================
function makeOrganicTextures() {
  const mk = (draw: (g: CanvasRenderingContext2D, s: number) => void, s = 512, srgb = true) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = s;
    draw(cv.getContext('2d')!, s);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    return t;
  };

  // Wet striated red muscle & blood albedo
  const fleshColor = mk((g, s) => {
    const grd = g.createRadialGradient(s / 2, s / 2, 10, s / 2, s / 2, s * 0.65);
    grd.addColorStop(0, '#5a070b'); grd.addColorStop(0.55, '#7e0e14'); grd.addColorStop(1, '#3d0407');
    g.fillStyle = grd; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 420; i++) {
      const y = Math.random() * s;
      const h = 1.5 + Math.random() * 5;
      g.fillStyle = i % 7 === 0 ? 'rgba(225,185,165,0.22)' : (i % 3 === 0 ? 'rgba(165,16,22,0.45)' : 'rgba(55,3,8,0.48)');
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= s; x += 32) g.lineTo(x, y + Math.sin(x * 0.03 + i) * 7);
      g.lineTo(s, y + h); g.lineTo(0, y + h); g.closePath(); g.fill();
    }
    for (let i = 0; i < 120; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 4 + Math.random() * 18;
      const b = g.createRadialGradient(x, y, 1, x, y, r);
      b.addColorStop(0, 'rgba(130,4,10,0.75)'); b.addColorStop(1, 'rgba(60,0,4,0)');
      g.fillStyle = b; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }, 512, true);

  // Organic fibrous/vascular normal map
  const fleshNormal = mk((g, s) => {
    g.fillStyle = 'rgb(128,128,255)'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 360; i++) {
      const y = Math.random() * s;
      g.strokeStyle = i % 2 === 0 ? 'rgba(170,155,255,0.45)' : 'rgba(85,100,255,0.45)';
      g.lineWidth = 1.5 + Math.random() * 4;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= s; x += 28) g.lineTo(x, y + Math.sin(x * 0.04 + i) * 8);
      g.stroke();
    }
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 5 + Math.random() * 16;
      const gr = g.createRadialGradient(x - r * 0.25, y - r * 0.25, 1, x, y, r);
      gr.addColorStop(0, 'rgba(180,180,255,0.4)'); gr.addColorStop(1, 'rgba(128,180,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }, 512, false);

  // Concentric anatomical cross-section cap (skin -> yellow fat -> deep wet muscle -> central bone + red marrow)
  const stumpCapColor = mk((g, s) => {
    const c = s / 2;
    g.fillStyle = '#2d1812'; g.fillRect(0, 0, s, s);
    const drawRing = (r: number, col: string) => { g.fillStyle = col; g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fill(); };
    drawRing(c * 0.99, '#3e241b');
    drawRing(c * 0.92, '#c89b52');
    drawRing(c * 0.84, '#6e0b10');
    drawRing(c * 0.68, '#8f1118');
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * Math.PI * 2;
      g.strokeStyle = i % 3 === 0 ? 'rgba(235,195,175,0.38)' : 'rgba(42,2,5,0.58)';
      g.lineWidth = 2 + Math.random() * 4;
      g.beginPath(); g.moveTo(c + Math.cos(a) * c * 0.28, c + Math.sin(a) * c * 0.28);
      g.lineTo(c + Math.cos(a + 0.12) * c * 0.85, c + Math.sin(a + 0.12) * c * 0.85);
      g.stroke();
    }
    for (const [ox, oy, r] of [[0.38, 0.12, 11], [-0.34, 0.22, 9], [0.15, -0.40, 8]]) {
      drawRing(r + 3, '#380206');
      g.fillStyle = '#cf101a'; g.beginPath(); g.arc(c + ox * c, c + oy * c, r, 0, Math.PI * 2); g.fill();
    }
    drawRing(c * 0.27, '#e5dcc7');
    drawRing(c * 0.16, '#7a0c12');
    drawRing(c * 0.08, '#4a0408');
  }, 512, true);

  // Blood puddle radial splatter decal
  const puddleTex = mk((g, s) => {
    const c = s / 2;
    g.clearRect(0, 0, s, s);
    const gr = g.createRadialGradient(c, c, s * 0.06, c, c, c * 0.92);
    gr.addColorStop(0, 'rgba(72, 2, 6, 0.95)');
    gr.addColorStop(0.55, 'rgba(98, 4, 9, 0.88)');
    gr.addColorStop(0.82, 'rgba(65, 2, 5, 0.55)');
    gr.addColorStop(1, 'rgba(40, 0, 2, 0)');
    g.fillStyle = gr;
    g.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const r = c * (0.62 + 0.24 * Math.sin(a * 5) + 0.12 * Math.cos(a * 11));
      const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath(); g.fill();
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = c * (0.55 + Math.random() * 0.40);
      g.fillStyle = 'rgba(88, 3, 8, 0.8)';
      g.beginPath(); g.arc(c + Math.cos(a) * dist, c + Math.sin(a) * dist, 2 + Math.random() * 7, 0, Math.PI * 2); g.fill();
    }
  }, 256, true);

  // 16-Variant (4x4) Chaotic Organic Liquid Blood Splatter & Torn Tendril Atlas (1024x1024)!
  // Zero circles, zero balls, zero capsules — razor-sharp dark-crimson chaotic splashes & whipping tendrils!
  const splatAtlas = (() => {
    const S = 1024;
    const T = S / 4; // 256px per unique splatter variant
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, S, S);

    // Deterministic chaotic PRNG so all 16 splatter tiles look artist-crafted every run
    let seed = 918723;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let tile = 0; tile < 16; tile++) {
      const col = tile % 4;
      const row = Math.floor(tile / 4);
      const ox = col * T;
      const oy = row * T;
      const cx = ox + T * 0.5;
      const cy = oy + T * 0.5;

      g.save();
      g.beginPath();
      g.rect(ox + 2, oy + 2, T - 4, T - 4);
      g.clip();

      const isDirectionalStreak = tile < 8;

      if (isDirectionalStreak) {
        // Tiles 0..7: Violent directional liquid whip / torn arterial spray streak (along +Y upward!)
        // Multiple jagged tapered ribbons + whipping curved splinters + trailing detached droplets
        const whips = 4 + Math.floor(rnd() * 4);
        for (let w = 0; w < whips; w++) {
          const sx = cx + (rnd() - 0.5) * 42;
          const sy = oy + T * (0.68 + rnd() * 0.24);
          const ex = cx + (rnd() - 0.5) * 95;
          const ey = oy + T * (0.06 + rnd() * 0.30);
          const c1x = sx + (rnd() - 0.5) * 75;
          const c1y = sy - (sy - ey) * (0.3 + rnd() * 0.3);
          const c2x = ex + (rnd() - 0.5) * 65;
          const c2y = ey + (sy - ey) * (0.2 + rnd() * 0.3);

          const baseW = 5 + rnd() * 14;
          const segs = 16;
          const leftPts: [number, number][] = [];
          const rightPts: [number, number][] = [];
          for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            const it = 1 - t;
            const px = it * it * it * sx + 3 * it * it * t * c1x + 3 * it * t * t * c2x + t * t * t * ex;
            const py = it * it * it * sy + 3 * it * it * t * c1y + 3 * it * t * t * c2y + t * t * t * ey;
            const tx = 3 * it * it * (c1x - sx) + 6 * it * t * (c2x - c1x) + 3 * t * t * (ex - c2x);
            const ty = 3 * it * it * (c1y - sy) + 6 * it * t * (c2y - c1y) + 3 * t * t * (ey - c2y);
            const tl = Math.hypot(tx, ty) || 1;
            const nx = -ty / tl, ny = tx / tl;
            // Jagged irregular liquid width tapering to razor-sharp tips!
            const taper = Math.sin(t * Math.PI) * (1.0 - t * 0.45);
            const jag = 0.55 + 0.85 * Math.abs(Math.sin(t * 17.0 + w * 4.3));
            const halfW = baseW * taper * jag;
            leftPts.push([px + nx * halfW, py + ny * halfW]);
            rightPts.push([px - nx * halfW, py - ny * halfW]);
          }
          const gr = g.createLinearGradient(sx, sy, ex, ey);
          gr.addColorStop(0.0, 'rgba(18, 0, 2, 0.98)');
          gr.addColorStop(0.38, 'rgba(72, 2, 6, 0.96)');
          gr.addColorStop(0.76, 'rgba(118, 6, 10, 0.90)');
          gr.addColorStop(1.0, 'rgba(54, 1, 4, 0.0)');
          g.fillStyle = gr;
          g.beginPath();
          g.moveTo(leftPts[0][0], leftPts[0][1]);
          for (let i = 1; i < leftPts.length; i++) g.lineTo(leftPts[i][0], leftPts[i][1]);
          for (let i = rightPts.length - 1; i >= 0; i--) g.lineTo(rightPts[i][0], rightPts[i][1]);
          g.closePath();
          g.fill();

          // Dark obsidian coagulated inner core vein (zero flat candy-red!)
          g.strokeStyle = 'rgba(14, 0, 2, 0.92)';
          g.lineWidth = Math.max(1.5, baseW * 0.28);
          g.beginPath();
          g.moveTo(sx, sy);
          g.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
          g.stroke();
        }
      } else {
        // Tiles 8..15: Chaotic asymmetric mid-air liquid burst / torn web & ragged splatter cluster!
        const lobes = 2 + Math.floor(rnd() * 3);
        for (let lb = 0; lb < lobes; lb++) {
          const lx = cx + (rnd() - 0.5) * 65;
          const ly = cy + (rnd() - 0.5) * 65;
          const rBase = 16 + rnd() * 28;
          const gr = g.createRadialGradient(lx - rBase * 0.2, ly - rBase * 0.2, 2, lx, ly, rBase * 1.9);
          gr.addColorStop(0.0, 'rgba(18, 0, 2, 0.98)');
          gr.addColorStop(0.45, 'rgba(78, 3, 7, 0.95)');
          gr.addColorStop(0.84, 'rgba(122, 7, 12, 0.76)');
          gr.addColorStop(1.0, 'rgba(46, 1, 4, 0)');
          g.fillStyle = gr;
          g.beginPath();
          const pts = 32;
          const f1 = 2 + Math.floor(rnd() * 4);
          const f2 = 5 + Math.floor(rnd() * 7);
          const p1 = rnd() * 6.28, p2 = rnd() * 6.28;
          for (let i = 0; i <= pts; i++) {
            const a = (i / pts) * Math.PI * 2;
            // Spiky liquid splash corona (zero round circles!)
            const spike = Math.pow(Math.max(0, Math.sin(a * f2 + p2)), 3) * 0.95;
            const r = rBase * (0.48 + 0.38 * Math.sin(a * f1 + p1) + spike);
            const x = lx + Math.cos(a) * r;
            const y = ly + Math.sin(a) * r;
            if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.closePath();
          g.fill();
        }
        // Thin jagged whipping filaments radiating off the burst
        for (let f = 0; f < 9; f++) {
          const a = rnd() * Math.PI * 2;
          const len = 34 + rnd() * 72;
          const sx = cx + Math.cos(a) * (8 + rnd() * 16);
          const sy = cy + Math.sin(a) * (8 + rnd() * 16);
          const ex = sx + Math.cos(a + (rnd() - 0.5) * 0.5) * len;
          const ey = sy + Math.sin(a + (rnd() - 0.5) * 0.5) * len;
          const mx = (sx + ex) * 0.5 + (rnd() - 0.5) * 28;
          const my = (sy + ey) * 0.5 + (rnd() - 0.5) * 28;
          g.strokeStyle = f % 2 === 0 ? 'rgba(32, 1, 4, 0.92)' : 'rgba(150, 8, 14, 0.88)';
          g.lineWidth = 1.4 + rnd() * 4.2;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(sx, sy);
          g.quadraticCurveTo(mx, my, ex, ey);
          g.stroke();
        }
      }

      // Chaotic micro-droplets & jagged spray specks scattered around EVERY tile!
      const dots = 22 + Math.floor(rnd() * 24);
      for (let d = 0; d < dots; d++) {
        const a = rnd() * Math.PI * 2;
        const dist = 16 + rnd() * (T * 0.43);
        const dx = cx + Math.cos(a) * dist;
        const dy = cy + Math.sin(a) * dist;
        const rx = 1.2 + rnd() * 5.2;
        const ry = rx * (1.2 + rnd() * 2.8);
        g.save();
        g.translate(dx, dy);
        g.rotate(isDirectionalStreak ? (rnd() - 0.5) * 0.55 : a);
        g.fillStyle = d % 3 === 0 ? 'rgba(16, 0, 2, 0.96)' : (d % 3 === 1 ? 'rgba(86, 3, 7, 0.92)' : 'rgba(132, 8, 12, 0.84)');
        g.beginPath();
        g.moveTo(0, -ry);
        g.quadraticCurveTo(rx, -ry * 0.2, rx * 0.65, ry * 0.85);
        g.quadraticCurveTo(0, ry * 1.15, -rx * 0.8, ry * 0.5);
        g.quadraticCurveTo(-rx * 0.9, -ry * 0.3, 0, -ry);
        g.fill();
        g.restore();
      }

      // Crisp wet dark-crimson specular pinpoint highlights on thick blobs
      for (let h = 0; h < 6; h++) {
        const hx = cx + (rnd() - 0.5) * 80;
        const hy = cy + (rnd() - 0.5) * 80;
        g.fillStyle = 'rgba(215, 58, 64, 0.28)';
        g.beginPath();
        g.ellipse(hx, hy, 1.5 + rnd() * 2.5, 4 + rnd() * 8, rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }

      g.restore();
    }

    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 4;
    return t;
  })();

  // Irregular chaotic blood micro-droplet texture for fine pressurized mist spray
  const mistTex = mk((g, s) => {
    const c = s / 2;
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + i * 0.7;
      const d = i === 0 ? 0 : (10 + (i % 4) * 9);
      const r = i === 0 ? 18 : 4 + (i % 3) * 4;
      const gr = g.createRadialGradient(c + Math.cos(a) * d, c + Math.sin(a) * d, 0.5, c + Math.cos(a) * d, c + Math.sin(a) * d, r);
      gr.addColorStop(0, 'rgba(130, 6, 12, 0.92)');
      gr.addColorStop(0.65, 'rgba(85, 2, 6, 0.65)');
      gr.addColorStop(1, 'rgba(40, 0, 2, 0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, r, 0, Math.PI * 2);
      g.fill();
    }
  }, 128, true);

  return { fleshColor, fleshNormal, stumpCapColor, puddleTex, splatAtlas, mistTex };
}

export interface GoreMaterials {
  flesh: THREE.MeshPhysicalMaterial;
  stumpCap: THREE.MeshPhysicalMaterial;
  heart: THREE.MeshPhysicalMaterial;
  lung: THREE.MeshPhysicalMaterial;
  liver: THREE.MeshPhysicalMaterial;
  intestine: THREE.MeshPhysicalMaterial;
  bone: THREE.MeshPhysicalMaterial;
  puddle: THREE.MeshPhysicalMaterial;
  splatAtlas: THREE.Texture;
  mistTex: THREE.Texture;
  xrayBody: THREE.ShaderMaterial;
  xrayBone: THREE.ShaderMaterial;
  xrayOrgan: THREE.ShaderMaterial;
}

export function createGoreMaterials(): GoreMaterials {
  const tex = makeOrganicTextures();
  const flesh = new THREE.MeshPhysicalMaterial({
    map: tex.fleshColor, normalMap: tex.fleshNormal, normalScale: new THREE.Vector2(1.15, 1.15),
    color: 0xcc1820, roughness: 0.18, metalness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.06,
    sheen: 0.55, sheenColor: new THREE.Color(0xff5a5a), side: THREE.DoubleSide,
  });
  const stumpCap = new THREE.MeshPhysicalMaterial({
    map: tex.stumpCapColor, normalMap: tex.fleshNormal, normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.14, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.05, side: THREE.DoubleSide,
  });
  const heart = new THREE.MeshPhysicalMaterial({
    map: tex.fleshColor, normalMap: tex.fleshNormal, normalScale: new THREE.Vector2(1.25, 1.25),
    color: 0xb80d1b, emissive: 0x260205, roughness: 0.12, metalness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.04,
    sheen: 0.7, sheenColor: new THREE.Color(0xff4455),
  });
  const lung = new THREE.MeshPhysicalMaterial({
    map: tex.fleshColor, normalMap: tex.fleshNormal, normalScale: new THREE.Vector2(0.85, 0.85),
    color: 0x993545, roughness: 0.22, metalness: 0.02, clearcoat: 0.9, clearcoatRoughness: 0.08,
  });
  const liver = new THREE.MeshPhysicalMaterial({
    normalMap: tex.fleshNormal, color: 0x5c1118, roughness: 0.10, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.04,
  });
  const intestine = new THREE.MeshPhysicalMaterial({
    map: tex.fleshColor, normalMap: tex.fleshNormal, normalScale: new THREE.Vector2(0.7, 0.7),
    color: 0xc85c58, roughness: 0.14, metalness: 0.02, clearcoat: 1.0, clearcoatRoughness: 0.05,
    sheen: 0.6, sheenColor: new THREE.Color(0xff9988),
  });
  const bone = new THREE.MeshPhysicalMaterial({
    normalMap: tex.fleshNormal, normalScale: new THREE.Vector2(0.35, 0.35),
    color: 0xeae1cc, roughness: 0.36, metalness: 0.02, clearcoat: 0.45, clearcoatRoughness: 0.18,
  });
  const puddle = new THREE.MeshPhysicalMaterial({
    map: tex.puddleTex, transparent: true, depthWrite: false, color: 0x7a0308,
    roughness: 0.04, metalness: 0.12, clearcoat: 1.0, clearcoatRoughness: 0.02, envMapIntensity: 2.2,
  });
  // HYPER-REALISTIC 3D MEDICAL/CINEMA X-RAY SHADERS (translucent smoked-glass skin + dense cortical bones + glowing vascular organs!)
  const xrayBody = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      #include <skinning_pars_vertex>
      varying vec3 vN; varying vec3 vV;
      void main() {
        #include <skinbase_vertex>
        #include <beginnormal_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
        vN = normalize(normalMatrix * objectNormal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vN; varying vec3 vV;
      void main() {
        float ndv = abs(dot(normalize(vN), normalize(vV)));
        float rim = pow(max(0.0001, 1.0 - ndv), 2.1);
        vec3 col = mix(vec3(0.01, 0.04, 0.08), vec3(0.32, 0.78, 1.0), rim);
        // Crystal-clear dark-glass skin shell so the full 3D skeleton & organs inside stand out sharply!
        gl_FragColor = vec4(col, 0.07 + rim * 0.44);
      }`,
  });

  const xrayBone = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, side: THREE.FrontSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vPos;
      void main() {
        vPos = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vPos;
      void main() {
        float ndv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
        // Authentic radiographic density: bright dense cortical bone edges + translucent trabecular marrow core!
        float cortex = pow(max(0.0001, 1.0 - ndv), 1.35);
        float shade = 0.45 + 0.55 * ndv;
        vec3 marrow = vec3(0.24, 0.42, 0.56) * shade;
        vec3 denseBone = vec3(0.95, 0.99, 1.0);
        vec3 col = mix(marrow, denseBone, clamp(0.32 + cortex * 0.85, 0.0, 1.0));
        gl_FragColor = vec4(col, 0.62 + cortex * 0.36);
      }`,
  });

  const xrayOrgan = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, side: THREE.FrontSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vN; varying vec3 vV;
      void main() {
        float ndv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
        float rim = pow(max(0.0001, 1.0 - ndv), 1.6);
        float pulse = 0.86 + 0.18 * sin(uTime * 11.0);
        // Translucent deep arterial ruby interior with bright glowing vascular silhouette!
        vec3 deepTissue = vec3(0.42, 0.02, 0.05) * (0.4 + 0.6 * ndv);
        vec3 arteryGlow = vec3(1.0, 0.16, 0.22) * pulse;
        vec3 col = mix(deepTissue, arteryGlow, clamp(0.25 + rim * 0.9, 0.0, 1.0));
        gl_FragColor = vec4(col, 0.68 + rim * 0.30);
      }`,
  });
  return {
    flesh, stumpCap, heart, lung, liver, intestine, bone, puddle,
    splatAtlas: tex.splatAtlas, mistTex: tex.mistTex,
    xrayBody, xrayBone, xrayOrgan,
  };
}

// =====================================================================
// Full-Body Realistic 3D Internal Anatomy & Articulated Skeleton
// (Skull + Jaw, Full Ribcage + Spine, Pelvis, Arm & Leg Long Bones,
//  Beating Heart + Aorta, Lobed Lungs, Liver, Stomach, Kidneys & Guts!)
// =====================================================================
export class InternalAnatomy {
  chestGroup = new THREE.Group();
  abdomenGroup = new THREE.Group();
  xrayGroups: THREE.Group[] = [];
  heartMesh!: THREE.Mesh;
  lungsGroup = new THREE.Group();
  boneMeshes: THREE.Mesh[] = [];
  organMeshes: THREE.Mesh[] = [];
  visible = false;
  xrayMode = false;

  constructor(bones: THREE.Bone[], public M: GoreMaterials) {
    const byName = (n: string) => bones.find((b) => b.name === n);
    const spine2 = byName('spine_02') ?? byName('spine_03') ?? bones[0];
    const spine1 = byName('spine_01') ?? byName('pelvis') ?? bones[0];

    this.buildChest();
    this.buildAbdomen();

    this.chestGroup.visible = false;
    this.abdomenGroup.visible = false;
    spine2.add(this.chestGroup);
    spine1.add(this.abdomenGroup);

    // Attach Full Articulated 3D X-Ray Skeleton to Skull, Pelvis, Arms & Legs!
    this.buildFullSkeleton(bones);
  }

  /** Helper: sculpted anatomical long bone (narrow shaft + bulbous condyle joints at both ends!) */
  private makeLongBone(len: number, rShaft: number, rEnd: number): THREE.Mesh {
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(rEnd, len * 0.04),
      new THREE.Vector2(rEnd * 0.92, len * 0.11),
      new THREE.Vector2(rShaft, len * 0.25),
      new THREE.Vector2(rShaft * 0.92, len * 0.50),
      new THREE.Vector2(rShaft, len * 0.75),
      new THREE.Vector2(rEnd * 0.94, len * 0.89),
      new THREE.Vector2(rEnd, len * 0.96),
      new THREE.Vector2(0.001, len),
    ];
    const geo = new THREE.LatheGeometry(pts, 10);
    // Align along local +X (UE bone axis direction)
    geo.rotateZ(-Math.PI / 2);
    const m = new THREE.Mesh(geo, this.M.bone);
    this.boneMeshes.push(m);
    return m;
  }

  private buildFullSkeleton(bones: THREE.Bone[]) {
    const byName = (n: string) => bones.find((b) => b.name === n);

    // 1. Detailed 3D Anatomical Skull + Jawbone + Dark Eye Orbits + Cervical Vertebrae!
    const headB = byName('head');
    if (headB) {
      const sg = new THREE.Group();
      sg.visible = false;
      // Rotate into head upright local frame (UE head bone +X roughly up)
      const hPivot = new THREE.Group();
      hPivot.rotation.set(0, 0, -Math.PI / 2);
      hPivot.position.set(0.085, 0, 0.015);
      // Cranium dome
      const crGeo = new THREE.SphereGeometry(0.082, 14, 12);
      crGeo.scale(0.88, 1.05, 1.08);
      const cranium = new THREE.Mesh(crGeo, this.M.bone);
      cranium.position.set(0, 0.032, -0.008);
      hPivot.add(cranium); this.boneMeshes.push(cranium);
      // Maxilla & sculpted Mandible (jawbone) + cheekbones
      const jawGeo = new THREE.CylinderGeometry(0.056, 0.038, 0.068, 10);
      jawGeo.scale(0.95, 1.0, 0.85);
      const jaw = new THREE.Mesh(jawGeo, this.M.bone);
      jaw.position.set(0, -0.042, 0.024);
      hPivot.add(jaw); this.boneMeshes.push(jaw);
      // Cheekbone zygomatic arches
      for (const s of [-1, 1]) {
        const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), this.M.bone);
        cheek.position.set(s * 0.048, -0.004, 0.048);
        hPivot.add(cheek); this.boneMeshes.push(cheek);
      }
      // Cervical spine column descending from skull base
      for (let i = 0; i < 4; i++) {
        const cv = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.020, 8), this.M.bone);
        cv.position.set(0, -0.085 - i * 0.024, -0.028);
        hPivot.add(cv); this.boneMeshes.push(cv);
      }
      // Pulsing Brain silhouette inside cranium!
      const brGeo = new THREE.SphereGeometry(0.064, 12, 10);
      brGeo.scale(0.86, 0.85, 1.06);
      const brain = new THREE.Mesh(brGeo, this.M.heart);
      brain.position.set(0, 0.042, -0.008);
      hPivot.add(brain); this.organMeshes.push(brain);

      sg.add(hPivot);
      headB.add(sg);
      this.xrayGroups.push(sg);
    }

    // 2. Sculpted 3D Pelvis (Left & Right Iliac Wings + Pubic Ring + Sacrum)
    const pelB = byName('pelvis');
    if (pelB) {
      const pg = new THREE.Group();
      pg.visible = false;
      const pPivot = new THREE.Group();
      pPivot.rotation.set(0, 0, -Math.PI / 2);
      // Sacrum central wedge
      const sac = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.022, 0.11, 8), this.M.bone);
      sac.position.set(0, 0.0, -0.048);
      pPivot.add(sac); this.boneMeshes.push(sac);
      // Left & Right curved iliac wings + hip sockets
      for (const s of [-1, 1]) {
        const wingGeo = new THREE.SphereGeometry(0.072, 10, 8);
        wingGeo.scale(0.45, 1.15, 1.15);
        const wing = new THREE.Mesh(wingGeo, this.M.bone);
        wing.position.set(s * 0.108, 0.025, 0.0);
        wing.rotation.z = -s * 0.36;
        pPivot.add(wing); this.boneMeshes.push(wing);
        const pub = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.012, 6, 10), this.M.bone);
        pub.position.set(s * 0.052, -0.055, 0.038);
        pub.rotation.y = s * 0.4;
        pPivot.add(pub); this.boneMeshes.push(pub);
      }
      pg.add(pPivot);
      pelB.add(pg);
      this.xrayGroups.push(pg);
    }

    // 3. Long Bones on Arms (Humerus + Dual Radius/Ulna) & Legs (Femur + Patella + Dual Tibia/Fibula)!
    const attachBoneSpan = (parentName: string, childName: string, rShaft: number, rEnd: number, dual = false, addPatella = false, addArtery = false) => {
      const pb = byName(parentName);
      const cb = byName(childName);
      if (!pb || !cb) return;
      const len = Math.max(0.14, cb.position.length());
      const dir = cb.position.clone().normalize();
      if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
      const grp = new THREE.Group();
      grp.visible = false;
      const span = new THREE.Group();
      span.quaternion.copy(q);

      if (dual) {
        const b1 = this.makeLongBone(len, rShaft, rEnd);
        b1.position.set(0, 0, 0.011);
        const b2 = this.makeLongBone(len * 0.96, rShaft * 0.72, rEnd * 0.75);
        b2.position.set(0.01, 0, -0.012);
        span.add(b1, b2);
      } else {
        span.add(this.makeLongBone(len, rShaft, rEnd));
      }
      if (addPatella) {
        const pat = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), this.M.bone);
        pat.scale.set(0.7, 1.0, 0.9);
        pat.position.set(len, 0.032, 0);
        span.add(pat); this.boneMeshes.push(pat);
      }
      if (addArtery) {
        // Major pulsing femoral/brachial artery running right alongside the bone!
        const art = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.005, len * 0.92, 6), this.M.heart);
        art.rotation.z = -Math.PI / 2;
        art.position.set(len * 0.48, -0.018, 0.010);
        span.add(art); this.organMeshes.push(art);
      }
      grp.add(span);
      pb.add(grp);
      this.xrayGroups.push(grp);
    };

    attachBoneSpan('upperarm_l', 'lowerarm_l', 0.016, 0.026, false, false, true);
    attachBoneSpan('lowerarm_l', 'hand_l', 0.011, 0.018, true, false, false);
    attachBoneSpan('upperarm_r', 'lowerarm_r', 0.016, 0.026, false, false, true);
    attachBoneSpan('lowerarm_r', 'hand_r', 0.011, 0.018, true, false, false);
    attachBoneSpan('thigh_l', 'calf_l', 0.022, 0.038, false, true, true);
    attachBoneSpan('calf_l', 'foot_l', 0.016, 0.028, true, false, false);
    attachBoneSpan('thigh_r', 'calf_r', 0.022, 0.038, false, true, true);
    attachBoneSpan('calf_r', 'foot_r', 0.016, 0.028, true, false, false);
  }

  private buildChest() {
    const g = this.chestGroup;
    const cavity = new THREE.Group();
    cavity.rotation.set(0, 0, -Math.PI / 2);
    cavity.position.set(0.06, 0, 0.01);
    g.add(cavity);

    const vertGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.028, 8);
    for (let i = 0; i < 7; i++) {
      const v = new THREE.Mesh(vertGeo, this.M.bone);
      v.position.set(0, -0.10 + i * 0.038, -0.055);
      cavity.add(v); this.boneMeshes.push(v);
    }

    for (let r = 0; r < 6; r++) {
      const y = -0.07 + r * 0.036;
      const rx = 0.105 - Math.abs(r - 3) * 0.008;
      const rz = 0.082 - Math.abs(r - 3) * 0.005;
      for (const side of [-1, 1]) {
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= 8; k++) {
          const a = (k / 8) * Math.PI * 0.92;
          pts.push(new THREE.Vector3(Math.sin(a) * rx * side, y - Math.sin(a) * 0.015, -Math.cos(a) * rz));
        }
        const rib = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.007, 5, false), this.M.bone);
        cavity.add(rib); this.boneMeshes.push(rib);
      }
    }
    const sternum = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.16, 0.012), this.M.bone);
    sternum.position.set(0, 0.03, 0.078);
    cavity.add(sternum); this.boneMeshes.push(sternum);

    const heartGeo = new THREE.SphereGeometry(0.044, 14, 12);
    const hp = heartGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < hp.count; i++) {
      const x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
      const taper = y < 0 ? 1 + y * 9.5 : 1.05;
      hp.setXYZ(i, x * taper * 0.88, y * 1.25, z * taper * 0.84);
    }
    heartGeo.computeVertexNormals();
    this.heartMesh = new THREE.Mesh(heartGeo, this.M.heart);
    this.heartMesh.position.set(0.024, 0.02, 0.018);
    this.heartMesh.rotation.z = -0.28;
    const aorta = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.03, 0), new THREE.Vector3(0.01, 0.075, -0.01),
        new THREE.Vector3(-0.02, 0.08, -0.03), new THREE.Vector3(-0.02, -0.06, -0.04),
      ]), 12, 0.011, 6, false),
      this.M.heart
    );
    this.heartMesh.add(aorta);
    cavity.add(this.heartMesh); this.organMeshes.push(this.heartMesh, aorta);

    const lungGeo = new THREE.SphereGeometry(0.056, 12, 10);
    lungGeo.scale(0.82, 1.55, 0.92);
    for (const s of [-1, 1]) {
      const l = new THREE.Mesh(lungGeo, this.M.lung);
      l.position.set(s * 0.062, 0.035, -0.005);
      l.rotation.z = -s * 0.14;
      this.lungsGroup.add(l); this.organMeshes.push(l);
    }
    cavity.add(this.lungsGroup);

    const wall = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.095, 0.22, 12, 1, true), this.M.flesh);
    wall.position.set(0, 0.02, 0);
    cavity.add(wall);
  }

  private buildAbdomen() {
    const g = this.abdomenGroup;
    const cavity = new THREE.Group();
    cavity.rotation.set(0, 0, -Math.PI / 2);
    cavity.position.set(0.02, 0, 0.01);
    g.add(cavity);

    const liverGeo = new THREE.SphereGeometry(0.054, 12, 10);
    liverGeo.scale(1.25, 0.72, 0.85);
    const liver = new THREE.Mesh(liverGeo, this.M.liver);
    liver.position.set(-0.045, 0.05, 0.015);
    liver.rotation.z = 0.25;
    cavity.add(liver); this.organMeshes.push(liver);

    const stomGeo = new THREE.SphereGeometry(0.042, 10, 8);
    stomGeo.scale(1.1, 0.85, 0.85);
    const stom = new THREE.Mesh(stomGeo, this.M.intestine);
    stom.position.set(0.042, 0.045, 0.01);
    cavity.add(stom); this.organMeshes.push(stom);

    const gutPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      const a = t * Math.PI * 5.5;
      const r = 0.035 + 0.045 * Math.sin(t * Math.PI);
      gutPts.push(new THREE.Vector3(Math.sin(a) * r, -0.055 + t * 0.09, 0.025 + Math.cos(a) * 0.038));
    }
    const guts = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gutPts), 36, 0.015, 7, false), this.M.intestine);
    cavity.add(guts); this.organMeshes.push(guts);
  }

  setExposed(exposed: boolean) {
    this.visible = exposed;
    this.chestGroup.visible = exposed || this.xrayMode;
    this.abdomenGroup.visible = exposed || this.xrayMode;
  }

  setXray(on: boolean) {
    if (this.xrayMode === on) return;
    this.xrayMode = on;
    this.chestGroup.visible = this.visible || on;
    this.abdomenGroup.visible = this.visible || on;
    for (const g of this.xrayGroups) g.visible = on;
    for (const m of this.boneMeshes) m.material = on ? this.M.xrayBone : this.M.bone;
    for (const m of this.organMeshes) m.material = on ? this.M.xrayOrgan : (m === this.heartMesh ? this.M.heart : this.M.intestine);
  }

  update(time: number) {
    if (!this.chestGroup.visible) return;
    this.M.xrayOrgan.uniforms.uTime.value = time;
    this.M.xrayBone.uniforms.uTime.value = time;
    const ph = (time * 1.45) % 1;
    const beat = Math.exp(-Math.pow((ph - 0.12) * 14, 2)) * 0.16 + Math.exp(-Math.pow((ph - 0.28) * 16, 2)) * 0.10;
    this.heartMesh.scale.setScalar(1 + beat);
    const breath = 1 + Math.sin(time * 2.1) * 0.035;
    this.lungsGroup.scale.set(breath, 1, breath);
  }
}

// =====================================================================
// Layered Flesh Stump Cap (skin -> fat -> muscle fibers -> protruding wet bone)
// =====================================================================
export function createFleshStumpCap(M: GoreMaterials, radius: number, withBone = true): THREE.Group {
  const g = new THREE.Group();
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.92, 0.022, 16), M.stumpCap);
  g.add(cap);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.88, radius * 0.22, 7, 14), M.flesh);
  collar.rotation.x = Math.PI / 2;
  g.add(collar);
  if (withBone) {
    const boneMesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.29, radius * 0.95, 10), M.bone);
    boneMesh.position.y = radius * 0.36;
    g.add(boneMesh);
  }
  return g;
}

// =====================================================================
// Gore World Manager: 3-Layer Chaotic Liquid Blood Engine
// 1) 16-Variant Organic Splatter Billboards (ZERO spheres/capsules/cylinders!)
// 2) Sculpted Twisting & Tearing 3D Whipping Blood Ribbons (ink-dark liquid tendrils!)
// 3) Fine Pressurized Chaotic Blood Spray Mist
// + Arterial Hemorrhage, Mud-Soaked Puddles & Severed Physics Limbs
// =====================================================================
interface BloodParticle {
  pos: THREE.Vector3; vel: THREE.Vector3;
  life: number; max: number;
  size: number; stretch: number;
  tile: number; roll: number; spin: number;
  turbPhase: number; splat: boolean;
}
interface MistParticle {
  pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number;
}
interface BloodWhip {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial; life: number; max: number;
  baseScale: number; spinAxis: THREE.Vector3; spinRate: number;
}
export interface SeveredPiece {
  mesh: THREE.Group; pos: THREE.Vector3; vel: THREE.Vector3; angVel: THREE.Vector3;
  life: number; bleedT: number; grounded: boolean; isHead: boolean;
  bodyMat: THREE.MeshStandardMaterial;
  spurtLeft: number; spurtMax: number; spurtDir: THREE.Vector3; spurtCd: number;
}
interface ParrySpark {
  pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number; hot: number;
}
interface ClashFlash {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial; life: number; max: number; maxScale: number;
}
interface SlashArc {
  mesh: THREE.Mesh; life: number; max: number;
}

const MAX_BLOOD = 1200;
const MAX_MIST = 750;
const MAX_SPARKS = 220;
const MAX_PUDDLES = 55;

export class GoreManager {
  M: GoreMaterials;

  // Layer 1: Chaotic organic liquid splatter billboards (InstancedBufferGeometry + custom shader)
  private splatMesh: THREE.InstancedMesh;
  private splatPosArr: Float32Array;
  private splatVelArr: Float32Array;
  private splatDataArr: Float32Array; // (size, lifeNorm, tileIndex, rollAngle)
  private splatPosAttr: THREE.InstancedBufferAttribute;
  private splatVelAttr: THREE.InstancedBufferAttribute;
  private splatDataAttr: THREE.InstancedBufferAttribute;
  particles: BloodParticle[] = [];
  private pCursor = 0;

  // Layer 2: Sculpted 3D Whipping Curved Liquid Blood Ribbons (inspired by stylized liquid slashes!)
  whips: BloodWhip[] = [];

  // Layer 3: Fine chaotic arterial spray mist
  private mistPoints: THREE.Points;
  private mistPosArr: Float32Array;
  private mistData: MistParticle[] = [];
  private mistCursor = 0;

  // Parry & Steel Clash Sparks (incandescent streaks + anime cross-star flash + momentary light!)
  private sparkMesh: THREE.InstancedMesh;
  private sparkPosArr: Float32Array;
  private sparkVelArr: Float32Array;
  private sparkMetaArr: Float32Array; // (lifeNorm, hot)
  private sparkPosAttr: THREE.InstancedBufferAttribute;
  private sparkVelAttr: THREE.InstancedBufferAttribute;
  private sparkMetaAttr: THREE.InstancedBufferAttribute;
  private sparks: ParrySpark[] = [];
  private sparkCursor = 0;
  private clashFlashes: ClashFlash[] = [];
  private clashLight: THREE.PointLight;
  private clashLightLife = 0;

  puddles: { mesh: THREE.Mesh; targetScale: number; curScale: number; age: number }[] = [];
  severed: SeveredPiece[] = [];
  slashes: SlashArc[] = [];
  private simTime = 0;
  private tmpBox = new THREE.Box3();

  constructor(
    public scene: THREE.Scene,
    public onPaintBlood?: (x: number, z: number, r: number) => void,
    public onMudImpact?: (x: number, z: number, r: number, splashes: number) => void
  ) {
    this.M = createGoreMaterials();

    // ---- LAYER 1: Organic Splatter Billboard InstancedMesh (ZERO geometric spheres/cylinders!) ----
    const quad = new THREE.PlaneGeometry(1, 1);
    this.splatPosArr = new Float32Array(MAX_BLOOD * 3);
    this.splatVelArr = new Float32Array(MAX_BLOOD * 3);
    this.splatDataArr = new Float32Array(MAX_BLOOD * 4);
    this.splatPosAttr = new THREE.InstancedBufferAttribute(this.splatPosArr, 3);
    this.splatVelAttr = new THREE.InstancedBufferAttribute(this.splatVelArr, 3);
    this.splatDataAttr = new THREE.InstancedBufferAttribute(this.splatDataArr, 4);
    this.splatPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.splatVelAttr.setUsage(THREE.DynamicDrawUsage);
    this.splatDataAttr.setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute('aPos', this.splatPosAttr);
    quad.setAttribute('aVel', this.splatVelAttr);
    quad.setAttribute('aMeta', this.splatDataAttr);

    const splatMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uAtlas: { value: this.M.splatAtlas },
        uTime: { value: 0 },
      },
      vertexShader: `
        attribute vec3 aPos;
        attribute vec3 aVel;
        attribute vec4 aMeta; // x=size, y=lifeNorm(1->0), z=tile(0..15), w=roll
        varying vec2 vUv;
        varying float vLife;
        varying float vSeed;
        void main() {
          float sz = aMeta.x;
          float life = aMeta.y;
          float tile = aMeta.z;
          float roll = aMeta.w;
          vLife = life;
          vSeed = tile * 1.37 + roll;

          if (life <= 0.001 || sz <= 0.001) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            vUv = vec2(0.0);
            return;
          }

          // Camera-aligned screen-facing liquid splatter stretched organically along projected velocity!
          vec4 mvCenter = viewMatrix * vec4(aPos, 1.0);
          vec3 velView = (viewMatrix * vec4(aVel, 0.0)).xyz;
          vec2 v2 = velView.xy;
          float v2Len = length(v2);

          // Tiles 0..7 are directional torn streaks; tiles 8..15 are chaotic irregular bursts!
          bool isStreak = tile < 7.5;
          vec2 upDir;
          if (isStreak && v2Len > 0.18) {
            upDir = v2 / v2Len;
          } else {
            upDir = vec2(cos(roll), sin(roll));
          }
          vec2 rightDir = vec2(upDir.y, -upDir.x);

          // Organic elongation (never a bloated cylinder — razor-thin torn liquid whips!)
          float stretch = isStreak ? clamp(1.15 + v2Len * 0.24, 1.0, 3.1) : (0.85 + 0.35 * sin(roll * 3.0));
          float grow = 0.65 + (1.0 - life) * 0.72; // spreads slightly in mid-air like real liquid splash!
          float w = sz * grow * (isStreak ? 0.58 : 0.92);
          float h = sz * grow * stretch;

          vec2 local = position.xy;
          mvCenter.xy += rightDir * (local.x * w) + upDir * (local.y * h);
          gl_Position = projectionMatrix * mvCenter;

          // Sub-UV into 4x4 splatter atlas
          float col = mod(floor(tile + 0.5), 4.0);
          float row = floor((floor(tile + 0.5)) / 4.0);
          vUv = (uv + vec2(col, 3.0 - row)) * 0.25;
        }`,
      fragmentShader: `
        uniform sampler2D uAtlas;
        varying vec2 vUv;
        varying float vLife;
        varying float vSeed;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main() {
          vec4 tex = texture2D(uAtlas, vUv);
          if (tex.a < 0.06) discard;
          // Organic liquid tearing/erosion + deep coagulated dark-red internal shading (ZERO flat bright red!)
          float erodeNoise = n(vUv * 54.0 + vec2(vSeed, vSeed * 0.7));
          float clotDetail = n(vUv * 115.0 + vec2(vSeed * 1.9, -vSeed));
          float veinShade = n(vUv * 38.0 - vec2(vSeed * 0.6, vSeed * 1.3));
          float dissolve = smoothstep(0.0, 0.35, vLife);
          float alpha = smoothstep(0.16 + (1.0 - dissolve) * 0.50, 0.76, tex.a * (0.72 + 0.45 * erodeNoise)) * dissolve;
          if (alpha < 0.04) discard;
          float inkBorder = 1.0 - smoothstep(0.18, 0.58, alpha);
          // Multi-layered visceral oxblood palette: pitch-maroon clots -> deep venous red -> dark arterial rim + wet highlight
          vec3 blackClot = vec3(0.025, 0.0008, 0.0025);
          vec3 venous    = vec3(0.16, 0.004, 0.008);
          vec3 darkCrim  = vec3(0.42, 0.012, 0.018);
          float tone = clamp(tex.r * 1.35 * (0.55 + 0.65 * veinShade) - clotDetail * 0.25, 0.0, 1.0);
          vec3 bloodCol = mix(blackClot, mix(venous, darkCrim, smoothstep(0.32, 0.88, tone)), smoothstep(0.12, 0.65, tone));
          // Subtle glistening wet sheen on thick liquid ridges
          float wetSpec = smoothstep(0.80, 0.96, clotDetail * erodeNoise * tex.a);
          bloodCol += vec3(0.42, 0.06, 0.07) * wetSpec;
          vec3 col = mix(bloodCol, vec3(0.010, 0.0, 0.003), clamp(inkBorder * 0.94 + smoothstep(0.76, 0.94, clotDetail) * 0.45, 0.0, 0.96));
          gl_FragColor = vec4(col, clamp(alpha * 1.18, 0.0, 0.98));
        }`,
    });

    this.splatMesh = new THREE.InstancedMesh(quad, splatMat, MAX_BLOOD);
    this.splatMesh.frustumCulled = false;
    this.splatMesh.renderOrder = 3;
    scene.add(this.splatMesh);

    for (let i = 0; i < MAX_BLOOD; i++) {
      this.particles.push({
        pos: new THREE.Vector3(0, -100, 0), vel: new THREE.Vector3(),
        life: 0, max: 1, size: 0.08, stretch: 1, tile: i % 16, roll: 0, spin: 0, turbPhase: 0, splat: false,
      });
      this.splatPosArr[i * 3 + 1] = -100;
      this.splatDataArr[i * 4 + 1] = 0;
    }
    this.splatPosAttr.needsUpdate = true;
    this.splatDataAttr.needsUpdate = true;

    // ---- LAYER 3: Fine Pressurized Arterial Spray Mist ----
    this.mistPosArr = new Float32Array(MAX_MIST * 3);
    for (let i = 0; i < MAX_MIST; i++) {
      this.mistData.push({ pos: new THREE.Vector3(0, -100, 0), vel: new THREE.Vector3(), life: 0, max: 1 });
      this.mistPosArr[i * 3 + 1] = -100;
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(this.mistPosArr, 3));
    this.mistPoints = new THREE.Points(mGeo, new THREE.PointsMaterial({
      map: this.M.mistTex,
      color: 0x520408,
      size: 0.095,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      sizeAttenuation: true,
    }));
    this.mistPoints.frustumCulled = false;
    this.mistPoints.renderOrder = 2;
    scene.add(this.mistPoints);

    // ---- PARRY & STEEL CLASH SPARKS (blazing elongated white-gold steel needles + momentary clash light!) ----
    const sQuad = new THREE.PlaneGeometry(1, 1);
    this.sparkPosArr = new Float32Array(MAX_SPARKS * 3);
    this.sparkVelArr = new Float32Array(MAX_SPARKS * 3);
    this.sparkMetaArr = new Float32Array(MAX_SPARKS * 2);
    this.sparkPosAttr = new THREE.InstancedBufferAttribute(this.sparkPosArr, 3);
    this.sparkVelAttr = new THREE.InstancedBufferAttribute(this.sparkVelArr, 3);
    this.sparkMetaAttr = new THREE.InstancedBufferAttribute(this.sparkMetaArr, 2);
    this.sparkPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkVelAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkMetaAttr.setUsage(THREE.DynamicDrawUsage);
    sQuad.setAttribute('aPos', this.sparkPosAttr);
    sQuad.setAttribute('aVel', this.sparkVelAttr);
    sQuad.setAttribute('aMeta', this.sparkMetaAttr);

    const sparkMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aPos; attribute vec3 aVel; attribute vec2 aMeta;
        varying vec2 vUv; varying float vLife; varying float vHot;
        void main() {
          vUv = uv; vLife = aMeta.x; vHot = aMeta.y;
          if (vLife <= 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec4 mv = viewMatrix * vec4(aPos, 1.0);
          vec2 v2 = (viewMatrix * vec4(aVel, 0.0)).xy;
          float vLen = length(v2);
          vec2 upD = vLen > 0.05 ? v2 / vLen : vec2(0.0, 1.0);
          vec2 rD = vec2(upD.y, -upD.x);
          float w = 0.011 + 0.012 * vHot;
          float h = clamp(0.08 + vLen * 0.052, 0.08, 0.58) * (0.4 + 0.6 * vLife);
          mv.xy += rD * (position.x * w) + upD * (position.y * h);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec2 vUv; varying float vLife; varying float vHot;
        void main() {
          float dx = abs(vUv.x - 0.5) * 2.0;
          float dy = abs(vUv.y - 0.5) * 2.0;
          float core = (1.0 - smoothstep(0.0, 0.95, dx)) * (1.0 - smoothstep(0.0, 0.98, dy));
          if (core < 0.04) discard;
          vec3 gold = mix(vec3(1.0, 0.42, 0.06), vec3(1.0, 0.96, 0.78), clamp(core * 1.4 + vHot * 0.4, 0.0, 1.0));
          // Parry sparks flash blazing white-gold with crisp cyan-steel edge!
          vec3 col = mix(gold, vec3(0.95, 0.98, 1.0), vHot * core * 0.65);
          gl_FragColor = vec4(col * 2.4, core * vLife);
        }`,
    });
    this.sparkMesh = new THREE.InstancedMesh(sQuad, sparkMat, MAX_SPARKS);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 6;
    scene.add(this.sparkMesh);
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({ pos: new THREE.Vector3(0, -100, 0), vel: new THREE.Vector3(), life: 0, max: 1, hot: 1 });
      this.sparkPosArr[i * 3 + 1] = -100;
    }

    this.clashLight = new THREE.PointLight(0xffcb78, 0, 10, 2.0);
    this.clashLight.visible = false;
    scene.add(this.clashLight);
  }

  /** Blazing Parry / Steel Block Sparks Burst + Cross-Star Metallic Shockwave Flash + Momentary Steel Flash Light! */
  spawnParrySparks(origin: THREE.Vector3, normal: THREE.Vector3, isParry: boolean) {
    const n = normal.lengthSq() > 0.001 ? normal.clone().normalize() : new THREE.Vector3(0, 0.3, 1);
    const count = isParry ? 95 : 42;
    for (let k = 0; k < count; k++) {
      const s = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      s.pos.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08));
      const spd = (isParry ? 4.5 + Math.random() * 10.5 : 2.5 + Math.random() * 6.5);
      // Wide fiery radial spray bursting across the blade tangent plane + outward along normal
      s.vel.set((Math.random() - 0.5) * 2.4, (Math.random() - 0.25) * 2.1, (Math.random() - 0.5) * 2.4)
        .addScaledVector(n, isParry ? 0.55 : 0.95)
        .normalize().multiplyScalar(spd);
      s.life = s.max = (isParry ? 0.28 + Math.random() * 0.42 : 0.18 + Math.random() * 0.26);
      s.hot = isParry ? (0.65 + Math.random() * 0.35) : (0.15 + Math.random() * 0.35);
    }

    // Blazing cross-star anime/cinema steel-clash flash + expanding shockwave ring!
    const flashMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uProg: { value: 0 }, uParry: { value: isParry ? 1.0 : 0.0 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          // Screen-facing billboard at clash center
          vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sc = length(vec3(modelMatrix[0][0], modelMatrix[0][1], modelMatrix[0][2]));
          mv.xy += position.xy * sc;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uProg; uniform float uParry; varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5;
          float d = length(p);
          float fade = 1.0 - smoothstep(0.2, 1.0, uProg);
          // Razor-sharp 4-point cross-star steel glint
          float starH = exp(-abs(p.y) * 34.0) * exp(-abs(p.x) * 4.5);
          float starV = exp(-abs(p.x) * 34.0) * exp(-abs(p.y) * 4.5);
          float diag1 = exp(-abs(p.x + p.y) * 38.0) * exp(-abs(p.x - p.y) * 8.0) * 0.6;
          float diag2 = exp(-abs(p.x - p.y) * 38.0) * exp(-abs(p.x + p.y) * 8.0) * 0.6;
          float core = exp(-d * 10.5);
          // Expanding metallic parry shockwave ring
          float ringR = 0.06 + uProg * 0.42;
          float ring = exp(-abs(d - ringR) * 38.0) * uParry * (1.0 - uProg);
          float glow = (starH + starV + diag1 + diag2) * (1.0 - uProg * 0.8) + core * 1.4 + ring * 1.1;
          if (glow * fade < 0.03) discard;
          vec3 col = mix(vec3(1.0, 0.58, 0.14), vec3(1.0, 0.97, 0.88), clamp(core + starH + starV, 0.0, 1.0));
          col = mix(col, vec3(0.75, 0.94, 1.0), ring * 0.65);
          gl_FragColor = vec4(col * 2.2, clamp(glow * fade, 0.0, 1.0));
        }`,
    });
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flashMat);
    flash.position.copy(origin);
    flash.scale.setScalar(isParry ? 1.75 : 0.95);
    flash.renderOrder = 7;
    this.scene.add(flash);
    const dur = isParry ? 0.24 : 0.14;
    this.clashFlashes.push({ mesh: flash, mat: flashMat, life: dur, max: dur, maxScale: isParry ? 2.2 : 1.15 });

    // Momentary intense golden-white clash light illuminating both fighters & wet mud!
    this.clashLight.position.copy(origin);
    this.clashLight.intensity = isParry ? 24 : 11;
    this.clashLight.color.setHex(isParry ? 0xffe29a : 0xffaa44);
    this.clashLight.visible = true;
    this.clashLightLife = isParry ? 0.18 : 0.10;
  }

  /**
   * Sculpted 3D Whipping Curved Liquid Blood Ribbons / Arterial Tendrils!
   * Directly inspired by chaotic whipping ink-crimson liquid arcs — tears apart organically in slow-mo!
   */
  spawnBloodWhips(origin: THREE.Vector3, dir: THREE.Vector3, count = 6, power = 1.2) {
    const baseDir = dir.lengthSq() > 0.001 ? dir.clone().normalize() : new THREE.Vector3(1, 0.25, 0);
    const sideA = new THREE.Vector3().crossVectors(baseDir, new THREE.Vector3(0, 1, 0));
    if (sideA.lengthSq() < 0.01) sideA.set(1, 0, 0);
    sideA.normalize();
    const sideB = new THREE.Vector3().crossVectors(baseDir, sideA).normalize();

    for (let w = 0; w < count; w++) {
      // Chaotic random spray cone + swirling whip curl in 3D space
      const spreadA = (Math.random() - 0.5) * 1.95;
      const spreadB = (Math.random() - 0.5) * 1.65;
      const launchDir = baseDir.clone()
        .addScaledVector(sideA, spreadA)
        .addScaledVector(sideB, spreadB + 0.25)
        .normalize();
      const perp = new THREE.Vector3().crossVectors(launchDir, sideB).normalize();
      if (perp.lengthSq() < 0.01) perp.set(0, 1, 0);
      const perp2 = new THREE.Vector3().crossVectors(launchDir, perp).normalize();

      const len = (0.55 + Math.random() * 1.25) * power;
      const curlSign = Math.random() < 0.5 ? 1 : -1;
      const curlAmt = (0.28 + Math.random() * 0.65) * curlSign * len;
      const arcDrop = (0.18 + Math.random() * 0.45) * len;

      const pts: THREE.Vector3[] = [];
      const segs = 18;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const p = launchDir.clone().multiplyScalar(t * len);
        // Whipping spiral curl + natural gravity arc
        p.addScaledVector(perp, Math.sin(t * Math.PI * 1.35) * curlAmt * t);
        p.addScaledVector(perp2, (Math.cos(t * Math.PI * 1.1) - 1) * curlAmt * 0.42);
        p.y -= t * t * arcDrop;
        pts.push(p);
      }

      // Build twisted tapered flat liquid ribbon mesh along the curve (ZERO cylinder/tube!)
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const baseWidth = (0.028 + Math.random() * 0.072) * Math.min(1.45, 0.75 + power * 0.4);
      const twistTotal = (Math.random() - 0.5) * 3.8;
      const tangent = new THREE.Vector3();
      const binorm = new THREE.Vector3();
      const alt = new THREE.Vector3();

      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const p = pts[i];
        if (i < segs) tangent.subVectors(pts[i + 1], p).normalize();
        else tangent.subVectors(p, pts[i - 1]).normalize();

        binorm.crossVectors(tangent, sideB);
        if (binorm.lengthSq() < 0.01) binorm.crossVectors(tangent, sideA);
        binorm.normalize();
        alt.crossVectors(tangent, binorm).normalize();

        const tw = t * twistTotal;
        const rx = binorm.x * Math.cos(tw) + alt.x * Math.sin(tw);
        const ry = binorm.y * Math.cos(tw) + alt.y * Math.sin(tw);
        const rz = binorm.z * Math.cos(tw) + alt.z * Math.sin(tw);

        // Razor-sharp liquid taper (thin root -> whipping mid-blade -> needle-sharp shattered tip!)
        const width = baseWidth * Math.pow(Math.sin(t * Math.PI), 0.72) * (1.15 - t * 0.55);
        positions.push(p.x - rx * width, p.y - ry * width, p.z - rz * width);
        positions.push(p.x + rx * width, p.y + ry * width, p.z + rz * width);
        uvs.push(t, 0, t, 1);

        if (i < segs) {
          const b = i * 2;
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);

      const seed = Math.random() * 50.0;
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uProg: { value: 0 },
          uSeed: { value: seed },
        },
        vertexShader: `
          uniform float uProg;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            // Smooth liquid whip expansion outward from wound!
            vec3 p = position * (0.45 + 0.85 * pow(max(0.0001, uProg), 0.55));
            p.y -= uProg * uProg * 0.28 * uv.x;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `
          uniform float uProg;
          uniform float uSeed;
          varying vec2 vUv;
          float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
            return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
          float fbm(vec2 p){ float v=0.0, a=0.55; for(int i=0;i<3;i++){ v+=a*n(p); p*=2.15; a*=0.5; } return v; }
          void main() {
            // Sweeping liquid growth head -> tail + chaotic ragged FBM edge tearing!
            float head = smoothstep(uProg * 1.45 + 0.08, uProg * 1.45 - 0.16, vUv.x);
            float tail = smoothstep(uProg * 1.15 - 0.58, uProg * 1.15 - 0.18, vUv.x);
            float edgeDist = 1.0 - abs(vUv.y * 2.0 - 1.0);
            float tear = fbm(vec2(vUv.x * 11.0 - uProg * 2.5 + uSeed, vUv.y * 5.0 + uSeed));
            float fineDrops = n(vec2(vUv.x * 28.0 + uSeed, vUv.y * 14.0));
            // Break apart into jagged ink-crimson droplets as whip ages!
            float erode = uProg * 0.62;
            // Bold pitch-black sumi-e ink outline framing blazing arterial crimson inner ribbon!
            float fillMask = smoothstep(0.22 + erode, 0.58 + erode * 0.5, edgeDist * (0.55 + 0.95 * tear) + fineDrops * 0.22);
            float a = head * tail * fillMask * (1.0 - smoothstep(0.70, 1.0, uProg));
            if (a < 0.05) discard;

            float inkOutline = 1.0 - smoothstep(0.16, 0.54, fillMask);
            float inkSlash = smoothstep(0.70, 0.90, tear) * (1.0 - edgeDist * 0.35);
            // Rich layered dark-arterial viscous blood detail: deep coagulated clots + dark maroon veins + wet glossy ridge (ZERO flat red!)
            float veinFlow = fbm(vec2(vUv.x * 24.0 - uProg * 4.2 + uSeed, vUv.y * 10.5 + tear * 1.8));
            float clots = smoothstep(0.56, 0.86, n(vec2(vUv.x * 36.0 + uSeed, vUv.y * 18.0 - uSeed)));
            float centerThick = smoothstep(0.18, 0.88, edgeDist);
            vec3 inkBlack  = vec3(0.012, 0.0, 0.003);
            vec3 darkClot  = vec3(0.048, 0.001, 0.004);
            vec3 deepVen   = vec3(0.19, 0.004, 0.009);
            vec3 darkArt   = vec3(0.42, 0.012, 0.019);
            vec3 innerCol  = mix(deepVen, darkArt, smoothstep(0.28, 0.84, veinFlow * (0.45 + 0.55 * centerThick)));
            // Dark coagulated core streaks & thick shadow pockets inside the liquid ribbon
            innerCol = mix(innerCol, darkClot, clamp(clots * 0.78 + (1.0 - veinFlow) * 0.42, 0.0, 0.85));
            // Crisp wet glossy liquid specular filament catching the sky/moonlight along the curve!
            float wetRidge = smoothstep(0.78, 0.95, centerThick * fineDrops * (1.0 - clots * 0.5));
            innerCol += vec3(0.54, 0.07, 0.09) * wetRidge * 0.82;
            vec3 col = mix(innerCol, inkBlack, clamp(inkOutline * 0.96 + inkSlash * 0.82, 0.0, 0.98));
            gl_FragColor = vec4(col, clamp(a * 1.24, 0.0, 0.98));
          }`,
      });

      const mesh = new THREE.Mesh(geo, mat);
      geo.computeBoundingSphere();
      mesh.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.09, (Math.random() - 0.5) * 0.09, (Math.random() - 0.5) * 0.09));
      mesh.renderOrder = 4;
      mesh.frustumCulled = true;
      this.scene.add(mesh);

      const dur = 0.34 + Math.random() * 0.34;
      this.whips.push({
        mesh, mat, life: dur, max: dur, baseScale: 1,
        spinAxis: launchDir, spinRate: (Math.random() - 0.5) * 2.4,
      });
    }
  }

  /** Violent chaotic directional liquid blood burst (organic splatters + whipping tendrils + pressurized mist!) */
  spawnBloodSpray(origin: THREE.Vector3, dir: THREE.Vector3, count = 68, power = 1.15) {
    const baseDir = dir.lengthSq() > 0.001 ? dir.clone().normalize() : new THREE.Vector3(0, 0.5, 1);

    // 1. Chaotic whipping 3D liquid blood ribbons bursting outward (more on brutal/X-Ray hits!)
    const whipCount = Math.min(14, Math.max(3, Math.round(count / 12)));
    this.spawnBloodWhips(origin, baseDir, whipCount, power);

    // 2. Chaotic irregular liquid splatter billboards flying randomly in wide & tight arterial arcs!
    for (let k = 0; k < count; k++) {
      const p = this.particles[this.pCursor];
      this.pCursor = (this.pCursor + 1) % MAX_BLOOD;
      p.pos.copy(origin).addScaledVector(baseDir, (Math.random() - 0.28) * 0.14);
      p.pos.x += (Math.random() - 0.5) * 0.14;
      p.pos.y += (Math.random() - 0.5) * 0.16;
      p.pos.z += (Math.random() - 0.5) * 0.14;

      // 3 distinct chaotic physical classes: fast whipping streaks, mid tumbling bursts, wild micro-sparks!
      const rollType = Math.random();
      const isStream = rollType < 0.45;
      const isWildBurst = rollType >= 0.45 && rollType < 0.80;
      const spd = (isStream ? 3.0 + Math.random() * 6.4 : isWildBurst ? 1.2 + Math.random() * 4.4 : 0.6 + Math.random() * 2.8) * power;
      const spread = isStream ? 0.52 : (isWildBurst ? 1.35 : 2.10);

      p.vel.copy(baseDir)
        .add(new THREE.Vector3(
          (Math.random() - 0.5) * spread * 2.0,
          (isStream ? 0.25 : 0.10) + (Math.random() - 0.25) * spread * 1.4,
          (Math.random() - 0.5) * spread * 2.0
        ))
        .normalize()
        .multiplyScalar(spd);

      p.life = p.max = 0.42 + Math.random() * 0.78;
      // Truly varied chaotic sizes (tiny 3.5cm specks up to dramatic 20cm torn splashes!)
      p.size = (isStream ? 0.085 + Math.random() * 0.13 : isWildBurst ? 0.055 + Math.random() * 0.14 : 0.032 + Math.random() * 0.065) * Math.min(1.35, 0.78 + power * 0.35);
      p.tile = isStream ? Math.floor(Math.random() * 8) : (8 + Math.floor(Math.random() * 8));
      p.roll = Math.random() * Math.PI * 2;
      p.spin = (Math.random() - 0.5) * 7.5;
      p.turbPhase = Math.random() * Math.PI * 2;
      p.splat = k % 5 === 0;
    }

    // 3. Fine chaotic crimson pressurized mist cloud
    const mistN = Math.min(85, Math.round(count * 0.75));
    for (let m = 0; m < mistN; m++) {
      const mp = this.mistData[this.mistCursor];
      this.mistCursor = (this.mistCursor + 1) % MAX_MIST;
      mp.pos.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.18, (Math.random() - 0.5) * 0.18, (Math.random() - 0.5) * 0.18));
      const ms = (0.8 + Math.random() * 4.5) * power;
      mp.vel.copy(baseDir)
        .add(new THREE.Vector3((Math.random() - 0.5) * 2.2, (Math.random() - 0.25) * 1.6, (Math.random() - 0.5) * 2.2))
        .normalize().multiplyScalar(ms);
      mp.life = mp.max = 0.35 + Math.random() * 0.65;
    }

    this.spawnPuddle(origin.x + baseDir.x * 0.55, origin.z + baseDir.z * 0.55, 0.65 + power * 0.55);
  }

  /** Pulsatile arterial hemorrhage jet from severed stump or deep wound */
  spawnArterialJet(origin: THREE.Vector3, dir: THREE.Vector3, pulse: number) {
    if (pulse > 0.65 && Math.random() < 0.45) {
      this.spawnBloodWhips(origin, dir, 1, 0.55 + pulse * 0.35);
    }
    const n = pulse > 0.5 ? 12 : 5;
    for (let k = 0; k < n; k++) {
      const p = this.particles[this.pCursor];
      this.pCursor = (this.pCursor + 1) % MAX_BLOOD;
      p.pos.copy(origin);
      const spd = (1.3 + pulse * 4.0) * (0.7 + Math.random() * 0.65);
      p.vel.copy(dir).normalize()
        .add(new THREE.Vector3((Math.random() - 0.5) * 0.55, 0.48 + Math.random() * 0.65, (Math.random() - 0.5) * 0.55))
        .normalize().multiplyScalar(spd);
      p.life = p.max = 0.42 + Math.random() * 0.55;
      p.size = 0.045 + Math.random() * 0.095;
      p.tile = Math.random() < 0.65 ? Math.floor(Math.random() * 8) : (8 + Math.floor(Math.random() * 8));
      p.roll = Math.random() * Math.PI * 2;
      p.spin = (Math.random() - 0.5) * 6;
      p.turbPhase = Math.random() * 6.28;
      p.splat = k === 0;
    }
  }

  /** Natural misty air-shear & fine blood-spray shock arc (NO flat red band!) */
  spawnBloodSlashArc(center: THREE.Vector3, dir: THREE.Vector3, scale = 1.0) {
    const geo = new THREE.RingGeometry(0.45 * scale, 1.15 * scale, 28, 1, -Math.PI * 0.38, Math.PI * 0.76);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
      uniforms: { uAlpha: { value: 1.0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uAlpha; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main() {
          float arcFade = pow(max(0.0001, sin(vUv.x * 3.14159)), 1.6);
          float radFade = sin(vUv.y * 3.14159);
          float mist = n(vec2(vUv.x * 16.0, vUv.y * 6.0));
          float droplets = smoothstep(0.55, 0.88, n(vec2(vUv.x * 38.0, vUv.y * 18.0)));
          vec3 airCol = vec3(0.74, 0.82, 0.92);
          vec3 bloodMist = mix(vec3(0.07, 0.002, 0.004), vec3(0.32, 0.008, 0.014), droplets);
          vec3 col = mix(airCol, bloodMist, clamp(droplets * 0.88 + mist * 0.48, 0.0, 1.0));
          float a = arcFade * radFade * (0.12 + 0.36 * droplets + 0.14 * mist) * uAlpha;
          gl_FragColor = vec4(col, a);
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(center);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.lengthSq() > 0.01 ? dir.clone().normalize() : new THREE.Vector3(1, 0, 0));
    mesh.quaternion.copy(q);
    mesh.rotateX((Math.random() - 0.5) * 0.8);
    this.scene.add(mesh);
    this.slashes.push({ mesh, life: 0.24, max: 0.24 });
  }

  /** Soak glossy wet blood puddle directly into the 3D deformed mud (zero flat polygon clipping!) */
  spawnPuddle(x: number, z: number, radius = 0.75) {
    if (this.onPaintBlood) {
      this.onPaintBlood(x, z, radius);
      return;
    }
    const near = this.puddles.find((p) => Math.hypot(p.mesh.position.x - x, p.mesh.position.z - z) < 0.75);
    if (near) {
      near.targetScale = Math.min(2.6, near.targetScale + radius * 0.35);
      return;
    }
    if (this.puddles.length >= MAX_PUDDLES) {
      const old = this.puddles.shift()!;
      this.scene.remove(old.mesh);
      old.mesh.geometry.dispose();
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), this.M.puddle);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, 0.018 + Math.random() * 0.006, z);
    mesh.scale.setScalar(0.15);
    this.scene.add(mesh);
    this.puddles.push({ mesh, targetScale: Math.min(2.2, radius), curScale: 0.15, age: 0 });
  }

  /** Launch a real baked 3D severed limb (or spinning decapitated head pouring blood underneath!) */
  spawnSeveredLimb(
    bakedGeo: THREE.BufferGeometry, bodyMat: THREE.Material, worldCenter: THREE.Vector3,
    cutDir: THREE.Vector3, capRadius: number, attachWeapon?: THREE.Object3D, isHead = false
  ): SeveredPiece {
    const group = new THREE.Group();
    group.position.copy(worldCenter);
    const limbMesh = new THREE.Mesh(bakedGeo, bodyMat);
    limbMesh.castShadow = true; limbMesh.receiveShadow = true;
    group.add(limbMesh);
    const cap = createFleshStumpCap(this.M, capRadius, true);
    if (isHead) cap.position.y = -0.095; // Position bloody neck stump cleanly at the bottom of the severed head!
    group.add(cap);
    if (attachWeapon) {
      attachWeapon.position.set(0, 0, 0);
      group.add(attachWeapon);
    }
    this.scene.add(group);
    const vel = cutDir.clone().normalize().multiplyScalar(2.4 + Math.random() * 2.2);
    vel.y = isHead ? 3.2 : (2.6 + Math.random() * 2.0);
    const angVel = isHead
      ? new THREE.Vector3(12 + Math.random() * 6, 16 + Math.random() * 6, (Math.random() < 0.5 ? 1 : -1) * (10 + Math.random() * 5))
      : new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 14);
    const spurtAng = Math.random() * Math.PI * 2;
    const spurtDir = new THREE.Vector3(Math.cos(spurtAng), 0.42 + Math.random() * 0.35, Math.sin(spurtAng)).normalize();
    const spurtMax = 4.4 + Math.random() * 2.2; // high-pressure arterial spurts decay & stop cleanly after ~4.5-6.5s!
    const piece: SeveredPiece = {
      mesh: group, pos: worldCenter.clone(), vel, angVel, life: 48, bleedT: 0, grounded: false, isHead,
      bodyMat: bodyMat as THREE.MeshStandardMaterial,
      spurtLeft: spurtMax, spurtMax, spurtDir, spurtCd: 0.08,
    };
    this.severed.push(piece);
    return piece;
  }

  update(dt: number) {
    this.simTime += dt;

    // 1. Layer 1: Chaotic organic liquid splatter billboards (turbulent air curl + gravity!)
    let dirty = false;
    for (let i = 0; i < MAX_BLOOD; i++) {
      const p = this.particles[i];
      if (p.life <= 0) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        this.splatDataArr[i * 4 + 1] = 0;
        this.splatPosArr[i * 3 + 1] = -100;
        continue;
      }
      // Chaotic air turbulence + heavy liquid gravity drag
      const curl = this.simTime * 8.5 + p.turbPhase;
      p.vel.x += Math.sin(curl) * 1.45 * dt;
      p.vel.z += Math.cos(curl * 1.23) * 1.45 * dt;
      p.vel.y -= 11.8 * dt;
      p.vel.multiplyScalar(Math.max(0.2, 1 - 0.95 * dt));
      p.pos.addScaledVector(p.vel, dt);
      p.roll += p.spin * dt;

      if (p.pos.y <= 0.025) {
        p.pos.y = 0.025;
        if (p.splat) { this.spawnPuddle(p.pos.x, p.pos.z, 0.30 + p.size * 2.2); p.splat = false; }
        p.life = 0;
        this.splatDataArr[i * 4 + 1] = 0;
        this.splatPosArr[i * 3 + 1] = -100;
        continue;
      }

      const b3 = i * 3;
      const b4 = i * 4;
      this.splatPosArr[b3] = p.pos.x;
      this.splatPosArr[b3 + 1] = p.pos.y;
      this.splatPosArr[b3 + 2] = p.pos.z;
      this.splatVelArr[b3] = p.vel.x;
      this.splatVelArr[b3 + 1] = p.vel.y;
      this.splatVelArr[b3 + 2] = p.vel.z;
      this.splatDataArr[b4] = p.size;
      this.splatDataArr[b4 + 1] = Math.max(0, p.life / p.max);
      this.splatDataArr[b4 + 2] = p.tile;
      this.splatDataArr[b4 + 3] = p.roll;
    }
    if (dirty) {
      this.splatPosAttr.needsUpdate = true;
      this.splatVelAttr.needsUpdate = true;
      this.splatDataAttr.needsUpdate = true;
    }

    // 2. Layer 2: Twisting & tearing 3D Whipping Liquid Blood Ribbons!
    for (let i = this.whips.length - 1; i >= 0; i--) {
      const w = this.whips[i];
      w.life -= dt;
      if (w.life <= 0) {
        this.scene.remove(w.mesh);
        w.mesh.geometry.dispose();
        w.mat.dispose();
        this.whips.splice(i, 1);
      } else {
        const prog = 1 - w.life / w.max;
        w.mat.uniforms.uProg.value = prog;
        w.mesh.rotateOnAxis(w.spinAxis, w.spinRate * dt);
      }
    }

    // 3. Layer 3: Fine chaotic arterial mist particles
    let mDirty = false;
    for (let i = 0; i < MAX_MIST; i++) {
      const m = this.mistData[i];
      if (m.life <= 0) continue;
      mDirty = true;
      m.life -= dt;
      if (m.life <= 0 || m.pos.y <= 0.02) {
        m.life = 0;
        this.mistPosArr[i * 3 + 1] = -100;
        continue;
      }
      m.vel.y -= 5.8 * dt;
      m.vel.multiplyScalar(Math.max(0.2, 1 - 2.4 * dt));
      m.pos.addScaledVector(m.vel, dt);
      this.mistPosArr[i * 3] = m.pos.x;
      this.mistPosArr[i * 3 + 1] = m.pos.y;
      this.mistPosArr[i * 3 + 2] = m.pos.z;
    }
    if (mDirty) (this.mistPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // 4. Expanding glossy blood puddles (fallback when no mud canvas)
    for (const pd of this.puddles) {
      pd.age += dt;
      if (pd.curScale < pd.targetScale) {
        pd.curScale = Math.min(pd.targetScale, pd.curScale + dt * 1.15);
        pd.mesh.scale.setScalar(pd.curScale);
      }
    }

    // 5. Severed 3D limbs physics: exact world-bbox grounding (ZERO floating!) + wet mud soaking + far-spraying arterial spurts that stop over time!
    const tmpNeck = new THREE.Vector3();
    const mudTint = new THREE.Color(0.24, 0.17, 0.13);
    for (let i = this.severed.length - 1; i >= 0; i--) {
      const s = this.severed[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.severed.splice(i, 1);
        continue;
      }
      if (!s.grounded) {
        // Slightly lighter gravity on decapitated head so it arcs cinematically past the camera in slow-mo!
        s.vel.y -= (s.isHead ? 7.6 : 13.8) * dt;
        s.pos.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += s.angVel.x * dt;
        s.mesh.rotation.y += s.angVel.y * dt;
        s.mesh.rotation.z += s.angVel.z * dt;
        s.mesh.position.copy(s.pos);
        s.mesh.updateMatrixWorld(true);

        s.bleedT += dt;
        const interval = s.isHead ? 0.020 : 0.045;
        if (s.bleedT > interval) {
          s.bleedT = 0;
          if (s.isHead) {
            tmpNeck.set(0, -0.10, 0).applyQuaternion(s.mesh.quaternion);
            const spoutPos = s.pos.clone().add(tmpNeck);
            const spoutDir = tmpNeck.clone().normalize().add(new THREE.Vector3(0, -0.55, 0)).normalize();
            this.spawnBloodSpray(spoutPos, spoutDir, 9, 0.72);
          } else {
            this.spawnBloodSpray(s.pos, s.vel.clone().negate(), 5, 0.56);
          }
        }

        // Exact world bounding box lowest vertex check so NO limb ever hovers or floats above the mud!
        this.tmpBox.setFromObject(s.mesh);
        const minY = this.tmpBox.min.y;
        if (minY <= -0.015) {
          s.pos.y += (-0.015 - minY);
          if (Math.abs(s.vel.y) > 1.25) {
            s.vel.y = -s.vel.y * 0.28;
            s.vel.x *= 0.52; s.vel.z *= 0.52;
            s.angVel.multiplyScalar(0.50);
            this.onMudImpact?.(s.pos.x, s.pos.z, 0.24, 7);
            this.spawnBloodSpray(s.pos, new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.8, (Math.random() - 0.5) * 1.4), 16, 0.92);
          } else {
            // Settle firmly INTO the wet mud (flatten tall upright arms/legs onto ground + sink 2.8cm into mud!)
            s.grounded = true;
            const hSpan = this.tmpBox.max.y - this.tmpBox.min.y;
            if (!s.isHead && hSpan > 0.26) {
              s.mesh.rotation.x = Math.PI * 0.5 + (Math.random() - 0.5) * 0.22;
              s.mesh.rotation.z = (Math.random() - 0.5) * 0.28;
            }
            s.mesh.position.copy(s.pos);
            s.mesh.updateMatrixWorld(true);
            this.tmpBox.setFromObject(s.mesh);
            // Drop exact lowest point 2.8cm below Y=0 so the limb rests authentically embedded in soft mud!
            s.pos.y += (-0.028 - this.tmpBox.min.y);
            // Coat the fallen limb in wet dark mud + blood sheen!
            if (s.bodyMat && s.bodyMat.color) {
              s.bodyMat.color.lerp(mudTint, 0.58);
              s.bodyMat.roughness = 0.26;
              s.bodyMat.needsUpdate = true;
            }
            this.onMudImpact?.(s.pos.x, s.pos.z, 0.28, 9);
            this.spawnPuddle(s.pos.x, s.pos.z, 1.15);
          }
          s.mesh.position.copy(s.pos);
        }
      } else if (s.spurtLeft > 0) {
        // GROUNDED ARTERIAL SPURTS: fires pressurized blood FAR outward across the mud, gradually weakening until stopping!
        s.spurtLeft = Math.max(0, s.spurtLeft - dt);
        s.spurtCd -= dt;
        const pressure = s.spurtLeft / s.spurtMax; // 1.0 -> 0.0 over ~5s
        if (s.spurtCd <= 0 && pressure > 0.04) {
          // Heartbeat-like arterial surges slowing down as blood pressure drops!
          s.spurtCd = 0.14 + (1.0 - pressure) * 0.42 + Math.random() * 0.10;
          const jetDir = s.spurtDir.clone();
          jetDir.x += (Math.random() - 0.5) * 0.32;
          jetDir.z += (Math.random() - 0.5) * 0.32;
          jetDir.y = 0.28 + pressure * 0.45;
          jetDir.normalize();
          const spoutP = s.pos.clone(); spoutP.y = Math.max(0.06, spoutP.y + 0.05);
          const jetPower = 0.65 + pressure * 1.45; // launches far outward (3–5m) early, then shortens & stops!
          const count = Math.max(4, Math.round(6 + pressure * 14));
          // High-velocity horizontal-arcing blood particles spraying far onto the mud!
          for (let k = 0; k < count; k++) {
            const p = this.particles[this.pCursor];
            this.pCursor = (this.pCursor + 1) % MAX_BLOOD;
            p.pos.copy(spoutP);
            const spd = (3.4 + Math.random() * 4.8) * jetPower;
            p.vel.copy(jetDir)
              .add(new THREE.Vector3((Math.random() - 0.5) * 0.42, (Math.random() - 0.25) * 0.32, (Math.random() - 0.5) * 0.42))
              .normalize().multiplyScalar(spd);
            p.life = p.max = 0.45 + Math.random() * 0.65;
            p.size = (0.048 + Math.random() * 0.095) * (0.65 + pressure * 0.5);
            p.tile = Math.random() < 0.72 ? Math.floor(Math.random() * 8) : (8 + Math.floor(Math.random() * 8));
            p.roll = Math.random() * Math.PI * 2;
            p.spin = (Math.random() - 0.5) * 7.0;
            p.turbPhase = Math.random() * 6.28;
            p.splat = k % 3 === 0;
          }
          if (pressure > 0.48 && Math.random() < 0.65) {
            this.spawnBloodWhips(spoutP, jetDir, 1, 0.72 * jetPower);
          }
          this.spawnPuddle(s.pos.x + jetDir.x * (0.5 + pressure * 1.6), s.pos.z + jetDir.z * (0.5 + pressure * 1.6), 0.45 + pressure * 0.55);
        }
      }
    }

    // 6. Parry & Steel Clash Sparks (bouncing molten streaks + cross-star flash + momentary light!)
    let spDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = this.sparks[i];
      if (s.life <= 0) continue;
      spDirty = true;
      s.life -= dt;
      if (s.life <= 0) {
        this.sparkMetaArr[i * 2] = 0;
        this.sparkPosArr[i * 3 + 1] = -100;
        continue;
      }
      s.vel.y -= 14.5 * dt;
      s.vel.multiplyScalar(Math.max(0.2, 1 - 1.1 * dt));
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y <= 0.02) {
        s.pos.y = 0.02;
        s.vel.y = Math.abs(s.vel.y) * 0.42;
        s.vel.x *= 0.72; s.vel.z *= 0.72;
      }
      this.sparkPosArr[i * 3] = s.pos.x; this.sparkPosArr[i * 3 + 1] = s.pos.y; this.sparkPosArr[i * 3 + 2] = s.pos.z;
      this.sparkVelArr[i * 3] = s.vel.x; this.sparkVelArr[i * 3 + 1] = s.vel.y; this.sparkVelArr[i * 3 + 2] = s.vel.z;
      this.sparkMetaArr[i * 2] = Math.max(0, s.life / s.max);
      this.sparkMetaArr[i * 2 + 1] = s.hot;
    }
    if (spDirty) {
      this.sparkPosAttr.needsUpdate = true;
      this.sparkVelAttr.needsUpdate = true;
      this.sparkMetaAttr.needsUpdate = true;
    }
    for (let i = this.clashFlashes.length - 1; i >= 0; i--) {
      const cf = this.clashFlashes[i];
      cf.life -= dt;
      if (cf.life <= 0) {
        this.scene.remove(cf.mesh); cf.mesh.geometry.dispose(); cf.mat.dispose();
        this.clashFlashes.splice(i, 1);
      } else {
        const prog = 1 - cf.life / cf.max;
        cf.mat.uniforms.uProg.value = prog;
        cf.mesh.scale.setScalar(cf.maxScale * (0.65 + 0.55 * prog));
      }
    }
    if (this.clashLightLife > 0) {
      this.clashLightLife = Math.max(0, this.clashLightLife - dt);
      this.clashLight.intensity *= Math.max(0, this.clashLightLife / 0.16);
      if (this.clashLightLife <= 0) this.clashLight.visible = false;
    }

    // 7. Slash blood arcs
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const sl = this.slashes[i];
      sl.life -= dt;
      const mat = sl.mesh.material as THREE.ShaderMaterial;
      if (sl.life <= 0) {
        this.scene.remove(sl.mesh); sl.mesh.geometry.dispose(); mat.dispose();
        this.slashes.splice(i, 1);
      } else {
        const f = sl.life / sl.max;
        mat.uniforms.uAlpha.value = f;
        sl.mesh.scale.setScalar(1 + (1 - f) * 0.55);
      }
    }
  }

  /** Frustum cull severed 3D limbs so off-screen gore pieces cost ZERO GPU draw calls! */
  cullWithFrustum(frustum: THREE.Frustum) {
    const sph = new THREE.Sphere();
    for (const s of this.severed) {
      sph.set(s.pos, 0.65);
      s.mesh.visible = frustum.intersectsSphere(sph);
    }
  }

  clear() {
    for (const s of this.severed) this.scene.remove(s.mesh);
    this.severed.length = 0;
    for (const w of this.whips) { this.scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mat.dispose(); }
    this.whips.length = 0;
    for (const p of this.puddles) { this.scene.remove(p.mesh); p.mesh.geometry.dispose(); }
    this.puddles.length = 0;
    for (const sl of this.slashes) { this.scene.remove(sl.mesh); sl.mesh.geometry.dispose(); (sl.mesh.material as THREE.Material).dispose(); }
    this.slashes.length = 0;
    for (let i = 0; i < MAX_BLOOD; i++) {
      this.particles[i].life = 0;
      this.splatDataArr[i * 4 + 1] = 0;
      this.splatPosArr[i * 3 + 1] = -100;
    }
    this.splatDataAttr.needsUpdate = true;
    this.splatPosAttr.needsUpdate = true;
    for (let i = 0; i < MAX_MIST; i++) {
      this.mistData[i].life = 0;
      this.mistPosArr[i * 3 + 1] = -100;
    }
    (this.mistPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
