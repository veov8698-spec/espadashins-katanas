import * as THREE from 'three';
import { Assets } from './assets';

const MUD_ARENA = 36; // Playable 36x36m dynamic high-res fluid mud zone (characters stay within R=16.5m)
const MUD_RES = 1024; // 3.5 cm/pixel -> crisp anatomical heel/arch/toe footprints!
const MAX_SPLASH = 520;
const RAIN_COUNT = 3200;
const RAIN_SPLASH_COUNT = 180;
const EMBER_COUNT = 220;

// Seeded deterministic PRNG so every tree is genuinely distinct & art-directed
function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface WindState {
  x: number; z: number; strength: number; rainIntensity: number;
}

export interface RockCollider {
  x: number; z: number; r: number;
}

/** Fast zero-dependency BufferGeometry merger for batching static tree/rock archetypes into single draw calls */
function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalV = 0;
  let totalI = 0;
  for (const g of geos) {
    totalV += g.attributes.position.count;
    totalI += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalV * 3);
  const nor = new Float32Array(totalV * 3);
  const uv = new Float32Array(totalV * 2);
  const idx = totalV > 65535 ? new Uint32Array(totalI) : new Uint16Array(totalI);
  let vOff = 0, iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const u = g.attributes.uv as THREE.BufferAttribute | undefined;
    pos.set(p.array as Float32Array, vOff * 3);
    if (n) nor.set(n.array as Float32Array, vOff * 3);
    if (u) uv.set(u.array as Float32Array, vOff * 2);
    if (g.index) {
      const a = g.index.array;
      for (let i = 0; i < a.length; i++) idx[iOff + i] = a[i] + vOff;
      iOff += a.length;
    } else {
      for (let i = 0; i < p.count; i++) idx[iOff + i] = i + vOff;
      iOff += p.count;
    }
    vOff += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

export class Environment {
  sun!: THREE.DirectionalLight;
  hemiLight!: THREE.HemisphereLight;
  rimLight!: THREE.DirectionalLight;
  wind: WindState = { x: 1.4, z: 0.7, strength: 1.0, rainIntensity: 0.85 };
  rockColliders: RockCollider[] = [];

  // Dynamic Weather Cycle (0 = rainy overcast storm -> 1 = breaking golden sun + moving cloud shadows + god rays!)
  sunDir = new THREE.Vector3(-0.42, 0.34, 0.84).normalize();
  sunFactor = 0; // 0..1 smoothly animated over time (or toggled via 'T')
  private weatherTime = 0;
  private weatherOverride: number | null = null;
  private fogObj!: THREE.FogExp2;
  private bgColor = new THREE.Color(0x36404a);
  private outerCloudUniforms = { uTime: { value: 0 }, uSun: { value: 0 } };

  // Spatial 8-Sector Frustum Culling ("renderizar apenas o que vê" -> cuts 70% of forest/rocks/grass off-screen!)
  private sectors: { group: THREE.Group; sphere: THREE.Sphere }[] = [];
  private frustum = new THREE.Frustum();
  private projScreenMat = new THREE.Matrix4();
  private mistMesh!: THREE.InstancedMesh;
  private mistData: { x: number; y: number; z: number; sx: number; sy: number; phase: number; spd: number }[] = [];
  private mistDummy = new THREE.Object3D();

  // High-resolution 4-channel fluid mud DataTexture (1024x1024 -> 3.5cm/px over 36x36m playable arena!)
  // R = carved footprint depth (monotone squash, never erased by adjacent rims!)
  // G = displaced wet mud lip outside sole (flattened if stepped on!)
  // B = soaked arterial blood pools (never erased by footsteps!)
  // A = standing rainwater puddles & wet sheen
  private renderer: THREE.WebGLRenderer;
  private mudData: Uint8Array;
  private mudTex: THREE.DataTexture;
  private dirtyMinX = MUD_RES;
  private dirtyMinY = MUD_RES;
  private dirtyMaxX = -1;
  private dirtyMaxY = -1;
  private activeMinX = MUD_RES;
  private activeMinY = MUD_RES;
  private activeMaxX = -1;
  private activeMaxY = -1;
  private mudUniforms = {
    uMudMap: { value: null as unknown as THREE.Texture },
    uTime: { value: 0 },
    uMudSize: { value: MUD_ARENA },
    uRain: { value: 0.85 },
    uSun: { value: 0 },
  };
  private relaxAccum = 0;

  // Mud splash droplets when fighters walk/run/dodge
  private mudSplashMesh: THREE.InstancedMesh;
  private splashes: { pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number; sz: number }[] = [];
  private splashCursor = 0;
  private dummy = new THREE.Object3D();

  // Dynamic multi-layer rain streaks + ground impact splashes
  private rainLines!: THREE.LineSegments;
  private rainPos!: Float32Array;
  private rainData: { x: number; y: number; z: number; spd: number; len: number; driftX: number; driftZ: number }[] = [];
  private rainSplashes!: THREE.Points;
  private rainSplashData: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }[] = [];

  // Torches mounted on forest tree trunks (frustum-culled PointLights!)
  private torchLights: { group: THREE.Group; light: THREE.PointLight; pos: THREE.Vector3; baseInt: number; phase: number; flame: THREE.Mesh }[] = [];
  private embers!: THREE.Points;
  private emberData: { base: THREE.Vector3; pos: THREE.Vector3; life: number; max: number; spd: number }[] = [];
  private toriiGroup!: THREE.Group;
  private toriiSphere = new THREE.Sphere(new THREE.Vector3(0, 3.2, 18.8), 6.2);

  // Animated grass shader uniforms
  private grassUniforms = {
    uTime: { value: 0 },
    uWind: { value: new THREE.Vector2(1.4, 0.7) },
    uPlayerPos: { value: new THREE.Vector3() },
  };
  private cloudDome!: THREE.Mesh;

  constructor(public scene: THREE.Scene, renderer: THREE.WebGLRenderer, public A: Assets) {
    this.renderer = renderer;

    // 1. High-Res 4-Channel Non-Destructive Fluid Mud DataTexture (1024x1024, 3.5cm/px)
    this.mudData = new Uint8Array(MUD_RES * MUD_RES * 4);
    for (let i = 0; i < MUD_RES * MUD_RES; i++) {
      this.mudData[i * 4 + 3] = 88; // globally damp rain-soaked mud base in A channel
    }
    // Natural standing rainwater puddles painted ONLY into A channel (never erased by footsteps!)
    const rngP = mulberry32(42);
    for (let i = 0; i < 32; i++) {
      const cx = rngP() * MUD_RES;
      const cy = rngP() * MUD_RES;
      const rx = 24 + rngP() * 64;
      const ry = 20 + rngP() * 58;
      const ang = rngP() * Math.PI;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const pad = Math.ceil(Math.max(rx, ry)) + 2;
      const x0 = Math.max(0, Math.floor(cx - pad));
      const x1 = Math.min(MUD_RES - 1, Math.ceil(cx + pad));
      const y0 = Math.max(0, Math.floor(cy - pad));
      const y1 = Math.min(MUD_RES - 1, Math.ceil(cy + pad));
      for (let py = y0; py <= y1; py++) {
        const dy = py - cy;
        for (let px = x0; px <= x1; px++) {
          const dx = px - cx;
          const lx = (dx * ca + dy * sa) / rx;
          const lz = (-dx * sa + dy * ca) / ry;
          const d = Math.hypot(lx, lz);
          if (d >= 1) continue;
          const t = (1 - d) * (1 - d);
          const idx = (py * MUD_RES + px) * 4 + 3;
          this.mudData[idx] = Math.min(250, Math.max(this.mudData[idx], Math.round(88 + t * 158)));
        }
      }
    }
    this.mudTex = new THREE.DataTexture(this.mudData, MUD_RES, MUD_RES, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.mudTex.flipY = false; // Pixel Y maps directly to world +Z
    this.mudTex.generateMipmaps = false;
    this.mudTex.minFilter = THREE.LinearFilter;
    this.mudTex.magFilter = THREE.LinearFilter;
    this.mudTex.wrapS = this.mudTex.wrapT = THREE.ClampToEdgeWrapping;
    this.mudTex.needsUpdate = true;
    this.renderer.initTexture(this.mudTex);
    this.mudUniforms.uMudMap.value = this.mudTex;

    // 2. Sky + Realistic PMREM IBL Environment (reflects softly in wet mud & steel!)
    this.buildSkyAndLighting(renderer);

    // 3. Fluid Mud Ground
    this.buildMudGround();

    // 4. Mud Splash Clods (viscous mud chunks flinging UPWARD into the air as feet stomp & slide!)
    const splashMat = new THREE.MeshPhysicalMaterial({
      color: 0x261a11, roughness: 0.14, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.08,
    });
    this.mudSplashMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.032, 0), splashMat, MAX_SPLASH);
    this.mudSplashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mudSplashMesh.frustumCulled = false;
    scene.add(this.mudSplashMesh);
    for (let i = 0; i < MAX_SPLASH; i++) {
      this.splashes.push({ pos: new THREE.Vector3(0, -50, 0), vel: new THREE.Vector3(), life: 0, max: 1, sz: 1 });
      this.dummy.position.set(0, -50, 0); this.dummy.scale.setScalar(0.001); this.dummy.updateMatrix();
      this.mudSplashMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mudSplashMesh.instanceMatrix.needsUpdate = true;

    // 5. Dense Darkening Forest (360+ trees in 8 frustum-culled spatial sectors!), Mossy Rocks, Grass, Mist & Torches
    this.buildForestRocksAndGrass();
    this.buildToriiGate();
    this.buildGroundMist();

    // 6. Dynamic Rain System
    this.buildRain();
  }

  private buildSkyAndLighting(renderer: THREE.WebGLRenderer) {
    const s = this.scene;

    // Build realistic overcast stormy-day equirectangular sky texture for authentic wet mud & steel reflections!
    const envCv = document.createElement('canvas'); envCv.width = 512; envCv.height = 256;
    const eg = envCv.getContext('2d')!;
    const egr = eg.createLinearGradient(0, 0, 0, 256);
    egr.addColorStop(0.0, '#4a5564');   // moody storm-cloud zenith
    egr.addColorStop(0.28, '#7a8796');  // diffused bright overcast clouds
    egr.addColorStop(0.49, '#8c97a3');  // misty grey horizon
    egr.addColorStop(0.53, '#332c25');  // dark forest & mud bounce
    egr.addColorStop(1.0, '#1f1812');
    eg.fillStyle = egr; eg.fillRect(0, 0, 512, 256);
    // Soft diffused sun glow behind storm clouds
    const sg = eg.createRadialGradient(140, 68, 6, 140, 68, 90);
    sg.addColorStop(0, 'rgba(235, 242, 250, 0.85)');
    sg.addColorStop(1, 'rgba(140, 152, 165, 0)');
    eg.fillStyle = sg; eg.fillRect(0, 0, 512, 256);
    const overcastEnvTex = new THREE.CanvasTexture(envCv);
    overcastEnvTex.mapping = THREE.EquirectangularReflectionMapping;
    overcastEnvTex.colorSpace = THREE.SRGBColorSpace;

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(overcastEnvTex);
    s.environment = envRT.texture;
    s.environmentIntensity = 0.88;
    pmrem.dispose();

    s.background = this.bgColor;
    // Soft, gentle atmospheric forest mist (transitions smoothly between rainy mist & golden sunlit haze!)
    this.fogObj = new THREE.FogExp2(0x36404a, 0.022);
    s.fog = this.fogObj;

    // Dynamic Weather Sky Dome: seamlessly shifts from overcast rain clouds -> sunlit parted clouds + golden sun corona!
    const skyGeo = new THREE.SphereGeometry(148, 48, 32);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, fog: false, depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSunFactor: { value: 0 },
        uSunDir: { value: this.sunDir.clone() },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime;
        uniform float uSunFactor;
        uniform vec3 uSunDir;
        varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float v=0.0, a=0.52; for(int i=0;i<5;i++){ v+=a*n(p); p*=2.04; a*=0.5; } return v; }
        void main() {
          vec3 dir = normalize(vDir);
          float y = clamp(dir.y, 0.0, 1.0);

          // Sky base transitions smoothly from moody storm-grey -> golden-hour sunlit azure sky!
          vec3 stormZen = vec3(0.20, 0.25, 0.31);
          vec3 stormHor = vec3(0.38, 0.43, 0.49);
          vec3 sunZen   = vec3(0.18, 0.36, 0.58);
          vec3 sunHor   = vec3(0.76, 0.72, 0.64);
          vec3 zenith  = mix(stormZen, sunZen, uSunFactor);
          vec3 horizon = mix(stormHor, sunHor, uSunFactor);
          vec3 baseSky = mix(horizon, zenith, pow(max(0.0001, y), 0.62));

          // Drifting storm clouds part cleanly into dramatic sunlit silver-gold broken cumulus!
          vec2 uv1 = dir.xz / (y + 0.24) * 1.15 + vec2(uTime * 0.018, uTime * 0.010);
          vec2 uv2 = dir.xz / (y + 0.34) * 2.10 + vec2(uTime * 0.028, -uTime * 0.012);
          float c1 = fbm(uv1);
          float c2 = fbm(uv2);
          float rawCloud = clamp(c1 * 0.68 + c2 * 0.42, 0.0, 1.0);
          // Cloud coverage opens up as sun emerges (full overcast in rain -> patchy dramatic clouds in sun!)
          float cloudCov = mix(0.92, 0.54, uSunFactor);
          float cloudAlpha = smoothstep(mix(0.18, 0.46, uSunFactor), 0.84, rawCloud) * smoothstep(0.04, 0.26, y) * cloudCov;

          float sDot = max(0.0001, dot(dir, normalize(uSunDir)));
          float sunHalo = pow(sDot, 6.0) * 0.48 + pow(sDot, 36.0) * 0.75;
          float sunDisc = smoothstep(0.9965, 0.9993, sDot) * uSunFactor;

          vec3 darkCloud = mix(vec3(0.14, 0.17, 0.21), vec3(0.32, 0.36, 0.42), uSunFactor);
          vec3 brightEdge = mix(vec3(0.58, 0.63, 0.68), vec3(1.0, 0.94, 0.82), uSunFactor);
          vec3 cloudCol = mix(darkCloud, brightEdge, smoothstep(0.30, 0.82, rawCloud));
          // Silver-gold cloud rim scattering when sunlight shines behind cloud edges!
          cloudCol += vec3(1.0, 0.86, 0.62) * pow(sDot, 8.0) * (0.25 + 0.85 * uSunFactor) * (1.0 - rawCloud * 0.45);

          // Atmospheric Mie golden sun glow + blazing sun disc!
          vec3 skyLit = baseSky + vec3(1.0, 0.82, 0.52) * sunHalo * (0.22 + 0.95 * uSunFactor);
          skyLit += vec3(1.8, 1.55, 1.15) * sunDisc * (1.0 - cloudAlpha * 0.65);

          vec3 col = mix(skyLit, cloudCol, cloudAlpha);
          vec3 forestMist = mix(vec3(0.14, 0.17, 0.21), vec3(0.38, 0.41, 0.42), uSunFactor);
          col = mix(forestMist, col, smoothstep(0.02, 0.20, y));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.cloudDome = new THREE.Mesh(skyGeo, skyMat);
    s.add(this.cloudDome);

    // Dynamic Daylight Rig (smoothly transitions from cool overcast rain -> warm golden sun casting long shadows!)
    this.hemiLight = new THREE.HemisphereLight(0xb8c6d6, 0x33281f, 1.32);
    s.add(this.hemiLight);

    this.sun = new THREE.DirectionalLight(0xe0e9f5, 2.25);
    this.sun.position.copy(this.sunDir).multiplyScalar(28);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera;
    c.left = -24; c.right = 24; c.top = 24; c.bottom = -24; c.near = 1; c.far = 72;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.022;
    this.sun.shadow.radius = 2.6;
    s.add(this.sun, this.sun.target);

    this.rimLight = new THREE.DirectionalLight(0x9bb0c9, 0.72);
    this.rimLight.position.set(12, 6, -14);
    s.add(this.rimLight);
  }

  /** Instantly toggle between Stormy Rain and Clearing Golden Sun (also cycles automatically over time!) */
  toggleWeather(): boolean {
    if (this.weatherOverride === null) this.weatherOverride = this.sunFactor > 0.5 ? 0 : 1;
    else this.weatherOverride = this.weatherOverride > 0.5 ? 0 : 1;
    return this.weatherOverride > 0.5;
  }

  private buildMudGround() {
    const { mudC, mudN, mudArm } = this.A.envTex;
    for (const t of [mudC, mudN, mudArm]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(10, 10);
    }

    // Globally wet damp mud across the ENTIRE ground with pixel-crisp 3D parallax footprint relief!
    const mudMat = new THREE.MeshStandardMaterial({
      map: mudC,
      normalMap: mudN,
      normalScale: new THREE.Vector2(1.55, 1.55),
      roughnessMap: mudArm,
      aoMap: mudArm,
      color: new THREE.Color(0x4d3a2a),
      roughness: 0.36,
      metalness: 0.03,
      envMapIntensity: 0.64,
    });

    mudMat.onBeforeCompile = (shader) => {
      shader.uniforms.uMudMap = this.mudUniforms.uMudMap;
      shader.uniforms.uTime = this.mudUniforms.uTime;
      shader.uniforms.uMudSize = this.mudUniforms.uMudSize;
      shader.uniforms.uRain = this.mudUniforms.uRain;
      shader.uniforms.uSun = this.mudUniforms.uSun;

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `
          #include <common>
          uniform sampler2D uMudMap;
          uniform float uMudSize;
          varying vec2 vMudUv;
          varying vec3 vWorldPos;
        `)
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vec4 wp0 = modelMatrix * vec4(transformed, 1.0);
          vMudUv = (wp0.xz / uMudSize) + 0.5;
          // 5-tap smooth height sample prevents vertex-grid snapping/popping while genuinely sinking 3D mud!
          vec2 vStep = vec2(2.2 / 1024.0);
          vec4 mC = texture2D(uMudMap, clamp(vMudUv, 0.0, 1.0));
          vec4 m1 = texture2D(uMudMap, clamp(vMudUv + vec2(vStep.x, 0.0), 0.0, 1.0));
          vec4 m2 = texture2D(uMudMap, clamp(vMudUv - vec2(vStep.x, 0.0), 0.0, 1.0));
          vec4 m3 = texture2D(uMudMap, clamp(vMudUv + vec2(0.0, vStep.y), 0.0, 1.0));
          vec4 m4 = texture2D(uMudMap, clamp(vMudUv - vec2(0.0, vStep.y), 0.0, 1.0));
          vec2 mRG = (mC.rg * 2.0 + m1.rg + m2.rg + m3.rg + m4.rg) / 6.0;
          // Fade displacement to 0 smoothly at arena perimeter so inner & outer ground join seamlessly
          // Displaced mud physically squeezes UPWARD (+5.8cm wet mud ridge) around sunken footprints (-5.4cm)!
          float edgeFade = 1.0 - smoothstep(16.2, 17.8, max(abs(wp0.x), abs(wp0.z)));
          float mudDisp = (mRG.g * 0.058 - mRG.r * 0.054) * edgeFade;
          float relief = sin(wp0.x * 0.35) * cos(wp0.z * 0.35) * 0.024 * edgeFade;
          transformed.z += mudDisp + relief;
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `
          #include <common>
          uniform sampler2D uMudMap;
          uniform float uTime;
          uniform float uMudSize;
          uniform float uRain;
          uniform float uSun;
          varying vec2 vMudUv;
          varying vec3 vWorldPos;

          float mudHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float mudNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mudHash(i), mudHash(i + vec2(1.0, 0.0)), f.x), mix(mudHash(i + vec2(0.0, 1.0)), mudHash(i + vec2(1.0, 1.0)), f.x), f.y);
          }
          // Procedural animated rain ripples on wet puddles!
          vec2 rainRipples(vec2 p, float t) {
            vec2 g = floor(p); vec2 f = fract(p);
            vec2 grad = vec2(0.0);
            for (int y = -1; y <= 1; y++) {
              for (int x = -1; x <= 1; x++) {
                vec2 cell = g + vec2(float(x), float(y));
                float rnd = mudHash(cell);
                float ph = fract(t * (0.85 + rnd * 0.65) + rnd * 6.28);
                vec2 center = vec2(mudHash(cell + 13.7), mudHash(cell + 71.3));
                vec2 d = (vec2(float(x), float(y)) + center) - f;
                float dist = length(d);
                float ring = sin((dist - ph * 0.82) * 38.0) * exp(-abs(dist - ph * 0.82) * 14.0) * (1.0 - ph);
                vec2 nd = dist > 0.001 ? d / dist : vec2(0.0);
                grad += nd * ring;
              }
            }
            return grad;
          }
          float mudHeightAt(vec2 uv) {
            vec4 s = texture2D(uMudMap, clamp(uv, 0.0, 1.0));
            return s.g * 0.056 - s.r * 0.064;
          }
        `)
        .replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          // View-ray Parallax Relief Offset: gives crisp 3.5cm-resolution sunken 3D footprint walls with ZERO vertex popping!
          vec3 viewW = normalize(cameraPosition - vWorldPos);
          float h0 = mudHeightAt(vMudUv);
          vec2 parUv = clamp(vMudUv + (viewW.xz / max(0.42, viewW.y)) * (h0 * 0.85 / uMudSize), 0.0, 1.0);
          vec4 ms = texture2D(uMudMap, parUv);

          float trackDepth = clamp(ms.r, 0.0, 1.0);
          float rimLift = clamp(ms.g, 0.0, 1.0);
          float bloodPool = smoothstep(0.04, 0.45, ms.b);
          float puddle = smoothstep(0.45, 0.88, ms.a);

          // Globally wet rain-soaked mud (0.36) -> slick puddles, footprints & raised wet mud lips (0.13..0.22)!
          roughnessFactor = mix(0.37, 0.13, clamp(puddle * 0.78 + trackDepth * 0.82 + rimLift * 0.45 + bloodPool * 0.65, 0.0, 0.94));
          // Dark shadowed wet cavity inside footprint + sculpted wet sheen on upward-squeezed mud ridge!
          float shade = mix(0.86, 0.36, clamp(puddle * 0.48 + trackDepth * 0.90, 0.0, 0.92));
          shade += rimLift * 0.15 * (1.0 - trackDepth);
          diffuseColor.rgb *= shade;
          // Arterial blood soaked directly into mud terrain (never erased by footsteps!)
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.004, 0.006), bloodPool * 0.88);
          // REAL MOVING CLOUD SHADOWS gliding dynamically across the sunlit mud battlefield!
          if (uSun > 0.02) {
            vec2 cp = vWorldPos.xz * 0.042 + vec2(uTime * 0.068, uTime * 0.036);
            float cn = mudNoise(cp) * 0.65 + mudNoise(cp * 2.15 + 4.3) * 0.35;
            float cloudSh = smoothstep(0.42, 0.74, cn);
            diffuseColor.rgb *= mix(1.0, 0.44, cloudSh * uSun);
          }
        `)
        .replace('#include <normal_fragment_maps>', `
          #include <normal_fragment_maps>
          // Compute true WORLD-SPACE height gradient at full 1024x1024 footprint resolution, then transform to VIEW space!
          vec3 vW2 = normalize(cameraPosition - vWorldPos);
          float hc = mudHeightAt(vMudUv);
          vec2 pUv = clamp(vMudUv + (vW2.xz / max(0.42, vW2.y)) * (hc * 0.85 / uMudSize), 0.0, 1.0);
          vec2 texel = vec2(1.0 / 1024.0);
          float hL = mudHeightAt(pUv - vec2(texel.x, 0.0));
          float hR = mudHeightAt(pUv + vec2(texel.x, 0.0));
          float hD = mudHeightAt(pUv - vec2(0.0, texel.y));
          float hU = mudHeightAt(pUv + vec2(0.0, texel.y));
          float wetP = 0.45 + 0.55 * smoothstep(0.42, 0.86, texture2D(uMudMap, pUv).a);
          vec2 rip = rainRipples(vWorldPos.xz * 1.65, uTime) * wetP * uRain * 0.14;
          vec3 slopeW = vec3((hL - hR) * 14.5 + rip.x, 0.0, (hD - hU) * 14.5 + rip.y);
          vec3 slopeV = (viewMatrix * vec4(slopeW, 0.0)).xyz;
          normal = normalize(normal + slopeV);
        `);
    };

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(MUD_ARENA, MUD_ARENA, 192, 192), mudMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Seamless outer forest mud floor with matching moving cloud shadows
    const outerMudC = mudC.clone(); outerMudC.needsUpdate = true; outerMudC.repeat.set(44, 44);
    const outerMudN = mudN.clone(); outerMudN.needsUpdate = true; outerMudN.repeat.set(44, 44);
    const outerMat = new THREE.MeshStandardMaterial({
      map: outerMudC, normalMap: outerMudN, normalScale: new THREE.Vector2(1.3, 1.3),
      color: 0x3b2d21, roughness: 0.44, metalness: 0.02, envMapIntensity: 0.52,
    });
    outerMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.outerCloudUniforms.uTime;
      shader.uniforms.uSun = this.outerCloudUniforms.uSun;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOWp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uSun;\nvarying vec3 vOWp;\nfloat oH(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat oN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(oH(i),oH(i+vec2(1,0)),f.x),mix(oH(i+vec2(0,1)),oH(i+vec2(1,1)),f.x),f.y);}')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif(uSun>0.02){vec2 cp=vOWp.xz*0.042+vec2(uTime*0.068,uTime*0.036);float cs=smoothstep(0.42,0.74,oN(cp)*0.65+oN(cp*2.15+4.3)*0.35);diffuseColor.rgb*=mix(1.0,0.44,cs*uSun);}');
    };
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), outerMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.025;
    outer.receiveShadow = true;
    this.scene.add(outer);
  }

  private markDirty(x0: number, y0: number, x1: number, y1: number) {
    if (x0 < this.dirtyMinX) this.dirtyMinX = x0;
    if (y0 < this.dirtyMinY) this.dirtyMinY = y0;
    if (x1 > this.dirtyMaxX) this.dirtyMaxX = x1;
    if (y1 > this.dirtyMaxY) this.dirtyMaxY = y1;
    if (x0 < this.activeMinX) this.activeMinX = x0;
    if (y0 < this.activeMinY) this.activeMinY = y0;
    if (x1 > this.activeMaxX) this.activeMaxX = x1;
    if (y1 > this.activeMaxY) this.activeMaxY = y1;
  }

  private flushMudDirty() {
    if (this.dirtyMaxX < this.dirtyMinX || this.dirtyMaxY < this.dirtyMinY) return;
    const x0 = Math.max(0, this.dirtyMinX);
    const y0 = Math.max(0, this.dirtyMinY);
    const x1 = Math.min(MUD_RES - 1, this.dirtyMaxX);
    const y1 = Math.min(MUD_RES - 1, this.dirtyMaxY);
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    this.dirtyMinX = MUD_RES; this.dirtyMinY = MUD_RES;
    this.dirtyMaxX = -1; this.dirtyMaxY = -1;

    // If huge area changed (e.g. relaxation), do a single full upload; otherwise ultra-fast dirty sub-rect upload!
    if (w * h > 360 * 360) {
      this.mudTex.needsUpdate = true;
      return;
    }
    const patch = new Uint8Array(w * h * 4);
    for (let row = 0; row < h; row++) {
      const srcOff = ((y0 + row) * MUD_RES + x0) * 4;
      patch.set(this.mudData.subarray(srcOff, srcOff + w * 4), row * w * 4);
    }
    const srcTex = new THREE.DataTexture(patch, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    srcTex.flipY = false;
    srcTex.needsUpdate = true;
    this.renderer.copyTextureToTexture(srcTex, this.mudTex, null, new THREE.Vector2(x0, y0));
    srcTex.dispose();
  }

  /** Paint organic blood pools directly into Blue channel (NEVER overwrites footprints or mud height!) */
  paintBloodOnMud(x: number, z: number, radius = 0.72) {
    const cx = (x / MUD_ARENA + 0.5) * MUD_RES;
    const cy = (z / MUD_ARENA + 0.5) * MUD_RES;
    const pxR = Math.max(3, (radius / MUD_ARENA) * MUD_RES);
    const x0 = Math.max(1, Math.floor(cx - pxR - 1));
    const x1 = Math.min(MUD_RES - 2, Math.ceil(cx + pxR + 1));
    const y0 = Math.max(1, Math.floor(cy - pxR - 1));
    const y1 = Math.min(MUD_RES - 2, Math.ceil(cy + pxR + 1));
    if (x0 > x1 || y0 > y1) return;
    const d = this.mudData;
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        const r = Math.hypot(dx, dy) / pxR;
        if (r >= 1) continue;
        // Organic irregular edge
        const wob = 0.85 + 0.15 * Math.sin(dx * 0.65 + dy * 0.45);
        const f = Math.max(0, 1 - r / wob);
        const addB = Math.round(f * f * 185);
        const idx = (py * MUD_RES + px) * 4;
        d[idx + 2] = Math.min(255, d[idx + 2] + addB);
        d[idx + 3] = Math.min(255, Math.max(d[idx + 3], Math.round(125 + f * 115)));
      }
    }
    this.markDirty(x0, y0, x1, y1);
  }

  /** Stamp a single crisp anatomical foot sole (or compact body knockdown impact) non-destructively into mudData */
  private stampSingleMud(
    x: number, z: number, yaw: number, depth: number, isFoot: boolean, radiusOverride = 0.14
  ) {
    const cx = (x / MUD_ARENA + 0.5) * MUD_RES;
    const cy = (z / MUD_ARENA + 0.5) * MUD_RES;
    // Real waraji sandal / boot size: ~13 cm wide (rx=0.066m) x ~28 cm long (rz=0.142m)!
    const rxM = isFoot ? 0.068 : radiusOverride;
    const rzM = isFoot ? 0.142 : radiusOverride;
    const rimMul = isFoot ? 1.64 : 1.52; // Sculpted upward-bulging mud ridge squeezing up around foot!
    const padPx = Math.ceil(((Math.max(rxM, rzM) * rimMul) / MUD_ARENA) * MUD_RES) + 2;
    const x0 = Math.max(1, Math.floor(cx - padPx));
    const x1 = Math.min(MUD_RES - 2, Math.ceil(cx + padPx));
    const y0 = Math.max(1, Math.floor(cy - padPx));
    const y1 = Math.min(MUD_RES - 2, Math.ceil(cy + padPx));
    if (x0 > x1 || y0 > y1) return;

    const mPerPx = MUD_ARENA / MUD_RES;
    // Forward direction (+Z in foot local space) = (sin(yaw), cos(yaw)), Right (+X) = (cos(yaw), -sin(yaw))
    const sy = Math.sin(yaw), cyw = Math.cos(yaw);
    const data = this.mudData;
    const dClamp = Math.min(1, Math.max(0.1, depth));

    for (let py = y0; py <= y1; py++) {
      const wz = (py - cy) * mPerPx;
      for (let px = x0; px <= x1; px++) {
        const wx = (px - cx) * mPerPx;
        // Transform into foot-local space: lz = forward (heel -rz .. toe +rz), lx = lateral
        const lz = wx * sy + wz * cyw;
        const lx = wx * cyw - wz * sy;

        let nx = lx / rxM;
        const nz = lz / rzM;
        if (isFoot) {
          // Authentic anatomical sole silhouette: wider forefoot ball, tucked arch, rounded heel!
          const arch = 1.0 + 0.13 * Math.sin(nz * 2.15) - 0.17 * Math.exp(-Math.pow((nz + 0.12) * 3.0, 2));
          nx /= arch;
        }
        const dist = Math.hypot(nx, nz);
        if (dist >= rimMul) continue;

        const idx = (py * MUD_RES + px) * 4;
        const curR = data[idx];
        const curG = data[idx + 1];

        if (dist < 1.0) {
          // Flat-bottomed crisp sole cavity (heel + ball slightly deeper than arch)
          const edge = dist < 0.58 ? 1.0 : (1.0 - dist) / 0.42;
          const smoothEdge = edge * edge * (3 - 2 * edge);
          const solePressure = isFoot ? (0.88 + 0.12 * Math.min(1, Math.abs(nz) * 1.4)) : 1.0;
          const targetR = Math.min(255, Math.round(smoothEdge * solePressure * dClamp * 245));
          // MONOTONE CARVE: deeper footprint accumulates smoothly, NEVER erases existing tracks!
          if (targetR > curR) data[idx] = targetR;
          // Squash any displaced rim mud directly underneath the stepping foot!
          if (curG > 0) data[idx + 1] = Math.round(curG * (1.0 - smoothEdge * 0.85));
          // Rainwater gently pools inside the sunken footprint
          const targetA = Math.min(242, Math.round(150 + smoothEdge * 88));
          if (targetA > data[idx + 3]) data[idx + 3] = targetA;
        } else {
          // Sculpted displaced wet mud ridge squeezing UPWARD right outside sole perimeter (NEVER erases adjacent tracks!)
          const rt = (dist - 1.0) / (rimMul - 1.0);
          const rimProfile = Math.sin(rt * Math.PI);
          const uncarved = Math.max(0, 1.0 - curR / 75.0);
          const targetG = Math.min(255, Math.round(rimProfile * dClamp * 238 * uncarved));
          if (targetG > curG) data[idx + 1] = targetG;
        }
      }
    }
    this.markDirty(x0, y0, x1, y1);
  }

  /** Fluid real-time mud footstep / slide deformation along exact foot path + mud clod splashes! */
  deformMud(
    x: number, z: number, radius: number, depth: number, splashCount = 0, vel?: THREE.Vector3,
    yaw = 0, isFoot = true, prevX?: number, prevZ?: number
  ) {
    if (prevX !== undefined && prevZ !== undefined) {
      const dx = x - prevX, dz = z - prevZ;
      const dist = Math.hypot(dx, dz);
      // Subdivide sliding/dragging motion every 3.5cm for silky-smooth continuous mud tracks (ZERO teleporting!)
      if (dist > 0.025 && dist < 1.1) {
        const steps = Math.min(18, Math.ceil(dist / 0.035));
        const slideYaw = Math.atan2(dx, dz);
        const useYaw = dist > 0.08 ? slideYaw : yaw;
        for (let s = 1; s <= steps; s++) {
          const f = s / steps;
          this.stampSingleMud(prevX + dx * f, prevZ + dz * f, useYaw, depth, isFoot, radius);
        }
      } else {
        this.stampSingleMud(x, z, yaw, depth, isFoot, radius);
      }
    } else {
      this.stampSingleMud(x, z, yaw, depth, isFoot, radius);
    }

    // Viscous mud droplets & chunky clods flinging UPWARD into the air as feet stomp/kick through wet mud!
    const spreadR = isFoot ? 0.12 : radius * 0.75;
    for (let k = 0; k < splashCount; k++) {
      const sp = this.splashes[this.splashCursor];
      this.splashCursor = (this.splashCursor + 1) % MAX_SPLASH;
      sp.pos.set(x + (Math.random() - 0.5) * spreadR * 2, 0.03, z + (Math.random() - 0.5) * spreadR * 2);
      const vx = (Math.random() - 0.5) * 2.4 - (vel ? vel.x * 0.52 : 0);
      const vz = (Math.random() - 0.5) * 2.4 - (vel ? vel.z * 0.52 : 0);
      sp.vel.set(vx, 1.55 + Math.random() * 2.65, vz);
      sp.life = sp.max = 0.36 + Math.random() * 0.44;
      sp.sz = 0.55 + Math.random() * 1.35;
    }
  }

  /**
   * Fluid Blade-Ground Mud Scrape: when a low sword slash slices through the mud,
   * carves a razor trench & flings a fluid rising fan of mud clods upward along the blade trajectory!
   */
  spawnBladeMudWave(x: number, z: number, prevX: number, prevZ: number, bladeVel: THREE.Vector3, heavy = false) {
    const dx = x - prevX, dz = z - prevZ;
    const yaw = (dx * dx + dz * dz) > 0.0004 ? Math.atan2(dx, dz) : 0;
    this.deformMud(x, z, heavy ? 0.16 : 0.11, heavy ? 0.98 : 0.82, 0, undefined, yaw, false, prevX, prevZ);

    const count = heavy ? 20 : 12;
    const bSpd = Math.min(9.0, bladeVel.length());
    const bDirX = bSpd > 0.2 ? bladeVel.x / bSpd : Math.sin(yaw);
    const bDirZ = bSpd > 0.2 ? bladeVel.z / bSpd : Math.cos(yaw);
    for (let k = 0; k < count; k++) {
      const sp = this.splashes[this.splashCursor];
      this.splashCursor = (this.splashCursor + 1) % MAX_SPLASH;
      const frac = k / Math.max(1, count - 1);
      sp.pos.set(
        prevX + dx * frac + (Math.random() - 0.5) * 0.14,
        0.04 + Math.random() * 0.08,
        prevZ + dz * frac + (Math.random() - 0.5) * 0.14
      );
      const fan = (Math.random() - 0.5) * 2.2;
      const carry = (0.35 + Math.random() * 0.55) * Math.max(2.2, bSpd * 0.55);
      sp.vel.set(
        bDirX * carry + fan,
        (heavy ? 3.2 : 2.3) + Math.random() * (heavy ? 2.6 : 1.9),
        bDirZ * carry + (Math.random() - 0.5) * 2.2
      );
      sp.life = sp.max = 0.48 + Math.random() * 0.46;
      sp.sz = (heavy ? 0.85 : 0.62) + Math.random() * 1.45;
    }
  }

  /**
   * 8-Sector Spatial Frustum-Culled Dense Darkening Forest (360+ trees!), 125+ Mossy Boulders,
   * 180+ Dark Undergrowth Ferns, 2,400 Wind Grass Blades & Tree Torches!
   * Slashes draw calls from ~1,551 -> ~35 while rendering ONLY the sectors inside the camera frustum!
   */
  private buildForestRocksAndGrass() {
    const { barkC, barkN, barkArm } = this.A.envTex;
    for (const t of [barkC, barkN, barkArm]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 6);
    }
    const barkMat = new THREE.MeshStandardMaterial({
      map: barkC, normalMap: barkN, normalScale: new THREE.Vector2(1.85, 1.85),
      roughnessMap: barkArm, roughness: 0.86, metalness: 0.02, color: 0x6b523e,
    });

    // HIGH-DETAIL 512x512 BOTANICAL LEAF-BY-LEAF FOLIAGE TEXTURE ("folhas folha" — hundreds of real individual shaded leaves on twigs!)
    const mkBotanicalLeafTex = () => {
      const S = 512;
      const cv = document.createElement('canvas'); cv.width = cv.height = S;
      const g = cv.getContext('2d')!; g.clearRect(0, 0, S, S);
      const lrng = mulberry32(8831);

      // Fine organic branching woody stem + lateral twigs
      g.strokeStyle = '#24180f'; g.lineCap = 'round';
      g.lineWidth = 7;
      g.beginPath(); g.moveTo(256, 496); g.quadraticCurveTo(248, 300, 258, 66); g.stroke();
      const twigs: [number, number, number, number][] = [];
      for (let t = 0; t < 11; t++) {
        const ty = 85 + t * 34;
        const side = t % 2 === 0 ? 1 : -1;
        const len = (1.0 - Math.abs(ty - 255) / 260) * 168 + 46;
        const ex = 256 + side * len * (0.75 + lrng() * 0.35);
        const ey = ty - 28 - lrng() * 44;
        g.strokeStyle = '#2b1c12'; g.lineWidth = 3.2;
        g.beginPath(); g.moveTo(256, ty); g.quadraticCurveTo((256 + ex) * 0.5, ty - 8, ex, ey); g.stroke();
        twigs.push([256, ty, ex, ey]);
      }

      // Draw 340+ crisp individual serrated/pointed organic leaves layered back-to-front (dark shade -> sunlit highlights!)
      const leafPalette = [
        ['#112113', '#1c351e'],
        ['#162c18', '#274727'],
        ['#1d381e', '#345a30'],
        ['#234022', '#3f6835'],
        ['#1a2f1c', '#2c4c2b'],
      ];
      const drawLeaf = (x: number, y: number, ang: number, len: number, wid: number, c0: string, c1: string) => {
        g.save();
        g.translate(x, y);
        g.rotate(ang);
        const gr = g.createLinearGradient(0, 0, len, 0);
        gr.addColorStop(0, c0);
        gr.addColorStop(0.68, c1);
        gr.addColorStop(1, c0);
        g.fillStyle = gr;
        // Realistic pointed organic leaf silhouette with subtle curve
        g.beginPath();
        g.moveTo(0, 0);
        g.bezierCurveTo(len * 0.28, -wid, len * 0.72, -wid * 0.78, len, 0);
        g.bezierCurveTo(len * 0.72, wid * 0.78, len * 0.28, wid, 0, 0);
        g.closePath();
        g.fill();
        // Fine central leaf midrib vein + delicate rim highlight
        g.strokeStyle = 'rgba(130, 175, 110, 0.26)';
        g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(2, 0); g.lineTo(len * 0.85, 0); g.stroke();
        g.restore();
      };

      for (let pass = 0; pass < 3; pass++) {
        for (const [sx, sy, ex, ey] of twigs) {
          const nLeaves = pass === 0 ? 11 : 10;
          for (let k = 0; k < nLeaves; k++) {
            const f = 0.12 + (k / nLeaves) * 0.88 + (lrng() - 0.5) * 0.08;
            const lx = sx + (ex - sx) * f + (lrng() - 0.5) * 28;
            const ly = sy + (ey - sy) * f + (lrng() - 0.5) * 24;
            const twigAng = Math.atan2(ey - sy, ex - sx);
            const spread = (k % 2 === 0 ? 1 : -1) * (0.42 + lrng() * 0.85);
            const len = (24 + lrng() * 24) * (pass === 2 ? 0.82 : 1.0);
            const wid = len * (0.28 + lrng() * 0.14);
            const pal = leafPalette[Math.min(leafPalette.length - 1, pass + Math.floor(lrng() * 2))];
            drawLeaf(lx, ly, twigAng + spread, len, wid, pal[0], pal[1]);
          }
        }
      }
      // Crown cluster leaves near top of branch
      for (let i = 0; i < 42; i++) {
        const a = lrng() * Math.PI * 2;
        const r = 10 + lrng() * 75;
        const pal = leafPalette[1 + Math.floor(lrng() * 3)];
        drawLeaf(256 + Math.cos(a) * r, 110 + Math.sin(a) * r * 0.75, a, 22 + lrng() * 20, 7 + lrng() * 6, pal[0], pal[1]);
      }

      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const leafTex = mkBotanicalLeafTex();
    const foliageMat = new THREE.MeshStandardMaterial({
      map: leafTex, alphaTest: 0.35, roughness: 0.74, metalness: 0.02, side: THREE.DoubleSide,
    });
    // Alpha-tested custom depth material so individual tree leaves cast REAL dappled leaf shadows onto the mud & Samurai!
    const leafDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.36,
    });

    // HIGH-DETAIL PROCEDURAL 512x512 WET GRANITE/BASALT STONE ALBEDO + NORMAL MAP (ZERO low-poly rock texture!)
    const mkRockTextures = () => {
      const S = 512;
      const cvC = document.createElement('canvas'); cvC.width = cvC.height = S;
      const gC = cvC.getContext('2d')!;
      const cvN = document.createElement('canvas'); cvN.width = cvN.height = S;
      const gN = cvN.getContext('2d')!;
      const rrng = mulberry32(5519);

      gC.fillStyle = '#3d4146'; gC.fillRect(0, 0, S, S);
      gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);

      // Stratified granite/basalt rock mineral patches & fractured planes
      for (let i = 0; i < 650; i++) {
        const x = rrng() * S, y = rrng() * S;
        const rx = 10 + rrng() * 52, ry = 5 + rrng() * 24;
        const ang = (rrng() - 0.5) * 0.75;
        const tone = 38 + Math.floor(rrng() * 52);
        const warm = Math.floor((rrng() - 0.4) * 14);
        gC.save(); gC.translate(x, y); gC.rotate(ang);
        gC.fillStyle = `rgba(${tone + warm},${tone + 2},${tone + 5},0.32)`;
        gC.beginPath(); gC.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); gC.fill();
        gC.restore();

        const nx = 128 + Math.round((rrng() - 0.5) * 95);
        const ny = 128 + Math.round((rrng() - 0.5) * 95);
        gN.save(); gN.translate(x, y); gN.rotate(ang);
        gN.fillStyle = `rgba(${nx},${ny},235,0.30)`;
        gN.beginPath(); gN.ellipse(0, 0, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2); gN.fill();
        gN.restore();
      }
      // Sharp dark rock fractures & strata cracks
      for (let i = 0; i < 85; i++) {
        let cx = rrng() * S, cy = rrng() * S;
        gC.strokeStyle = 'rgba(18,20,24,0.68)'; gC.lineWidth = 1.2 + rrng() * 2.4;
        gN.strokeStyle = 'rgba(72,72,210,0.75)'; gN.lineWidth = 2.0 + rrng() * 2.5;
        gC.beginPath(); gN.beginPath(); gC.moveTo(cx, cy); gN.moveTo(cx, cy);
        for (let s = 0; s < 5; s++) {
          cx += (rrng() - 0.35) * 44; cy += (rrng() - 0.5) * 26;
          gC.lineTo(cx, cy); gN.lineTo(cx, cy);
        }
        gC.stroke(); gN.stroke();
      }
      // Fine crystalline stone grain & subtle grey-green lichen speckles
      for (let i = 0; i < 1800; i++) {
        const x = rrng() * S, y = rrng() * S, r = 0.8 + rrng() * 2.4;
        gC.fillStyle = i % 9 === 0 ? 'rgba(82,98,74,0.35)' : (i % 2 === 0 ? 'rgba(22,24,28,0.42)' : 'rgba(115,120,126,0.32)');
        gC.fillRect(x, y, r, r);
      }

      const rockC = new THREE.CanvasTexture(cvC);
      rockC.colorSpace = THREE.SRGBColorSpace;
      rockC.wrapS = rockC.wrapT = THREE.RepeatWrapping; rockC.repeat.set(3, 3); rockC.anisotropy = 4;
      const rockN = new THREE.CanvasTexture(cvN);
      rockN.wrapS = rockN.wrapT = THREE.RepeatWrapping; rockN.repeat.set(3, 3); rockN.anisotropy = 4;
      return { rockC, rockN };
    };
    const { rockC, rockN } = mkRockTextures();

    const rockMat = new THREE.MeshStandardMaterial({
      map: rockC, normalMap: rockN, normalScale: new THREE.Vector2(1.85, 1.85),
      color: 0x7c8085, roughness: 0.72, metalness: 0.06, envMapIntensity: 0.55,
    });
    rockMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRockN;\nvarying vec3 vRockP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockN = normalize(normal);\nvRockP = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRockN;\nvarying vec3 vRockP;\nfloat rkH(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat rkN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(rkH(i),rkH(i+vec2(1,0)),f.x),mix(rkH(i+vec2(0,1)),rkH(i+vec2(1,1)),f.x),f.y);}')
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          // Organic velvety moss ONLY tucked into crevices & weathered upper stone (NEVER flat low-poly green!)
          float mossNoise = rkN(vRockP.xz * 7.5 + vRockP.y * 4.0) * 0.65 + rkN(vRockP.xz * 19.0) * 0.35;
          float moss = smoothstep(0.50, 0.86, vRockN.y * (0.65 + 0.75 * mossNoise));
          float mudBase = smoothstep(0.24, -0.08, vRockP.y);
          vec3 mossCol = mix(vec3(0.08, 0.14, 0.06), vec3(0.16, 0.24, 0.10), mossNoise);
          diffuseColor.rgb = mix(diffuseColor.rgb, mossCol, moss * 0.78);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.058, 0.042), mudBase * 0.72);
        `)
        .replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(0.56, 0.90, smoothstep(0.55, 0.88, vRockN.y));
        `);
    };

    const rng = mulberry32(2026);
    const makeCurvedLimb = (pts: THREE.Vector3[], r0: number, r1: number, segs: number, radSegs: number) => {
      const curve = new THREE.CatmullRomCurve3(pts);
      const geo = new THREE.TubeGeometry(curve, segs, 1, radSegs, false);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const centers: THREE.Vector3[] = [];
      for (let i = 0; i <= segs; i++) centers.push(curve.getPointAt(i / segs));
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const r = r0 * (1 - t) + r1 * t;
        const c = centers[i];
        for (let j = 0; j <= radSegs; j++) {
          const idx = i * (radSegs + 1) + j;
          const vx = pos.getX(idx) - c.x, vy = pos.getY(idx) - c.y, vz = pos.getZ(idx) - c.z;
          const flare = t < 0.18 ? 1 + Math.pow(1 - t / 0.18, 2) * (0.48 + 0.34 * Math.sin(j * 3.0)) : 1;
          pos.setXYZ(idx, c.x + vx * r * flare, c.y + vy * r * flare, c.z + vz * r * flare);
        }
      }
      geo.computeVertexNormals();
      return geo;
    };

    // ---- Build 3 Distinct Merged Tree Archetypes (1 bark draw + 1 foliage draw per archetype!) ----
    const buildTreeArchetype = (species: number) => {
      const arng = mulberry32(700 + species * 97);
      const barkParts: THREE.BufferGeometry[] = [];
      const leafParts: THREE.BufferGeometry[] = [];
      const h = species === 0 ? 13.5 : (species === 1 ? 10.2 : 11.4);
      const baseR = species === 2 ? 0.56 : 0.42;
      const leanX = (arng() - 0.5) * (species === 1 ? 1.8 : 0.75);
      const leanZ = (arng() - 0.5) * (species === 1 ? 1.8 : 0.75);
      const trunkPts = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(leanX * 0.25, h * 0.33, leanZ * 0.25),
        new THREE.Vector3(leanX * 0.72, h * 0.68, leanZ * 0.72),
        new THREE.Vector3(leanX, h, leanZ),
      ];
      barkParts.push(makeCurvedLimb(trunkPts, baseR, baseR * 0.14, 9, 9));
      for (let r = 0; r < 3; r++) {
        const ra = (r / 3) * Math.PI * 2 + arng() * 0.9;
        const rLen = 1.15 + arng() * 0.95;
        barkParts.push(makeCurvedLimb([
          new THREE.Vector3(Math.cos(ra) * baseR * 0.45, 0.55, Math.sin(ra) * baseR * 0.45),
          new THREE.Vector3(Math.cos(ra) * rLen * 0.6, 0.20, Math.sin(ra) * rLen * 0.6),
          new THREE.Vector3(Math.cos(ra) * rLen, -0.10, Math.sin(ra) * rLen),
        ], baseR * 0.30, 0.06, 3, 5));
      }
      const nBr = species === 0 ? 6 : 5;
      const tmpM = new THREE.Matrix4();
      const tmpQ = new THREE.Quaternion();
      const tmpE = new THREE.Euler();
      const tmpS = new THREE.Vector3();
      for (let b = 0; b < nBr; b++) {
        // Include lower drooping boughs (from 0.28 up!) so dense evergreen foliage fills gaps between trunks!
        const frac = 0.28 + (b / nBr) * 0.66;
        const origin = trunkPts[0].clone().lerp(trunkPts[3], frac);
        const ba = b * 2.39996 + arng() * 0.6;
        const bLen = (species === 1 ? 3.2 : 2.5) * (1.2 - frac * 0.55);
        const drop = species === 1 ? -0.35 : 0.25;
        const mid = origin.clone().add(new THREE.Vector3(Math.cos(ba) * bLen * 0.55, drop * 0.4 + 0.2, Math.sin(ba) * bLen * 0.55));
        const end = origin.clone().add(new THREE.Vector3(Math.cos(ba) * bLen, drop, Math.sin(ba) * bLen));
        barkParts.push(makeCurvedLimb([origin, mid, end], baseR * 0.32 * (1 - frac * 0.35), 0.05, 3, 5));

        for (let p = 0; p < 3; p++) {
          const pPos = mid.clone().lerp(end, 0.15 + (p / 2) * 0.85);
          const sc = (1.15 + arng() * 0.65) * (1.15 - frac * 0.3);
          for (const flip of [0, 1]) {
            const card = new THREE.PlaneGeometry(2.8, 2.3);
            tmpE.set((flip ? -0.58 : 0.62) + (arng() - 0.5) * 0.35, ba + flip * 1.15 + arng() * 0.8, (arng() - 0.5) * 0.3);
            tmpQ.setFromEuler(tmpE);
            tmpS.setScalar(sc);
            tmpM.compose(pPos.clone().add(new THREE.Vector3(0, flip * 0.25, 0)), tmpQ, tmpS);
            card.applyMatrix4(tmpM);
            leafParts.push(card);
          }
        }
      }
      // Full layered spiky pine crown
      for (let k = 0; k < 4; k++) {
        const card = new THREE.PlaneGeometry(3.0, 2.4);
        tmpE.set(0.52, (k / 4) * Math.PI * 2, 0.15);
        tmpQ.setFromEuler(tmpE);
        tmpM.compose(trunkPts[3].clone().add(new THREE.Vector3(0, k * 0.35, 0)), tmpQ, new THREE.Vector3(1.25, 1.25, 1.25));
        card.applyMatrix4(tmpM);
        leafParts.push(card);
      }
      return { bark: mergeGeos(barkParts), foliage: mergeGeos(leafParts) };
    };

    const treeArch = [buildTreeArchetype(0), buildTreeArchetype(1), buildTreeArchetype(2)];

    // ---- Build HIGH-DETAIL Organic Sculpted Basalt Boulders (subdivision 4 = smooth organic crags, ZERO low-poly!) ----
    const buildRockGeo = (seed: number) => {
      const rrng = mulberry32(seed);
      const geo = new THREE.IcosahedronGeometry(1.0, 4);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const dirs = [
        new THREE.Vector3(rrng() - 0.5, rrng() - 0.5, rrng() - 0.5).normalize(),
        new THREE.Vector3(rrng() - 0.5, rrng() - 0.5, rrng() - 0.5).normalize(),
        new THREE.Vector3(rrng() - 0.5, rrng() - 0.5, rrng() - 0.5).normalize(),
        new THREE.Vector3(rrng() - 0.5, rrng() - 0.5, rrng() - 0.5).normalize(),
      ];
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const v = new THREE.Vector3(x, y, z);
        // Multi-octave organic strata + rock ledges + fine rocky surface bumps
        const macro = 0.82 + 0.18 * Math.sin(v.dot(dirs[0]) * 3.4) + 0.13 * Math.cos(v.dot(dirs[1]) * 5.6);
        const meso = 0.07 * Math.sin(v.dot(dirs[2]) * 9.5 + y * 4.2) + 0.04 * Math.cos(v.dot(dirs[3]) * 16.0);
        const crag = macro + meso;
        x *= crag * 1.16;
        z *= crag * 1.08;
        y = y < 0 ? y * crag * 0.45 : y * crag * 0.74;
        pos.setXYZ(i, x, y, z);
      }
      geo.computeVertexNormals();
      return geo;
    };
    const rockGeoA = buildRockGeo(101);
    const rockGeoB = buildRockGeo(202);

    // ---- Build Dark Forest Undergrowth Bush/Fern Cluster (seals ground-level gaps between tree trunks!) ----
    const bushParts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 5; k++) {
      const card = new THREE.PlaneGeometry(2.8, 2.2);
      const a = (k / 5) * Math.PI * 2;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(Math.cos(a) * 0.35, 1.0, Math.sin(a) * 0.35),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.22, a, (k % 2 ? 0.18 : -0.18))),
        new THREE.Vector3(1, 1, 1)
      );
      card.applyMatrix4(m);
      bushParts.push(card);
    }
    const bushGeo = mergeGeos(bushParts);

    // ---- Wind-Swayed Grass Blade Geometry + Material ----
    const bladeGeo = new THREE.PlaneGeometry(0.048, 0.52, 1, 4);
    bladeGeo.translate(0, 0.26, 0);
    const bp = bladeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      const y = bp.getY(i), t = y / 0.52;
      bp.setX(i, bp.getX(i) * (1 - t * 0.92));
      bp.setZ(i, t * t * 0.13);
    }
    bladeGeo.computeVertexNormals();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0x22361a, roughness: 0.65, metalness: 0.02, side: THREE.DoubleSide,
    });
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.grassUniforms.uTime;
      shader.uniforms.uWind = this.grassUniforms.uWind;
      shader.uniforms.uPlayerPos = this.grassUniforms.uPlayerPos;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec2 uWind;\nuniform vec3 uPlayerPos;')
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vec4 instW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float h = clamp(position.y / 0.52, 0.0, 1.0);
          float sway = sin(uTime * 2.8 + instW.x * 0.45 + instW.z * 0.35) * 0.16 + 0.08;
          transformed.x += (uWind.x * 0.10 + sway) * h * h;
          transformed.z += (uWind.y * 0.10 + sway * 0.6) * h * h;
          vec2 toG = instW.xz - uPlayerPos.xz;
          float dP = length(toG);
          if (dP < 1.35 && dP > 0.01) {
            float push = (1.0 - dP / 1.35) * 0.42 * h;
            transformed.xz += normalize(toG) * push;
            transformed.y -= push * 0.35;
          }
        `);
    };

    // ---- Distribute 360 Trees, 128 Mossy Rocks, 176 Dark Bushes & 2,400 Grass Blades into 8 Frustum-Culled Radial Sectors! ----
    const SECTORS = 8;
    type InstEntry = { m: THREE.Matrix4; c: THREE.Color; shadow?: boolean };
    const secTrees: InstEntry[][][] = Array.from({ length: SECTORS }, () => [[], [], []]);
    const secRocksA: InstEntry[][] = Array.from({ length: SECTORS }, () => []);
    const secRocksB: InstEntry[][] = Array.from({ length: SECTORS }, () => []);
    const secBushes: InstEntry[][] = Array.from({ length: SECTORS }, () => []);
    const secGrass: InstEntry[][] = Array.from({ length: SECTORS }, () => []);
    const torchPositions: { pos: THREE.Vector3; inward: THREE.Vector3 }[] = [];

    const sectorOf = (angle: number) => {
      const a = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      return Math.min(SECTORS - 1, Math.floor((a / (Math.PI * 2)) * SECTORS));
    };

    const dummy = new THREE.Object3D();
    // 5 Dense Overlapping Concentric Tree Rings (360 trees total -> seals 100% of horizon & gets pitch-dark deeper in!)
    const rings = [
      { count: 24, r0: 17.6, r1: 20.6, dark: 1.00, sc0: 0.88, sc1: 1.15, shadow: true },
      { count: 48, r0: 20.8, r1: 27.5, dark: 0.56, sc0: 0.95, sc1: 1.28, shadow: true },
      { count: 78, r0: 27.5, r1: 36.5, dark: 0.28, sc0: 1.05, sc1: 1.45, shadow: false },
      { count: 100, r0: 36.5, r1: 48.0, dark: 0.13, sc0: 1.18, sc1: 1.62, shadow: false },
      { count: 110, r0: 47.5, r1: 62.0, dark: 0.05, sc0: 1.35, sc1: 1.85, shadow: false },
    ];
    for (let ri = 0; ri < rings.length; ri++) {
      const R = rings[ri];
      for (let i = 0; i < R.count; i++) {
        const ang = (i / R.count) * Math.PI * 2 + (rng() - 0.5) * (Math.PI * 2 / R.count) * 0.82;
        // Leave narrow shrine pathway gap ONLY right at the Torii Gate entrance (ring 0)
        if (ri === 0 && Math.abs(Math.sin(ang)) < 0.19 && Math.cos(ang) > 0.84) continue;
        const dist = R.r0 + rng() * (R.r1 - R.r0);
        const tx = Math.sin(ang) * dist;
        const tz = Math.cos(ang) * dist;
        const sc = R.sc0 + rng() * (R.sc1 - R.sc0);
        const scY = sc * (0.85 + rng() * 0.35);

        dummy.position.set(tx, -0.08, tz);
        dummy.rotation.set((rng() - 0.5) * 0.08, rng() * Math.PI * 2, (rng() - 0.5) * 0.08);
        dummy.scale.set(sc, scY, sc);
        dummy.updateMatrix();

        // Natural varied realistic tree bark tones (warm cedar brown, mahogany brown, mossy cypress, dark pine) darkening with depth!
        const barkTones = [
          [1.22, 0.88, 0.64], // warm cedar brown
          [0.95, 0.72, 0.56], // rich weathered brown
          [0.78, 0.74, 0.68], // mossy grey-brown cypress
          [1.08, 0.78, 0.55], // reddish Japanese Sugi bark
        ];
        const bt = barkTones[(i + ri) % barkTones.length];
        const jitter = 0.84 + rng() * 0.28;
        const shade = R.dark * jitter;
        const col = new THREE.Color(shade * bt[0], shade * bt[1], shade * bt[2]);
        const archIdx = (i + ri) % 3;
        secTrees[sectorOf(ang)][archIdx].push({ m: dummy.matrix.clone(), c: col, shadow: R.shadow });

        // Mount burning torches on inner-ring trees facing the arena
        if (ri === 0 && torchPositions.length < 12 && i % 2 === 0) {
          const inward = new THREE.Vector3(-tx, 0, -tz).normalize();
          const mountPos = new THREE.Vector3(tx, 2.35 + rng() * 0.45, tz).addScaledVector(inward, 0.55 * sc);
          torchPositions.push({ pos: mountPos, inward });
        }
      }
    }

    // 176 Dark Undergrowth Bushes & Ferns sealing low gaps between tree trunks
    for (let i = 0; i < 176; i++) {
      const ang = (i / 176) * Math.PI * 2 + (rng() - 0.5) * 0.18;
      if (Math.abs(Math.sin(ang)) < 0.15 && Math.cos(ang) > 0.88 && i < 60) continue;
      const dist = 17.8 + rng() * 34.0;
      const shade = Math.max(0.05, 0.88 - ((dist - 17.5) / 34.0) * 0.82);
      dummy.position.set(Math.sin(ang) * dist, -0.05, Math.cos(ang) * dist);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      const sx = 0.9 + rng() * 1.65;
      const sy = 0.75 + rng() * 1.45;
      dummy.scale.set(sx, sy, sx);
      dummy.updateMatrix();
      secBushes[sectorOf(ang)].push({ m: dummy.matrix.clone(), c: new THREE.Color(shade * 0.85, shade * 0.95, shade * 0.85) });
    }

    // 132 Mossy Craggy Basalt Boulders & Rock Outcrops (scenic muddy perimeter + forest roots!)
    this.rockColliders = [];
    for (let i = 0; i < 132; i++) {
      const inner = i < 24; // 24 scenic mossy boulders bordering the muddy battle arena
      const ang = inner ? (i / 24) * Math.PI * 2 + (rng() - 0.5) * 0.22 : rng() * Math.PI * 2;
      if (inner && Math.abs(Math.sin(ang)) < 0.20 && Math.cos(ang) > 0.85) continue; // keep Torii entry open
      const dist = inner ? (14.4 + rng() * 3.8) : (18.0 + rng() * 28.0);
      const rx = Math.sin(ang) * dist;
      const rz = Math.cos(ang) * dist;
      const sc = inner ? (0.48 + rng() * 0.92) : (0.65 + rng() * 1.85);
      const sy = sc * (0.55 + rng() * 0.65);

      dummy.position.set(rx, sy * 0.12 - 0.08, rz);
      dummy.rotation.set((rng() - 0.5) * 0.3, rng() * Math.PI * 2, (rng() - 0.5) * 0.3);
      dummy.scale.set(sc * (0.85 + rng() * 0.4), sy, sc * (0.85 + rng() * 0.4));
      dummy.updateMatrix();

      const shade = Math.max(0.12, 1.0 - Math.max(0, dist - 17.0) / 30.0);
      const col = new THREE.Color(shade * (0.88 + rng() * 0.22), shade * (0.90 + rng() * 0.20), shade * (0.94 + rng() * 0.18));
      const sec = sectorOf(ang);
      if (i % 2 === 0) secRocksA[sec].push({ m: dummy.matrix.clone(), c: col });
      else secRocksB[sec].push({ m: dummy.matrix.clone(), c: col });

      // Register physical collision cylinder for boulders inside playable arena rim!
      if (inner && dist < 17.2 && sc > 0.55) {
        this.rockColliders.push({ x: rx, z: rz, r: sc * 0.92 });
      }
      // Scatter 1-2 smaller mossy companion pebbles right beside large inner rocks
      if (inner && rng() > 0.35) {
        const pa = rng() * Math.PI * 2;
        const ps = sc * (0.28 + rng() * 0.26);
        dummy.position.set(rx + Math.cos(pa) * sc * 0.95, -0.04, rz + Math.sin(pa) * sc * 0.95);
        dummy.scale.set(ps * 1.2, ps * 0.65, ps);
        dummy.updateMatrix();
        secRocksB[sec].push({ m: dummy.matrix.clone(), c: col.clone() });
      }
    }

    // 2,400 Wind-Swayed Grass Blades partitioned cleanly across the 8 spatial sectors!
    const CLUMPS = 400;
    for (let c = 0; c < CLUMPS; c++) {
      const a = rng() * Math.PI * 2;
      const r = c < 50 ? (9.8 + rng() * 5.0) : (14.4 + rng() * 14.0);
      const cx = Math.sin(a) * r, cz = Math.cos(a) * r;
      const clumpScale = (c < 50 ? 0.65 : 0.95) + rng() * 0.85;
      const sec = sectorOf(a);
      const dark = Math.max(0.18, 1.0 - Math.max(0, r - 16) / 18);
      for (let b = 0; b < 6; b++) {
        dummy.position.set(cx + (rng() - 0.5) * 0.38, -0.02, cz + (rng() - 0.5) * 0.38);
        dummy.rotation.set((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35);
        const sc = clumpScale * (0.7 + rng() * 0.5);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        const cTmp = new THREE.Color().setHSL(0.26 + (rng() - 0.5) * 0.07, 0.32 + rng() * 0.18, (0.14 + rng() * 0.12) * dark);
        secGrass[sec].push({ m: dummy.matrix.clone(), c: cTmp });
      }
    }

    // Helper to build a sector InstancedMesh cleanly
    const makeInst = (geo: THREE.BufferGeometry, mat: THREE.Material, items: InstEntry[], castShadow = false, receiveShadow = true) => {
      if (!items.length) return null;
      const im = new THREE.InstancedMesh(geo, mat, items.length);
      for (let i = 0; i < items.length; i++) {
        im.setMatrixAt(i, items[i].m);
        im.setColorAt(i, items[i].c);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = castShadow;
      im.receiveShadow = receiveShadow;
      im.frustumCulled = false; // parent sector Group handles tight bounding-sphere frustum culling!
      return im;
    };

    // Assemble the 8 Spatial Frustum-Culled Sector Groups!
    this.sectors = [];
    for (let s = 0; s < SECTORS; s++) {
      const grp = new THREE.Group();
      for (let a = 0; a < 3; a++) {
        const items = secTrees[s][a];
        if (!items.length) continue;
        // Split inner shadow-casting trees from outer non-shadow dark trees for maximum shadow-map speed!
        const nearItems = items.filter((it) => it.shadow);
        const farItems = items.filter((it) => !it.shadow);
        if (nearItems.length) {
          const bNear = makeInst(treeArch[a].bark, barkMat, nearItems, true, true);
          const fNear = makeInst(treeArch[a].foliage, foliageMat, nearItems, true, true);
          if (fNear) fNear.customDepthMaterial = leafDepthMat;
          if (bNear) grp.add(bNear);
          if (fNear) grp.add(fNear);
        }
        if (farItems.length) {
          const bFar = makeInst(treeArch[a].bark, barkMat, farItems, false, false);
          const fFar = makeInst(treeArch[a].foliage, foliageMat, farItems, false, false);
          if (bFar) grp.add(bFar);
          if (fFar) grp.add(fFar);
        }
      }
      const rA = makeInst(rockGeoA, rockMat, secRocksA[s], true, true);
      const rB = makeInst(rockGeoB, rockMat, secRocksB[s], true, true);
      const bu = makeInst(bushGeo, foliageMat, secBushes[s], false, false);
      const gr = makeInst(bladeGeo, grassMat, secGrass[s], false, true);
      if (rA) grp.add(rA);
      if (rB) grp.add(rB);
      if (bu) grp.add(bu);
      if (gr) grp.add(gr);

      // Compute tight spatial bounding sphere for this 45° forest wedge!
      const midAng = ((s + 0.5) / SECTORS) * Math.PI * 2;
      const center = new THREE.Vector3(Math.sin(midAng) * 36.0, 7.5, Math.cos(midAng) * 36.0);
      const sphere = new THREE.Sphere(center, 31.5);
      this.scene.add(grp);
      this.sectors.push({ group: grp, sphere });
    }

    // Dark Distant Abyssal Forest Treeline Backdrop Ring (seals 100% of horizon behind the 5 rings of trees!)
    const wallGeo = new THREE.CylinderGeometry(64, 64, 24, 48, 1, true);
    const wp = wallGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < wp.count; i++) {
      const y = wp.getY(i);
      if (y > 0) {
        const ang = Math.atan2(wp.getX(i), wp.getZ(i));
        // Jagged organic treetop skyline silhouette!
        const peaks = Math.sin(ang * 19.0) * 2.4 + Math.cos(ang * 37.0) * 1.5 + Math.sin(ang * 61.0) * 0.9;
        wp.setY(i, y + peaks);
      }
    }
    wallGeo.computeVertexNormals();
    const wallMat = new THREE.MeshBasicMaterial({ color: 0x090d11, side: THREE.BackSide, fog: true });
    const forestWall = new THREE.Mesh(wallGeo, wallMat);
    forestWall.position.y = 10.5;
    this.scene.add(forestWall);

    // Build mounted Tree Torches with animated fire shaders + Frustum-Culled PointLights + embers!
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x1c1c20, roughness: 0.55, metalness: 0.85 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x2a1b12, roughness: 0.9 });
    const flameMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        uniform float uTime; varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          float sway = uv.y * uv.y;
          p.x += sin(uTime * 11.0 + position.y * 8.0) * 0.08 * sway;
          p.z += cos(uTime * 9.5 + position.y * 7.0) * 0.08 * sway;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform float uTime; varying vec2 vUv;
        void main() {
          float dx = (vUv.x - 0.5) * 2.0;
          float shape = 1.0 - smoothstep(0.0, 1.0 - vUv.y * 0.82, abs(dx));
          float flick = 0.85 + 0.15 * sin(uTime * 19.0 + vUv.y * 12.0);
          vec3 col = mix(vec3(1.0, 0.25, 0.02), vec3(1.0, 0.92, 0.48), (1.0 - vUv.y) * shape);
          float a = shape * (1.0 - smoothstep(0.55, 1.0, vUv.y)) * flick;
          gl_FragColor = vec4(col * 2.2, a);
        }`,
    });

    for (let i = 0; i < torchPositions.length; i++) {
      const { pos, inward } = torchPositions[i];
      const tg = new THREE.Group();
      tg.position.copy(pos);
      tg.lookAt(pos.clone().add(inward));
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.16), ironMat);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.022, 0.72, 6), woodMat);
      stick.position.set(0, 0.18, 0.22); stick.rotation.x = 0.42;
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.06, 0.16, 7, 1, true), ironMat);
      cage.position.set(0, 0.48, 0.36);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.065, 7, 6), new THREE.MeshBasicMaterial({ color: 0xffb84d }));
      core.position.set(0, 0.50, 0.36);
      const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.58, 2, 5), flameMat);
      flame.position.set(0, 0.72, 0.36);
      const flame2 = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.58, 2, 5), flameMat);
      flame2.position.set(0, 0.72, 0.36); flame2.rotation.y = Math.PI / 2;
      tg.add(bracket, stick, cage, core, flame, flame2);
      this.scene.add(tg);

      const lightPos = pos.clone().addScaledVector(inward, 0.65); lightPos.y += 1.05;
      const pl = new THREE.PointLight(0xe68438, 3.8, 12, 2.0);
      pl.position.copy(lightPos);
      this.scene.add(pl);
      this.torchLights.push({ group: tg, light: pl, pos: lightPos, baseInt: 3.8, phase: i * 1.7, flame });

      for (let e = 0; e < Math.floor(EMBER_COUNT / Math.max(1, torchPositions.length)); e++) {
        this.emberData.push({
          base: lightPos.clone(), pos: lightPos.clone(),
          life: Math.random() * 2.5, max: 1.5 + Math.random() * 2.0, spd: 0.7 + Math.random() * 1.4,
        });
      }
    }

    const eGeo = new THREE.BufferGeometry();
    eGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.emberData.length * 3), 3));
    this.embers = new THREE.Points(eGeo, new THREE.PointsMaterial({
      color: 0xff8a2b, size: 0.09, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.embers.frustumCulled = false;
    this.scene.add(this.embers);
  }

  /** Ultra-Soft Ethereal Low-Lying Forest Mist Banks (Neblina bem suave, zero bordas/manchas densas!) */
  private buildGroundMist() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, 256, 256);
    const gr = g.createRadialGradient(128, 134, 6, 128, 134, 118);
    gr.addColorStop(0.0, 'rgba(182, 196, 210, 0.16)');
    gr.addColorStop(0.42, 'rgba(158, 172, 186, 0.08)');
    gr.addColorStop(0.76, 'rgba(130, 144, 158, 0.02)');
    gr.addColorStop(1.0, 'rgba(110, 125, 140, 0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(128, 134, 118, 0, Math.PI * 2); g.fill();
    const mistTex = new THREE.CanvasTexture(cv);
    mistTex.colorSpace = THREE.SRGBColorSpace;

    const MIST_COUNT = 42;
    const mat = new THREE.MeshBasicMaterial({
      map: mistTex, transparent: true, opacity: 0.30, depthWrite: false, side: THREE.DoubleSide, fog: true,
    });
    this.mistMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, MIST_COUNT);
    this.mistMesh.frustumCulled = false;
    this.mistMesh.renderOrder = 1;
    const rng = mulberry32(4049);
    for (let i = 0; i < MIST_COUNT; i++) {
      const ang = (i / MIST_COUNT) * Math.PI * 2 + rng() * 0.4;
      const dist = i < 10 ? (11.0 + rng() * 7.5) : (17.5 + rng() * 24.0);
      this.mistData.push({
        x: Math.sin(ang) * dist,
        y: 0.9 + rng() * 1.8,
        z: Math.cos(ang) * dist,
        sx: 8.5 + rng() * 9.5,
        sy: 3.0 + rng() * 2.8,
        phase: rng() * Math.PI * 2,
        spd: 0.16 + rng() * 0.26,
      });
    }
    this.scene.add(this.mistMesh);
  }

  /**
   * True Camera Frustum Culling ("renderizar apenas o que vê"):
   * - Hides all forest/rock/bush/grass sectors outside camera FOV (~70% geometry skipped!)
   * - Activates ONLY the 3 closest visible Torch PointLights (massive GPU fragment speedup!)
   * - Billboards drifting ground fog banks toward camera cleanly!
   */
  cullWithCamera(camera: THREE.Camera) {
    camera.updateMatrixWorld();
    this.projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreenMat);

    for (const sec of this.sectors) {
      sec.group.visible = this.frustum.intersectsSphere(sec.sphere);
    }
    if (this.toriiGroup) {
      this.toriiGroup.visible = this.frustum.intersectsSphere(this.toriiSphere);
    }

    // Frustum-cull tree torches & cap active PointLights to the 3 nearest visible torches!
    const camPos = camera.position;
    const visibleLights: { t: Environment['torchLights'][number]; d2: number }[] = [];
    const sph = new THREE.Sphere();
    for (const t of this.torchLights) {
      sph.set(t.pos, 1.4);
      const vis = this.frustum.intersectsSphere(sph);
      t.group.visible = vis;
      t.light.visible = false;
      if (vis) {
        const d2 = camPos.distanceToSquared(t.pos);
        if (d2 < 32 * 32) visibleLights.push({ t, d2 });
      }
    }
    visibleLights.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < Math.min(3, visibleLights.length); i++) {
      visibleLights[i].t.light.visible = true;
    }

    // Orient drifting ground mist banks gently toward camera (and hide any behind camera!)
    const camQ = camera.quaternion;
    const mSph = new THREE.Sphere();
    for (let i = 0; i < this.mistData.length; i++) {
      const m = this.mistData[i];
      const mx = m.x + Math.sin(this.mudUniforms.uTime.value * m.spd + m.phase) * 2.6;
      const mz = m.z + Math.cos(this.mudUniforms.uTime.value * m.spd * 0.8 + m.phase) * 2.2;
      mSph.set(this.mistDummy.position.set(mx, m.y, mz), m.sx * 0.55);
      if (!this.frustum.intersectsSphere(mSph) || camPos.distanceToSquared(this.mistDummy.position) < 4.5 * 4.5) {
        this.mistDummy.scale.setScalar(0.0001);
      } else {
        this.mistDummy.quaternion.copy(camQ);
        this.mistDummy.scale.set(m.sx, m.sy, 1);
      }
      this.mistDummy.updateMatrix();
      this.mistMesh.setMatrixAt(i, this.mistDummy.matrix);
    }
    this.mistMesh.instanceMatrix.needsUpdate = true;
  }

  private buildToriiGate() {
    // Weathered crimson-black Japanese Torii shrine gate framing the moonlit entrance
    const g = new THREE.Group();
    g.position.set(0, 0, 18.8);
    const wood = new THREE.MeshStandardMaterial({ color: 0x3b1210, roughness: 0.78, metalness: 0.08 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x121215, roughness: 0.82 });
    for (const sx of [-2.6, 2.6]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.29, 6.2, 12), wood);
      p.position.set(sx, 3.1, 0); p.castShadow = p.receiveShadow = true; g.add(p);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.7, 10), dark);
      base.position.set(sx, 0.35, 0); g.add(base);
    }
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.38, 0.62), dark);
    kasagi.position.set(0, 6.25, 0); kasagi.castShadow = true; g.add(kasagi);
    const shimaki = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.28, 0.48), wood);
    shimaki.position.set(0, 5.92, 0); g.add(shimaki);
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.26, 0.34), wood);
    nuki.position.set(0, 4.95, 0); g.add(nuki);
    const gakuzuka = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.95, 0.22), dark);
    gakuzuka.position.set(0, 5.45, 0); g.add(gakuzuka);
    this.toriiGroup = g;
    this.scene.add(g);
  }

  private buildRain() {
    this.rainPos = new Float32Array(RAIN_COUNT * 2 * 3);
    for (let i = 0; i < RAIN_COUNT; i++) {
      const close = i < RAIN_COUNT * 0.55;
      const spread = close ? 22 : 44;
      this.rainData.push({
        x: (Math.random() - 0.5) * spread,
        y: Math.random() * 17,
        z: (Math.random() - 0.5) * spread,
        spd: (close ? 14 : 18) + Math.random() * 11,
        len: (close ? 0.28 : 0.45) + Math.random() * 0.52,
        driftX: (Math.random() - 0.5) * 1.6,
        driftZ: (Math.random() - 0.5) * 1.6,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xa4c4eb, transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.rainLines = new THREE.LineSegments(geo, mat);
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    // Random raindrop splash spray bouncing off the wet mud all around the player!
    const sPos = new Float32Array(RAIN_SPLASH_COUNT * 3);
    for (let i = 0; i < RAIN_SPLASH_COUNT; i++) {
      this.rainSplashData.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: Math.random() * 0.3 });
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    this.rainSplashes = new THREE.Points(sGeo, new THREE.PointsMaterial({
      color: 0x9ec0e8, size: 0.055, transparent: true, opacity: 0.52, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.rainSplashes.frustumCulled = false;
    this.scene.add(this.rainSplashes);
  }

  update(dt: number, time: number, focusPos: THREE.Vector3) {
    // 1. Dynamic Weather Cycle: Atmospheric Rain gradually stops -> Clouds part -> Golden Sun + Moving Cloud Shadows!
    this.weatherTime += dt;
    // Cycles naturally every 72s (starts rainy ~15s -> clears smoothly into radiant sunshine ~34s -> storm gathers again!)
    const autoSun = THREE.MathUtils.smoothstep(Math.sin((this.weatherTime - 16) * (Math.PI * 2 / 72)), -0.35, 0.55);
    const targetSun = this.weatherOverride !== null ? this.weatherOverride : autoSun;
    this.sunFactor = THREE.MathUtils.lerp(this.sunFactor, targetSun, Math.min(1, dt * 0.65));

    // Gently shift sun angle across the pine canopy
    const sunAz = -0.45 + Math.sin(time * 0.015) * 0.15;
    this.sunDir.set(Math.sin(sunAz), 0.28 + this.sunFactor * 0.08, Math.cos(sunAz)).normalize();

    const gust = (0.65 + 0.75 * Math.sin(time * 0.42) + 0.45 * Math.sin(time * 1.73)) * (1.0 - this.sunFactor * 0.48);
    const windDir = time * 0.19 + Math.sin(time * 0.31) * 0.85;
    this.wind.x = Math.cos(windDir) * 2.6 * gust;
    this.wind.z = Math.sin(windDir) * 2.0 * gust + 0.4;
    this.wind.strength = gust;
    // Rain smoothly slows down & stops completely as sun emerges!
    const rainWave = 0.75 + 0.25 * Math.sin(time * 0.37);
    this.wind.rainIntensity = Math.max(0, (1.0 - this.sunFactor * 1.18)) * rainWave;

    // Update sky, dynamic sun lighting, fog & moving cloud shadow uniforms!
    const skyU = (this.cloudDome.material as THREE.ShaderMaterial).uniforms;
    skyU.uTime.value = time;
    skyU.uSunFactor.value = this.sunFactor;
    skyU.uSunDir.value.copy(this.sunDir);

    this.sun.color.setRGB(
      THREE.MathUtils.lerp(0.88, 1.00, this.sunFactor),
      THREE.MathUtils.lerp(0.91, 0.92, this.sunFactor),
      THREE.MathUtils.lerp(0.96, 0.78, this.sunFactor)
    );
    this.sun.intensity = THREE.MathUtils.lerp(2.15, 2.95, this.sunFactor);
    this.hemiLight.color.setRGB(
      THREE.MathUtils.lerp(0.72, 0.68, this.sunFactor),
      THREE.MathUtils.lerp(0.78, 0.82, this.sunFactor),
      THREE.MathUtils.lerp(0.84, 0.94, this.sunFactor)
    );
    this.hemiLight.intensity = THREE.MathUtils.lerp(1.28, 1.52, this.sunFactor);
    this.bgColor.setRGB(
      THREE.MathUtils.lerp(0.21, 0.46, this.sunFactor),
      THREE.MathUtils.lerp(0.25, 0.49, this.sunFactor),
      THREE.MathUtils.lerp(0.29, 0.50, this.sunFactor)
    );
    this.fogObj.color.copy(this.bgColor);
    this.fogObj.density = THREE.MathUtils.lerp(0.022, 0.013, this.sunFactor);

    this.mudUniforms.uTime.value = time;
    this.mudUniforms.uRain.value = this.wind.rainIntensity;
    this.mudUniforms.uSun.value = this.sunFactor;
    this.outerCloudUniforms.uTime.value = time;
    this.outerCloudUniforms.uSun.value = this.sunFactor;
    this.grassUniforms.uTime.value = time;
    this.grassUniforms.uWind.value.set(this.wind.x, this.wind.z);
    this.grassUniforms.uPlayerPos.value.copy(focusPos);

    // 2. Slow mud relaxation ONLY on R & G channels (tracks stay crisp ~90s, NEVER wipes blood B or puddles A!)
    this.relaxAccum += dt;
    if (this.relaxAccum > 1.25 && this.activeMaxX >= this.activeMinX) {
      this.relaxAccum = 0;
      const d = this.mudData;
      const x0 = this.activeMinX, x1 = this.activeMaxX;
      const y0 = this.activeMinY, y1 = this.activeMaxY;
      let any = false;
      for (let py = y0; py <= y1; py++) {
        let rowOff = (py * MUD_RES + x0) * 4;
        for (let px = x0; px <= x1; px++, rowOff += 4) {
          if (d[rowOff] > 0) { d[rowOff] = Math.max(0, d[rowOff] - 2); any = true; }
          if (d[rowOff + 1] > 0) { d[rowOff + 1] = Math.max(0, d[rowOff + 1] - 2); any = true; }
        }
      }
      if (any) this.markDirty(x0, y0, x1, y1);
    }
    this.flushMudDirty();

    // 3. Update mud splash particles
    let sDirty = false;
    for (let i = 0; i < MAX_SPLASH; i++) {
      const s = this.splashes[i];
      if (s.life <= 0) continue;
      sDirty = true;
      s.life -= dt;
      if (s.life <= 0 || s.pos.y < 0.01) {
        s.life = 0;
        this.dummy.position.set(0, -50, 0); this.dummy.scale.setScalar(0.001); this.dummy.updateMatrix();
        this.mudSplashMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      s.vel.y -= 11.5 * dt;
      s.pos.addScaledVector(s.vel, dt);
      this.dummy.position.copy(s.pos);
      this.dummy.scale.setScalar(s.sz * (s.life / s.max));
      this.dummy.updateMatrix();
      this.mudSplashMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (sDirty) this.mudSplashMesh.instanceMatrix.needsUpdate = true;

    // 4. Dynamic rain smoothly stops when sun breaks through!
    const rInt = this.wind.rainIntensity;
    this.rainLines.visible = rInt > 0.02;
    this.rainSplashes.visible = rInt > 0.05;
    (this.rainLines.material as THREE.LineBasicMaterial).opacity = 0.34 * rInt;
    (this.rainSplashes.material as THREE.PointsMaterial).opacity = 0.50 * rInt;

    if (this.rainLines.visible) {
      const rp = this.rainPos;
      const activeCount = Math.floor(RAIN_COUNT * Math.min(1, rInt * 1.15));
      for (let i = 0; i < RAIN_COUNT; i++) {
        const b = i * 6;
        if (i >= activeCount) {
          rp[b + 1] = -50; rp[b + 4] = -50;
          continue;
        }
        const r = this.rainData[i];
        const vx = this.wind.x * 1.55 + r.driftX;
        const vz = this.wind.z * 1.55 + r.driftZ;
        r.y -= r.spd * dt;
        r.x += vx * dt;
        r.z += vz * dt;
        if (r.y < 0.02) {
          const close = i < RAIN_COUNT * 0.55;
          const spread = close ? 22 : 44;
          r.y = 12 + Math.random() * 7;
          r.x = focusPos.x + (Math.random() - 0.5) * spread;
          r.z = focusPos.z + (Math.random() - 0.5) * spread;
          r.spd = (close ? 14 : 18) + Math.random() * 11;
          r.len = (close ? 0.26 : 0.44) + Math.random() * 0.50;
        }
        const slope = r.len / Math.max(8, r.spd);
        rp[b] = r.x; rp[b + 1] = r.y; rp[b + 2] = r.z;
        rp[b + 3] = r.x - vx * slope; rp[b + 4] = r.y + r.len; rp[b + 5] = r.z - vz * slope;
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    if (this.rainSplashes.visible) {
      const spAttr = this.rainSplashes.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < RAIN_SPLASH_COUNT; i++) {
        const s = this.rainSplashData[i];
        s.life -= dt;
        if (s.life <= 0) {
          s.life = 0.14 + Math.random() * 0.22;
          s.x = focusPos.x + (Math.random() - 0.5) * 18;
          s.z = focusPos.z + (Math.random() - 0.5) * 18;
          s.y = 0.02;
          s.vx = (Math.random() - 0.5) * 1.4;
          s.vy = 0.8 + Math.random() * 1.3;
          s.vz = (Math.random() - 0.5) * 1.4;
        } else {
          s.vy -= 9.5 * dt;
          s.x += s.vx * dt; s.y = Math.max(0.01, s.y + s.vy * dt); s.z += s.vz * dt;
        }
        spAttr.setXYZ(i, s.x, s.y, s.z);
      }
      spAttr.needsUpdate = true;
    }

    // 5. Flickering tree torches + drifting embers
    for (const tl of this.torchLights) {
      const flk = 0.82 + 0.22 * Math.sin(time * 13.7 + tl.phase) + 0.14 * Math.sin(time * 27.3 + tl.phase * 2.1);
      tl.light.intensity = tl.baseInt * flk;
      (tl.flame.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
    }
    const ep = this.embers.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.emberData.length; i++) {
      const e = this.emberData[i];
      e.life -= dt;
      if (e.life <= 0) {
        e.life = e.max;
        e.pos.copy(e.base).add(new THREE.Vector3((Math.random() - 0.5) * 0.2, 0, (Math.random() - 0.5) * 0.2));
      } else {
        e.pos.y += e.spd * dt;
        e.pos.x += (this.wind.x * 0.45 + Math.sin(time * 4 + i) * 0.35) * dt;
        e.pos.z += (this.wind.z * 0.45 + Math.cos(time * 3.5 + i) * 0.35) * dt;
      }
      ep.setXYZ(i, e.pos.x, e.pos.y, e.pos.z);
    }
    ep.needsUpdate = true;

    // Track wide high-res shadow frustum aligned with dynamic sun so perimeter tree trunks & dappled leaves cast rich shadows!
    this.sun.position.set(
      focusPos.x + this.sunDir.x * 28,
      Math.max(10, this.sunDir.y * 32),
      focusPos.z + this.sunDir.z * 28
    );
    this.sun.target.position.copy(focusPos);
  }
}
