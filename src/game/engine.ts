import * as THREE from 'three';
import { ALL_BLADES, Assets, BLADE_LABEL, BladeId, KAGURABACHI_BLADES, LimbId, XrayZone } from './assets';
import { SoundFX } from './audio';
import { Environment } from './environment';
import { Fighter, HitReport, WeaponType, World, emptyCmd } from './fighter';
import { GoreManager, SeveredPiece, XrayEvent } from './gore';
import { PostFX } from './postfx';

export interface LockMarker {
  x: number;
  y: number;
  label: string;
  limb: LimbId;
  enemyName: string;
  vitalIndex: number;
  totalVitals: number;
}

export interface Hud {
  hp: number; posture: number; armed: boolean; weapon: WeaponType; state: string; clip: string; combo: number;
  fps: number; tris: number; calls: number; geoms: number;
  enemies: { name: string; hp: number; posture: number; state: string; dist: number; weapon: WeaponType; bleeding: boolean }[];
  prompt: string; log: string[]; wave: number; kills: number; dead: boolean;
  weights: [string, number][]; lastSelect: string; showHit: boolean; showSkel: boolean; mem: number; eventTime: string;
  pointerLocked: boolean; lockOn: boolean; bleeding: number; forceCrit: boolean;
  xray: XrayEvent | null; modelType: 'ronin' | 'warrior' | 'mannequin'; muted: boolean; inCutscene: boolean;
  lockMarker: LockMarker | null; bladeId: BladeId; bladeLabel: string;
}

const VITAL_POINTS: { limb: LimbId; bone: string; label: string }[] = [
  { limb: 'torso_upper', bone: 'spine_02',   label: 'TRONCO / CORAÇÃO' },
  { limb: 'head',        bone: 'neck_01',    label: 'PESCOÇO / CRÂNIO' },
  { limb: 'torso_lower', bone: 'pelvis',     label: 'PELVE / TESTÍCULOS' },
  { limb: 'arm_l',       bone: 'lowerarm_l', label: 'BRAÇO ESQ. / ARTICULAÇÃO' },
  { limb: 'arm_r',       bone: 'lowerarm_r', label: 'BRAÇO DIR. / ARMA' },
  { limb: 'leg_l',       bone: 'calf_l',     label: 'PERNA ESQ. / JOELHO' },
  { limb: 'leg_r',       bone: 'calf_r',     label: 'PERNA DIR. / JOELHO' },
  { limb: 'foot_l',      bone: 'foot_l',     label: 'TORNOZELO / ARTICULAÇÃO' },
];

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

const XRAY_COPY: Record<XrayZone, { title: string; sub: string }> = {
  head: { title: 'PESCOÇO & VÉRTEBRAS CERVICAIS', sub: 'Artéria carótida seccionada · Decapitação' },
  skull: { title: 'CRÂNIO PARTIDO AO MEIO', sub: 'Calota craniana rachada pela lâmina · Hemorragia cerebral' },
  torso: { title: 'CAIXA TORÁCICA & CORAÇÃO', sub: 'Costelas partidas · Órgãos internos perfurados' },
  groin: { title: 'PELVE & REGIÃO GENITAL', sub: 'Sínfise púbica estilhaçada · Corte brutal na virilha' },
  arm: { title: 'ÚMERO & ANTEBRAÇO', sub: 'Artéria braquial rompida · Braço decepado' },
  leg: { title: 'FÊMUR & JOELHO', sub: 'Artéria femoral cortada · Perna decepada' },
  foot: { title: 'TORNOZELO & TENDÃO DE AQUILES', sub: 'Ossos do pé e tornozelo seccionados' },
};

interface AfterimageGhost {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  life: number;
  max: number;
}

/** Persistent baked soft-body ragdoll corpse that accumulates FOREVER and bends/flops flexibly when walked on! */
interface CorpseBody {
  group: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  angVel: number;
  radius: number;
  mudCd: number;
  sphere: THREE.Sphere;
  // Soft-body flexible limb/torso spring uniforms (corpses bend & squish like limp dead weight, never stiff statues!)
  softU: {
    uPushLocal: { value: THREE.Vector3 };
    uPushVec: { value: THREE.Vector3 };
    uFlop: { value: THREE.Vector3 };
    uSquash: { value: number };
  };
  flopVel: THREE.Vector3;
  squash: number;
  pushDecay: number;
}

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 1, 0.08, 220);
  env: Environment;
  gore: GoreManager;
  postfx: PostFX;
  sfx = new SoundFX();

  player!: Fighter;
  playerModel: 'ronin' | 'warrior' | 'mannequin' = 'ronin';
  enemies: Fighter[] = [];
  keys = new Set<string>();
  pressedEdge = new Set<string>();
  lastWTap = 0;
  sprintActive = false;
  mouse = { l: false, r: false, dragging: false };
  pointerLocked = false;
  lockOnActive = false;
  vitalIdx = 0;
  private lastFootSfxT = 0;

  // 360 Cinematic Camera state
  camYaw = 0;
  prevCamYaw = 0;
  camPitch = 0.16;
  camDist = 2.85;
  camRoll = 0;
  camFov = 50;
  camPosSmooth = new THREE.Vector3();
  camLookSmooth = new THREE.Vector3();
  shakeA = 0;
  hsT = 0;
  slowMoT = 0;
  parrySlowT = 0;
  slowMoTarget: Fighter | null = null;
  decapHead: SeveredPiece | null = null;
  xrayCutPoint = new THREE.Vector3();
  xrayCamAngle = 0;
  xrayEvent: XrayEvent | null = null;
  heartbeatT = 0;

  clock = new THREE.Clock();
  raf = 0;
  wave = 0;
  kills = 0;
  waveTimer = 0;
  logs: string[] = [];

  fx!: THREE.Points;
  fxData: { v: THREE.Vector3; life: number; max: number }[] = [];
  trails = new Map<Fighter, { mesh: THREE.Mesh; pts: THREE.Vector3[]; lastMudT: number; prevTip: THREE.Vector3; hasPrevTip: boolean }>();
  ghosts: AfterimageGhost[] = [];
  corpses: CorpseBody[] = [];
  private cullFrustum = new THREE.Frustum();
  private cullMat = new THREE.Matrix4();

  dbg = new THREE.Group();
  showHit = false;
  showSkel = false;
  skelHelpers: THREE.SkeletonHelper[] = [];
  fpsAcc = 0; fpsN = 0; fps = 60;
  lockIdx = 0; hudT = 0; hud!: Hud;
  world: World;
  time = 0;
  onHud?: (h: Hud) => void;
  dispose: () => void;
  unbind?: () => void;

  constructor(public host: HTMLElement, public A: Assets) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(Math.max(2, host.clientWidth), Math.max(2, host.clientHeight));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping; // ACES Filmic applied inside PostFX final shader
    this.renderer.info.autoReset = false;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.cursor = 'crosshair';

    this.env = new Environment(this.scene, this.renderer, A);
    this.gore = new GoreManager(
      this.scene,
      (x, z, r) => this.env.paintBloodOnMud(x, z, r),
      (x, z, r, splashes) => this.env.deformMud(x, z, r, 0.85, splashes)
    );
    this.postfx = new PostFX(this.renderer, this.scene, this.camera);

    // Metallic sparks & slash glow particles
    const N = 260;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.fx = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.085, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.fx.frustumCulled = false;
    this.scene.add(this.fx);
    for (let i = 0; i < N; i++) this.fxData.push({ v: new THREE.Vector3(), life: 0, max: 1 });
    this.scene.add(this.dbg);

    this.world = {
      fighters: [],
      gore: this.gore,
      wind: this.env.wind,
      hitstop: (t) => { this.hsT = Math.max(this.hsT, t); },
      shake: (a) => { this.shakeA = Math.max(this.shakeA, a); },
      spark: (p, n, k) => this.spark(p, n, k),
      mudStep: (x, z, r, d, sp, v, yaw, isFoot, px, pz) => {
        this.env.deformMud(x, z, r, d, sp, v, yaw, isFoot, px, pz);
        // Gentle soft wet-mud footsteps on every step (walk & run!) with clean anti-spam cadence
        if (this.player && Math.hypot(x - this.player.pos.x, z - this.player.pos.z) < 8) {
          if (isFoot && (this.time - this.lastFootSfxT) > (sp >= 4 ? 0.16 : 0.24)) {
            this.lastFootSfxT = this.time;
            this.sfx.mudStep(sp >= 4, this.spatialAt(new THREE.Vector3(x, 0, z)));
          } else if (!isFoot && sp >= 4) {
            this.sfx.mudStep(true, this.spatialAt(new THREE.Vector3(x, 0, z)));
          }
        }
      },
      onSlashSwing: (f, heavy) => {
        if (f.isPlayer || f.dist(this.player) < 12) {
          const aid = f.atk?.id ?? '';
          const flurry = (f.atk?.info.step ?? 1) >= 3 || aid.includes('speed') || aid.includes('air');
          this.sfx.slash(heavy, f.weaponType === 'spear', flurry, this.spatialAt(f.pos));
        }
      },
      onDraw: (f) => {
        if (f.isPlayer || f.dist(this.player) < 12) this.sfx.draw(this.spatialAt(f.pos));
      },
      onHitLanded: (r) => this.handleHitReport(r),
      onBlock: (f, p, n, parry) => {
        this.spark(p, n, parry ? 'parry' : 'block');
        this.gore.spawnParrySparks(p, n, parry);
        this.sfx.metalClash(parry, this.spatialAt(p));
        if (parry && f.isPlayer) {
          // LEGENDARY CINEMATIC PARRY IMPACT FRAME + WEIGHTY CAMERA TREMOR + SLOW-MO COUNTER-EXECUTION!
          this.hsT = Math.max(this.hsT, 0.11);
          this.shakeA = Math.max(this.shakeA, 0.94);
          this.camFov = Math.min(56, this.camFov + 3.2);
          this.postfx.triggerParryImpactFrame(0.22);
          this.parrySlowT = 0.88;
        } else {
          // Tactile steel-clash camera tremor & subtle FOV recoil on every Block/Defense!
          this.hsT = Math.max(this.hsT, parry ? 0.08 : 0.044);
          this.shakeA = Math.max(this.shakeA, parry ? 0.68 : 0.44);
          this.camFov = Math.min(55, this.camFov + (parry ? 2.8 : 2.1));
          if (parry) this.postfx.triggerParryImpactFrame(0.14);
        }
      },
      onDash: (f) => {
        if (f.isPlayer) {
          this.sfx.dash();
          this.postfx.triggerDashDistortion(1.0);
          this.shakeA = Math.max(this.shakeA, 0.22);
        }
      },
      spawnAfterimage: (mesh, color) => this.spawnAfterimage(mesh, color),
      log: (m) => this.log(m),
      attackToken: null,
      time: 0,
      forceCritNext: false,
    };

    this.spawnPlayer();
    this.nextWave();
    this.bindInput();

    const onResize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      this.renderer.setSize(w, h);
      this.postfx.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    };
    onResize();
    window.addEventListener('resize', onResize);
    this.loop();

    this.dispose = () => {
      cancelAnimationFrame(this.raf);
      window.removeEventListener('resize', onResize);
      this.unbind?.();
      this.postfx.dispose();
      this.renderer.dispose();
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      host.removeChild(this.renderer.domElement);
    };
  }

  log(m: string) {
    this.logs.unshift(m);
    this.logs.length = Math.min(this.logs.length, 7);
  }

  /** Compute 3D stereo pan (-1..+1) and camera distance for immersive forest acoustics! */
  private spatialAt(worldPos: THREE.Vector3): { pan: number; dist: number } {
    const rel = worldPos.clone().sub(this.camera.position);
    const dist = rel.length();
    if (dist < 0.05) return { pan: 0, dist: 0 };
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    return { pan: THREE.MathUtils.clamp(rel.dot(right) / dist, -0.85, 0.85), dist };
  }

  private handleHitReport(r: HitReport) {
    const n = r.attacker.pos.clone().sub(r.victim.pos).setY(0).normalize();
    const sp = this.spatialAt(r.point);
    const isCutsceneHit = r.critical || r.dismembered || r.attacker.state === 'exec';
    // 1. Violent pressurized Blood Spray + misty Air-Cut Arc + Camera Lens Blood Splatter on EVERY cut!
    const count = r.dismembered ? 165 : r.critical ? 120 : r.heavy ? 85 : 52;
    const power = r.dismembered ? 1.75 : r.critical ? 1.50 : r.heavy ? 1.25 : 0.95;
    this.gore.spawnBloodSpray(r.point, r.sweepDir, count, power);
    this.gore.spawnBloodSlashArc(r.point, r.sweepDir, r.heavy || r.critical ? 1.30 : 0.95);
    this.spark(r.point, n, 'hit');
    this.sfx.fleshCut(r.heavy || r.critical, sp, isCutsceneHit);
    // Cutscene / X-Ray / Dismemberment impacts splash dramatic dark dripping blood onto the camera borders!
    const distToCam = r.point.distanceTo(this.camera.position);
    if (r.critical || r.dismembered) {
      this.postfx.splatterLens(r.fullBodyDismembered ? 1.0 : (r.dismembered ? 0.92 : 0.80), true);
    } else if (distToCam < 7.5 && r.heavy) {
      this.postfx.splatterLens(0.24, false);
    }

    // 2. Impact Frame & Shake (brief punchy hitstop -> silky cinematic slow-mo player follow-through!)
    if (r.critical || r.dismembered) {
      this.hsT = Math.max(this.hsT, r.dismembered ? 0.075 : 0.055);
      this.shakeA = Math.max(this.shakeA, r.dismembered ? 1.15 : 0.82);
      this.postfx.triggerImpactFrame(r.dismembered ? 0.10 : 0.08, true);
      this.sfx.boneCrack(sp, !!r.fullBodyDismembered);

      // DECAPITATION CINEMATIC: launch the spinning severed head past the player & right across the camera lens pouring blood underneath!
      if (r.headPiece) {
        this.decapHead = r.headPiece;
        const camDir = this.camera.position.clone().sub(r.headPiece.pos);
        camDir.y = 0;
        if (camDir.lengthSq() < 0.01) camDir.set(0, 0, -1);
        camDir.normalize();
        const sideVec = new THREE.Vector3(-camDir.z, 0, camDir.x).multiplyScalar(Math.random() < 0.5 ? 0.38 : -0.38);
        const flyDir = camDir.add(sideVec).normalize();
        // Arc right past the player & sweeping close past the camera foreground!
        r.headPiece.vel.set(flyDir.x * 3.85, 2.55, flyDir.z * 3.85);
      }

      // Trigger ultra-cinematic slow-mo cutscene where the player glides smoothly & severed limbs fly & crash onto the mud!
      if (r.attacker.isPlayer || r.dismembered) {
        const copy = r.fullBodyDismembered
          ? { title: 'CORTE TOTAL — DESMEMBRAMENTO COMPLETO', sub: 'Cabeça, braços e pernas decepados em câmera lenta' }
          : XRAY_COPY[r.zone];
        const slashAngle = Math.atan2(r.sweepDir.y, Math.hypot(r.sweepDir.x, r.sweepDir.z)) * (180 / Math.PI) + (Math.random() - 0.5) * 24;
        const dur = r.fullBodyDismembered ? 2.55 : (r.headPiece ? 2.15 : 1.85);
        this.xrayEvent = {
          zone: r.zone,
          limb: r.limb,
          title: copy.title,
          subtitle: copy.sub,
          dismembered: r.dismembered,
          hemorrhage: r.hemorrhage,
          slashAngle,
          timer: dur,
          duration: dur,
        };
        this.slowMoT = dur;
        this.slowMoTarget = r.victim;
        this.xrayCutPoint.copy(r.point);
        this.xrayCamAngle = Math.atan2(r.victim.pos.x - r.attacker.pos.x, r.victim.pos.z - r.attacker.pos.z) + (Math.random() < 0.5 ? 1.05 : -1.05);
        this.log(`RAIO-X 3D: ${copy.title}${r.dismembered ? ' [CORTADO!]' : ''}`);
      }
    } else if (r.heavy) {
      this.hsT = Math.max(this.hsT, 0.075);
      this.shakeA = Math.max(this.shakeA, 0.58);
      this.postfx.triggerImpactFrame(0.075, false);
    } else {
      this.hsT = Math.max(this.hsT, 0.038);
      this.shakeA = Math.max(this.shakeA, 0.25);
    }

    // If player got hit heavily -> camera shakes red!
    if (r.victim.isPlayer) {
      this.shakeA = Math.max(this.shakeA, r.heavy ? 1.1 : 0.55);
      this.postfx.bloodLevel = Math.max(this.postfx.bloodLevel, r.hemorrhage ? 0.92 : 0.52);
    }
  }

  /** Ghostly 3D afterimage frozen in pose distorting the air during dash/dodge! */
  spawnAfterimage(srcMesh: THREE.SkinnedMesh, colorHex: number) {
    srcMesh.updateMatrixWorld(true);
    srcMesh.skeleton.update();
    const srcPos = srcMesh.geometry.attributes.position as THREE.BufferAttribute;
    const srcIdx = srcMesh.geometry.index!;
    // Subsample every 2nd triangle for blistering 60fps ghost baking
    const triCount = Math.floor(srcIdx.count / 3);
    const outP: number[] = [];
    const outN: number[] = [];
    const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();

    for (let t = 0; t < triCount; t += 2) {
      const i0 = srcIdx.getX(t * 3), i1 = srcIdx.getX(t * 3 + 1), i2 = srcIdx.getX(t * 3 + 2);
      v0.fromBufferAttribute(srcPos, i0); srcMesh.applyBoneTransform(i0, v0); v0.applyMatrix4(srcMesh.matrixWorld);
      v1.fromBufferAttribute(srcPos, i1); srcMesh.applyBoneTransform(i1, v1); v1.applyMatrix4(srcMesh.matrixWorld);
      v2.fromBufferAttribute(srcPos, i2); srcMesh.applyBoneTransform(i2, v2); v2.applyMatrix4(srcMesh.matrixWorld);
      e1.subVectors(v1, v0); e2.subVectors(v2, v0); fn.crossVectors(e1, e2).normalize();
      outP.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
      outN.push(fn.x, fn.y, fn.z, fn.x, fn.y, fn.z, fn.x, fn.y, fn.z);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(outP, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(outN, 3));

    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uAlpha: { value: 0.72 },
        uTime: { value: this.time },
      },
      vertexShader: `
        uniform float uTime; uniform float uAlpha;
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec3 p = position;
          // Air-ripple distortion stretching ghost slightly as it dissipates
          float fade = 1.0 - uAlpha;
          p.x += sin(p.y * 14.0 + uTime * 22.0) * 0.045 * fade;
          p.z += cos(p.y * 12.0 + uTime * 19.0) * 0.045 * fade;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uAlpha;
        varying vec3 vN; varying vec3 vV;
        void main() {
          float fres = pow(max(0.0001, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 1.5);
          vec3 col = mix(uColor * 0.45, vec3(0.95, 0.98, 1.0), fres * 0.75);
          gl_FragColor = vec4(col, (0.14 + fres * 0.75) * uAlpha);
        }`,
    });
    const mesh = new THREE.Mesh(g, mat);
    this.scene.add(mesh);
    this.ghosts.push({ mesh, mat, life: 0.40, max: 0.40 });
  }

  spark(p: THREE.Vector3, n: THREE.Vector3, kind: 'hit' | 'block' | 'parry') {
    const pos = this.fx.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.fx.geometry.attributes.color as THREE.BufferAttribute;
    const c = kind === 'hit' ? [1.0, 0.22, 0.14] : kind === 'block' ? [1.0, 0.85, 0.45] : [0.55, 0.94, 1.0];
    const cnt = kind === 'parry' ? 68 : 34;
    let k = 0;
    for (let i = 0; i < this.fxData.length && k < cnt; i++) {
      const d = this.fxData[i];
      if (d.life > 0) continue;
      k++;
      d.life = d.max = rnd(0.22, 0.58);
      d.v.set(rnd(-1, 1), rnd(-0.15, 1.3), rnd(-1, 1)).addScaledVector(n, 1.5).multiplyScalar(rnd(2.0, 5.8));
      pos.setXYZ(i, p.x, p.y, p.z);
      col.setXYZ(i, c[0], c[1], c[2]);
    }
  }

  updateFx(dt: number) {
    const pos = this.fx.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.fx.geometry.attributes.color as THREE.BufferAttribute;
    this.fxData.forEach((d, i) => {
      if (d.life <= 0) { pos.setY(i, -50); return; }
      d.life -= dt;
      d.v.y -= 9.5 * dt;
      pos.setXYZ(i, pos.getX(i) + d.v.x * dt, Math.max(0.02, pos.getY(i) + d.v.y * dt), pos.getZ(i) + d.v.z * dt);
      const f = Math.max(0, d.life / d.max);
      col.setXYZ(i, col.getX(i) * (0.25 + 0.75 * f), col.getY(i) * (0.25 + 0.75 * f), col.getZ(i) * (0.25 + 0.75 * f));
    });
    pos.needsUpdate = true; col.needsUpdate = true;

    // Update dash afterimages
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const gh = this.ghosts[i];
      gh.life -= dt;
      if (gh.life <= 0) {
        this.scene.remove(gh.mesh);
        gh.mesh.geometry.dispose();
        gh.mat.dispose();
        this.ghosts.splice(i, 1);
      } else {
        gh.mat.uniforms.uAlpha.value = (gh.life / gh.max) * 0.72;
        gh.mat.uniforms.uTime.value = this.time;
      }
    }
  }

  addTrail(f: Fighter) {
    const N = 18;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    const uvs = new Float32Array(N * 2 * 2);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      uvs[i * 4] = u; uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u; uvs[i * 4 + 3] = 1;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(N * 2), 1));
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    // Natural Air-Shear Distortion Ribbon with organic wind wisps & subtle airborne blood mist (ZERO flat red!)
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uBlood: { value: 0 },
        uTint: { value: new THREE.Color(f.isPlayer ? 0xdbeaff : 0xe8c4b4) },
      },
      vertexShader: `
        attribute float alpha; varying float vA; varying vec2 vUv;
        void main() { vA = alpha; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: `
        uniform float uTime; uniform float uBlood; uniform vec3 uTint;
        varying float vA; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main() {
          // Soft razor-sharp outer tip edge + airy wispy fade toward hilt
          float tipEdge = pow(max(0.0001, vUv.y), 1.65) * smoothstep(1.0, 0.88, vUv.y);
          float tailFade = pow(max(0.0001, 1.0 - vUv.x), 1.45);
          // Swirling air-shear turbulence streaks along swing trajectory
          float turb = n(vec2(vUv.x * 14.0 - uTime * 9.0, vUv.y * 7.5)) * 0.65
                     + n(vec2(vUv.x * 28.0 - uTime * 14.0, vUv.y * 16.0)) * 0.35;
          float wisps = smoothstep(0.28, 0.85, turb);
          float razorCore = smoothstep(0.80, 0.96, vUv.y) * smoothstep(1.0, 0.94, vUv.y) * tailFade;
          // Subtle crimson air-mist filaments when blade is bloodied (never solid flat red!)
          float bloodStreak = smoothstep(0.56, 0.86, n(vec2(vUv.x * 22.0, vUv.y * 12.0 + 3.1))) * uBlood;
          vec3 airCol = mix(uTint * 0.85, vec3(1.0, 0.99, 0.97), razorCore * 0.85);
          vec3 col = mix(airCol, vec3(0.58, 0.04, 0.06), bloodStreak * 0.72);
          float alpha = (tipEdge * wisps * 0.36 + razorCore * 0.48 + bloodStreak * tipEdge * 0.28) * tailFade * vA;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.68));
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.trails.set(f, { mesh, pts: [], lastMudT: 0, prevTip: new THREE.Vector3(), hasPrevTip: false });
  }

  updateTrail(f: Fighter, dt = 1 / 60) {
    const t = this.trails.get(f);
    if (!t) return;
    const mat = t.mesh.material as THREE.ShaderMaterial;
    mat.uniforms.uBlood.value = f.bladeBlood;
    mat.uniforms.uTime.value = this.time;
    const a = f.atk;
    const active = f.state === 'attack' && a && !a.martial && a.wins.some((w) => f.st > w.windup + 0.01 && f.st < w.end + 0.14);
    const h = new THREE.Vector3(), tp = new THREE.Vector3();
    f.bladeSeg(h, tp);

    // BLADE-MUD FLUID SPLASH: when an active low sword/spear swing touches or slices near the wet mud,
    // fling a fluid rising wave of mud into the air & coat the blade with wet mud!
    if (active) {
      const midY = (h.y + tp.y) * 0.5;
      const touchesMud = tp.y < 0.44 || midY < 0.36;
      if (touchesMud && t.hasPrevTip && (this.time - t.lastMudT) > 0.032) {
        const bVel = tp.clone().sub(t.prevTip).divideScalar(Math.max(0.005, dt));
        if (bVel.lengthSq() > 2.2) {
          t.lastMudT = this.time;
          this.env.spawnBladeMudWave(tp.x, tp.z, t.prevTip.x, t.prevTip.z, bVel, !!a?.heavyTag);
          f.bladeMud = Math.min(1, f.bladeMud + (a?.heavyTag ? 0.42 : 0.24));
          if (f.isPlayer || f.dist(this.player) < 9) this.sfx.mudStep(true, this.spatialAt(tp));
        }
      }
      t.prevTip.copy(tp);
      t.hasPrevTip = true;
    } else {
      t.hasPrevTip = false;
    }

    h.lerp(tp, f.weaponType === 'spear' ? 0.32 : 0.22);
    if (active) { t.pts.unshift(h.clone(), tp.clone()); }
    else if (t.pts.length) { t.pts.pop(); t.pts.pop(); }
    const N = 18;
    if (t.pts.length > N * 2) t.pts.length = N * 2;
    const P = t.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const A = t.mesh.geometry.attributes.alpha as THREE.BufferAttribute;
    for (let i = 0; i < N; i++) {
      const hi = t.pts[i * 2], ti = t.pts[i * 2 + 1];
      const al = hi ? Math.pow(1 - i / N, 1.15) : 0;
      if (hi) { P.setXYZ(i * 2, hi.x, hi.y, hi.z); P.setXYZ(i * 2 + 1, ti.x, ti.y, ti.z); }
      else {
        const l = i > 0 ? i * 2 - 2 : 0;
        P.setXYZ(i * 2, P.getX(l), P.getY(l), P.getZ(l));
        P.setXYZ(i * 2 + 1, P.getX(l + 1), P.getY(l + 1), P.getZ(l + 1));
      }
      A.setX(i * 2, al); A.setX(i * 2 + 1, al);
    }
    P.needsUpdate = true; A.needsUpdate = true;
  }

  // ---- Actors
  spawnPlayer() {
    const p = new Fighter(this.A, this.world, this.playerModel);
    p.isPlayer = true;
    p.name = this.playerModel === 'mannequin' ? 'Manequim UE4' : (this.playerModel === 'warrior' ? 'Samurai' : 'Ronin');
    p.armed = true; // Start armed with Katana drawn for instant cinematic silhouette!
    p.pos.set(0, 0, -5.5);
    p.yaw = 0;
    this.player = p;
    this.scene.add(p.group);
    this.world.fighters.push(p);
    this.addTrail(p);
    this.camYaw = 0;
    this.prevCamYaw = 0;
  }

  togglePlayerModel(targetModel?: 'ronin' | 'warrior' | 'mannequin', targetWeapon?: WeaponType) {
    const nextCycle: 'ronin' | 'warrior' | 'mannequin' =
      this.playerModel === 'ronin' ? 'warrior' : (this.playerModel === 'warrior' ? 'mannequin' : 'ronin');
    const wantModel = targetModel ?? nextCycle;
    const wantWeapon = targetWeapon ?? this.player.weaponType;
    if (wantModel === this.playerModel) {
      if (this.player.weaponType !== wantWeapon) this.player.switchWeapon(wantWeapon);
      return;
    }
    const pos = this.player.pos.clone();
    const yaw = this.player.yaw;
    const hp = this.player.hp;
    this.scene.remove(this.player.group);
    const tr = this.trails.get(this.player);
    if (tr) { this.scene.remove(tr.mesh); this.trails.delete(this.player); }
    this.world.fighters = this.world.fighters.filter((f) => f !== this.player);
    this.playerModel = wantModel;
    const wantBlade = this.player?.bladeId ?? 'custom';
    this.spawnPlayer();
    this.player.pos.copy(pos);
    this.player.yaw = yaw;
    this.player.hp = hp;
    this.player.setWeapon('katana');
    this.player.setBlade(wantBlade);
    const label = wantModel === 'mannequin' ? 'Manequim UE4' : (wantModel === 'warrior' ? 'Guerreiro Samurai' : 'Ronin');
    this.log(`Equipado: ${label} (${BLADE_LABEL[wantBlade]})`);
  }

  cycleBlade(target?: BladeId) {
    const idx = ALL_BLADES.indexOf(this.player.bladeId);
    const next = target ?? ALL_BLADES[(idx + 1) % ALL_BLADES.length];
    this.player.setWeapon('katana');
    this.player.setBlade(next);
    this.sfx.draw(this.spatialAt(this.player.pos));
    this.log(`Lâmina equipada: ${BLADE_LABEL[next]}`);
  }

  equipLoadout(preset: 'ronin_katana' | 'ronin_enten' | 'warrior_katana' | 'mannequin_katana') {
    if (preset === 'ronin_katana') { this.togglePlayerModel('ronin', 'katana'); this.cycleBlade('custom'); }
    else if (preset === 'ronin_enten') { this.togglePlayerModel('ronin', 'katana'); this.cycleBlade('enten'); }
    else if (preset === 'warrior_katana') { this.togglePlayerModel('warrior', 'katana'); }
    else this.togglePlayerModel('mannequin', 'katana');
  }

  nextWave() {
    this.wave++;
    const n = Math.min(4, 1 + Math.ceil(this.wave / 1.5));
    const names = ['Manequim K1', 'Manequim K2', 'Manequim K3', 'Manequim K4', 'Manequim K5', 'Manequim K6'];
    for (let i = 0; i < n; i++) {
      // ALL opponents are Katana swordsmen wielding the 5 Kagurabachi Enchanted Blades (ZERO spear NPCs!)
      const blade = KAGURABACHI_BLADES[(this.kills + i + this.wave) % KAGURABACHI_BLADES.length];
      const e = new Fighter(this.A, this.world, 'mannequin', new THREE.Color(1.0, 1.0, 1.0));
      e.name = `${names[(this.kills + i) % names.length]} (${BLADE_LABEL[blade]})`;
      e.setWeapon('katana');
      e.setBlade(blade);
      e.armed = true;
      e.setLoco({ idle_combat: 1 }, 0.02);
      const a = (i / Math.max(1, n) - 0.5) * 1.5;
      e.pos.set(Math.sin(a) * 7.2, 0, 5.5 + Math.cos(a) * 2.2);
      e.yaw = Math.PI;
      e.hp = e.maxHp = 80 + this.wave * 12;
      e.dmgMul = 0.52 + this.wave * 0.06;
      e.ai.aggression = 0.8 + Math.random() * 0.5;
      e.ai.cd = rnd(1.0, 2.6);
      this.enemies.push(e);
      this.scene.add(e.group);
      this.world.fighters.push(e);
      this.addTrail(e);
    }
    this.log(`Onda ${this.wave}: ${n} espadachim(ns) com Lâminas Encantadas!`);
  }

  restart() {
    for (const f of [...this.world.fighters]) {
      this.scene.remove(f.group);
      const t = this.trails.get(f);
      if (t) this.scene.remove(t.mesh);
    }
    this.trails.clear();
    for (const c of this.corpses) {
      this.scene.remove(c.group);
      c.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          m.geometry.dispose();
        }
      });
    }
    this.corpses.length = 0;
    this.gore.clear();
    this.world.fighters.length = 0;
    this.enemies = [];
    this.wave = 0;
    this.kills = 0;
    this.xrayEvent = null;
    this.slowMoT = 0;
    this.parrySlowT = 0;
    this.spawnPlayer();
    this.nextWave();
  }

  // ---- Input & Cursor-Free 360° Pointer Lock
  requestLock() {
    this.sfx.unlock();
    const dom = this.renderer.domElement;
    if (document.pointerLockElement !== dom && dom.requestPointerLock) {
      try {
        const res = dom.requestPointerLock() as unknown as Promise<void> | undefined;
        res?.catch?.(() => {});
      } catch { /* ignore */ }
    }
  }

  bindInput() {
    const dom = this.renderer.domElement;
    const onPLChange = () => {
      this.pointerLocked = document.pointerLockElement === dom;
      dom.style.cursor = this.pointerLocked ? 'none' : 'crosshair';
    };
    const kd = (e: KeyboardEvent) => {
      this.sfx.unlock();
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'w') {
        const now = performance.now();
        if (now - this.lastWTap < 330) this.sprintActive = true;
        this.lastWTap = now;
      }
      this.keys.add(k);
      this.pressedEdge.add(k);
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' ', 'tab'].includes(k)) e.preventDefault();
      if (k === 'h') this.showHit = !this.showHit;
      if (k === 'b') this.toggleSkel();
      if (k === 'r' && !this.player.alive) this.restart();
      if (k === 'tab') {
        if (!this.lockOnActive) { this.lockOnActive = true; this.lockIdx = 0; this.vitalIdx = 0; }
        else { this.lockIdx++; if (this.enemies.filter((x) => x.alive).length <= 1) this.lockOnActive = false; }
      }
      if (k === 'e' && this.player.alive) {
        // Dual-smart E: execute if enemy is stunned/executable nearby; otherwise LOCK ON / UNLOCK vital-point targeting!
        const nearExec = this.enemies.find((en) => en.alive && (en.executable || (en.state === 'staggered' && en.staggerTimer > 0.1)) && en.dist(this.player) < 3.8);
        if (!nearExec) {
          this.lockOnActive = !this.lockOnActive;
          if (this.lockOnActive) {
            this.lockIdx = 0;
            this.vitalIdx = 0;
            this.log('Mira cravada — Scroll / Z muda o ponto vital!');
          } else {
            this.player.targetLimb = null;
          }
        }
      }
      if ((k === 'z' || (this.lockOnActive && (k === 'arrowup' || k === 'arrowdown'))) && this.lockOnActive) {
        this.cycleVitalPoint(k === 'arrowup' ? -1 : 1);
      }
      if (k === '1') this.equipLoadout('ronin_katana');
      if (k === '2') this.equipLoadout('ronin_enten');
      if (k === '3') this.equipLoadout('warrior_katana');
      if (k === '4') this.equipLoadout('mannequin_katana');
      if (k === 'q') this.cycleBlade();
      if (k === 'x') {
        this.world.forceCritNext = !this.world.forceCritNext;
        this.log(this.world.forceCritNext ? 'CRÍTICO RAIO-X + DESMEMBRAMENTO CARREGADO!' : 'Crítico forçado desativado');
      }
      if (k === 'c') this.togglePlayerModel();
      if (k === 't') {
        const sunny = this.env.toggleWeather();
        this.log(sunny ? 'Clima: Sol nascendo entre as nuvens' : 'Clima: Tempestade de chuva');
      }
      if (k === 'm') { this.sfx.toggleMute(); }
    };
    const ku = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (k === 'w') this.sprintActive = false;
    };
    const md = (e: MouseEvent) => {
      this.sfx.unlock();
      if (!this.pointerLocked) {
        this.requestLock();
      }
      if (e.button === 0) { this.mouse.l = true; this.pressedEdge.add('mouse0'); }
      if (e.button === 2) { this.mouse.r = true; this.pressedEdge.add('mouse2'); }
      if (e.button === 1) { this.pressedEdge.add('k'); e.preventDefault(); }
    };
    const mu = (e: MouseEvent) => {
      if (e.button === 0) this.mouse.l = false;
      if (e.button === 2) this.mouse.r = false;
    };
    const mm = (e: MouseEvent) => {
      // Full 360° cursor-free mouse camera when Pointer Locked!
      if (!this.pointerLocked) return;
      const sens = 0.0024;
      this.camYaw -= e.movementX * sens;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + e.movementY * sens * 0.85, -0.06, 0.88);
    };
    const cm = (e: Event) => e.preventDefault();
    const wheel = (e: WheelEvent) => {
      if (this.lockOnActive && this.player.target && this.player.target.alive) {
        // Scroll cycles anatomical vital points (Pescoço, Tronco, Testículos, Braços, Pernas, Articulações) while locked on!
        this.cycleVitalPoint(e.deltaY > 0 ? 1 : -1);
        return;
      }
      this.camDist = THREE.MathUtils.clamp(this.camDist + e.deltaY * 0.0028, 2.0, 5.2);
    };
    document.addEventListener('pointerlockchange', onPLChange);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    dom.addEventListener('mousedown', md);
    window.addEventListener('mouseup', mu);
    window.addEventListener('mousemove', mm);
    dom.addEventListener('contextmenu', cm);
    dom.addEventListener('wheel', wheel, { passive: true });
    this.unbind = () => {
      document.removeEventListener('pointerlockchange', onPLChange);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      dom.removeEventListener('mousedown', md);
      window.removeEventListener('mouseup', mu);
      window.removeEventListener('mousemove', mm);
      dom.removeEventListener('contextmenu', cm);
      dom.removeEventListener('wheel', wheel);
    };
  }

  toggleSkel() {
    this.showSkel = !this.showSkel;
    this.skelHelpers.forEach((h) => this.scene.remove(h));
    this.skelHelpers = [];
    if (this.showSkel) {
      for (const f of this.world.fighters) {
        const h = new THREE.SkeletonHelper(f.bones[0]);
        (h.material as THREE.LineBasicMaterial).depthTest = false;
        h.renderOrder = 10;
        this.scene.add(h);
        this.skelHelpers.push(h);
      }
    }
  }

  playerCmd() {
    const k = this.keys, e = this.pressedEdge;
    const c = emptyCmd();
    // Forward direction aligned with 360° camera look vector!
    const f = new THREE.Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const r = new THREE.Vector3(-f.z, 0, f.x);
    const ix = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0);
    const iz = (k.has('w') ? 1 : 0) - (k.has('s') ? 1 : 0);
    const m = f.multiplyScalar(iz).add(r.multiplyScalar(ix));
    if (m.lengthSq() > 1) m.normalize();
    c.mx = m.x; c.mz = m.z;
    // Double-tap W + hold W to Sprint; Shift stays dedicated purely to cinematic Dash!
    c.run = this.sprintActive && k.has('w');
    c.jump = e.has(' ');
    c.attack = e.has('j') || e.has('mouse0');
    c.heavy = e.has('k');
    c.up = e.has('u');
    c.martial = e.has('v') || e.has('g');
    c.block = k.has('l') || this.mouse.r;
    c.blockEdge = e.has('l') || e.has('mouse2');
    c.dodge = e.has('shift');
    c.exec = e.has('e');
    c.draw = e.has('f');
    return c;
  }

  // ---- Enemy AI
  think(e: Fighter, dt: number) {
    const c = emptyCmd(); e.cmd = c;
    const p = this.player;
    e.target = p.alive ? p : null;
    if (!e.alive || !p.alive) return;
    const ai = e.ai; ai.t -= dt; ai.cd -= dt;
    const d = e.dist(p);
    const toP = new THREE.Vector3(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z).normalize();
    const perp = new THREE.Vector3(toP.z, 0, -toP.x).multiplyScalar(ai.circle);
    const reach = e.weaponType === 'spear' ? 3.1 : 2.4;

    if (this.world.attackToken === e && e.state !== 'attack' && ai.mode !== 'attack') this.world.attackToken = null;
    // Enemies actively chain full Katana & Spear combos (3-4 steps + skills + upward thrusts + running attacks!)
    if (e.state === 'attack') {
      if (ai.mode === 'attack' && ai.plan > 0 && e.atk && e.st > (e.atk.wins[0]?.start ?? 0.2) + 0.04 &&
          e.combo.buffer <= 0 && e.combo.step < ai.plan && d < reach + 1.0) {
        if (e.combo.step >= 3 && Math.random() < 0.38) c.heavy = true;
        else c.attack = true;
      }
      return;
    }
    if (ai.mode === 'attack' && e.state === 'free') {
      ai.mode = 'retreat'; ai.t = rnd(0.5, 1.2); ai.cd = rnd(1.2, 2.8) / ai.aggression;
      if (this.world.attackToken === e) this.world.attackToken = null;
    }
    if (e.state !== 'free') return;

    if (p.state === 'attack' && d < reach + 0.6 && ai.mode !== 'guard' && Math.random() < dt * 1.5 * ai.aggression) {
      if (Math.random() < 0.62) { ai.mode = 'guard'; ai.t = rnd(0.45, 1.0); }
      else { c.dodge = true; c.mx = -toP.x + perp.x * 0.7; c.mz = -toP.z + perp.z * 0.7; return; }
    }
    switch (ai.mode) {
      case 'guard': c.block = true; if (ai.t <= 0) { ai.mode = 'approach'; ai.t = 0; } break;
      case 'retreat':
        c.mx = -toP.x * 0.8 + perp.x * 0.4; c.mz = -toP.z * 0.8 + perp.z * 0.4;
        if (ai.t <= 0 || d > reach + 1.5) { ai.mode = 'circle'; ai.t = rnd(0.8, 1.9); ai.circle = Math.random() < 0.5 ? 1 : -1; }
        break;
      case 'circle':
        c.mx = perp.x * 0.75 + toP.x * (d > reach + 0.6 ? 0.5 : -0.1);
        c.mz = perp.z * 0.75 + toP.z * (d > reach + 0.6 ? 0.5 : -0.1);
        if (ai.t <= 0) ai.mode = 'approach';
        break;
      default: {
        const want = d > reach;
        if (want) {
          c.mx = toP.x; c.mz = toP.z; c.run = d > 5.0;
          // Spearmen & Swordsmen perform lunging running attacks when closing in!
          if (d > reach + 0.4 && d < reach + 2.4 && ai.cd <= 0 && (this.world.attackToken === null || this.world.attackToken === e) && Math.random() < dt * 1.4) {
            this.world.attackToken = e; ai.mode = 'attack'; ai.plan = 3; c.run = true; c.attack = true;
          }
        }
        if (!want && ai.cd <= 0 && (this.world.attackToken === null || this.world.attackToken === e)) {
          this.world.attackToken = e; ai.mode = 'attack';
          ai.plan = e.weaponType === 'spear' ? (2 + Math.floor(Math.random() * 3)) : (1 + Math.floor(Math.random() * 4));
          const roll = Math.random();
          if (roll < 0.20) c.heavy = true;
          else if (roll < 0.34) c.up = true;
          else c.attack = true;
        } else if (!want && ai.cd <= 0) { ai.mode = 'circle'; ai.t = rnd(0.6, 1.4); }
        if (!want && d < 1.35) { c.mx = -toP.x * 0.6; c.mz = -toP.z * 0.6; }
      }
    }
  }

  // ---- Main Frame Loop
  loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const rawDt = Math.min(0.05, this.clock.getDelta());
    this.frame(rawDt);
  };

  frame(rawDt: number) {
    this.time += rawDt;
    this.world.time = this.time;
    this.fpsAcc += rawDt; this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }

    // Update X-Ray & Execution cinematic bullet-time speed-ramp!
    if (this.xrayEvent) {
      this.xrayEvent.timer -= rawDt;
      if (this.xrayEvent.timer <= 0) { this.xrayEvent = null; this.decapHead = null; }
    }
    const p = this.player;
    let simScale = 1.0;
    if (this.slowMoT > 0) {
      this.slowMoT = Math.max(0, this.slowMoT - rawDt);
      // Buttery cinematic 0.24x slow-motion where the player glides smoothly through the slash/impale,
      // then eases smoothly back to 1.0x in the final 0.45s!
      simScale = this.slowMoT > 0.45
        ? 0.24
        : THREE.MathUtils.lerp(1.0, 0.24, Math.pow(this.slowMoT / 0.45, 1.4));
    } else if (this.parrySlowT > 0) {
      this.parrySlowT = Math.max(0, this.parrySlowT - rawDt);
      // Dramatic Sekiro-style Parry Slow-Motion window so player sees sparks & can trigger Brutal Counter-Execution!
      simScale = this.parrySlowT > 0.30
        ? 0.30
        : THREE.MathUtils.lerp(1.0, 0.30, this.parrySlowT / 0.30);
    } else if (p.state === 'exec') {
      // Weighty cinematic execution slow-mo: dramatic 0.56x buildup dipping to 0.28x right around the kill blow!
      const nearKill = p.execKill > 0 ? Math.abs(p.st - p.execKill) : 1.0;
      simScale = nearKill < 0.26 ? THREE.MathUtils.lerp(0.28, 0.56, nearKill / 0.26) : 0.56;
    }
    const dt = rawDt * simScale;
    this.enemies = this.enemies.filter((e) => this.world.fighters.includes(e));
    const alive = this.enemies.filter((e) => e.alive);
    const sorted = [...alive].sort((a, b) => a.dist(p) - b.dist(p));
    // Soft target tracking for combat assist & executions; Vital-Point Lock-On controlled via E or Tab!
    if (this.lockOnActive && sorted.length) {
      p.target = sorted[this.lockIdx % sorted.length];
      if (p.target.dist(p) > 18) { p.target = null; this.lockOnActive = false; p.targetLimb = null; }
      else {
        if (p.target.severedLimbs.has(VITAL_POINTS[this.vitalIdx].limb)) this.cycleVitalPoint(1);
        p.targetLimb = VITAL_POINTS[this.vitalIdx].limb;
      }
    } else {
      if (this.lockOnActive && !sorted.length) this.lockOnActive = false;
      p.targetLimb = null;
      // Soft assist target only when very close & attacking
      p.target = sorted.length && sorted[0].dist(p) < 4.5 && (p.state === 'attack' || p.state === 'block') ? sorted[0] : null;
    }

    const cmd = this.playerCmd();
    p.cmd = p.alive ? cmd : emptyCmd();
    // Stunned enemy after PARRY -> E OR Attack triggers BRUTAL LETHAL PARRY EXECUTION!
    const stunnedNear = sorted.find((e) => e.state === 'staggered' && e.staggerTimer > 0.1 && e.dist(p) < 4.2);
    const canExecState = p.state === 'free' || p.state === 'parry' || p.state === 'block';
    if ((cmd.exec || (cmd.attack && stunnedNear && canExecState)) && p.alive && p.armed) {
      const t = stunnedNear ?? sorted.find((e) => e.executable && e.dist(p) < 3.4);
      if (t && canExecState) {
        this.parrySlowT = 0;
        p.startExecution(t, (window as any).__forceExec, !!stunnedNear);
      }
    }
    for (const e of this.enemies) this.think(e, dt);

    // Brief visceral hit-stop freeze frames (NOTE: dt already includes simScale, so NEVER multiply simScale twice!)
    const hs = this.hsT > 0;
    this.hsT = Math.max(0, this.hsT - rawDt);
    for (const f of this.world.fighters) f.timeScale = hs ? 0.08 : 1.0;
    const nearEnemy = sorted.length && sorted[0].dist(p) < 9.5 ? sorted[0] : null;
    for (const f of this.world.fighters) {
      const canTrackHead = f.alive && (f.state === 'free' || f.state === 'jump' || f.state === 'block' || f.state === 'attack');
      if (f.isPlayer) {
        // Player's head ONLY glances subtly toward a nearby enemy in front (NEVER 360° camera spin or twisted neck!)
        const lookNear = canTrackHead && nearEnemy
          ? Math.atan2(nearEnemy.pos.x - f.pos.x, nearEnemy.pos.z - f.pos.z)
          : undefined;
        f.step(dt, lookNear, 0);
      } else {
        // Opponents glance naturally toward the Ronin ONLY when nearby & standing (NEVER on knees or dead!)
        const toP = Math.atan2(p.pos.x - f.pos.x, p.pos.z - f.pos.z);
        f.step(dt, canTrackHead && f.dist(p) < 9.5 ? toP : undefined, 0);
      }
    }

    // Soft fighter collision + Perimeter Mossy Boulder Collision!
    const fs = this.world.fighters;
    for (let i = 0; i < fs.length; i++) {
      for (let j = i + 1; j < fs.length; j++) {
        const a = fs[i], b = fs[j];
        if (!a.alive || !b.alive || a.state === 'exec' || b.state === 'exec' || a.state === 'execTarget' || b.state === 'execTarget') continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.88 && d > 1e-4) {
          const push = (0.88 - d) / 2;
          a.pos.x -= (dx / d) * push; a.pos.z -= (dz / d) * push;
          b.pos.x += (dx / d) * push; b.pos.z += (dz / d) * push;
        }
      }
      // Solid boulder collision for all fighters
      const f = fs[i];
      if (f.state !== 'exec' && f.state !== 'execTarget') {
        for (const rk of this.env.rockColliders) {
          const dx = f.pos.x - rk.x, dz = f.pos.z - rk.z;
          const d = Math.hypot(dx, dz);
          const minD = rk.r + 0.44;
          if (d < minD && d > 1e-4) {
            f.pos.x = rk.x + (dx / d) * minD;
            f.pos.z = rk.z + (dz / d) * minD;
          }
        }
      }
    }
    for (const f of fs) { f.group.rotation.y = f.yaw; f.group.updateMatrixWorld(true); f.setRainWetness(this.env.wind.rainIntensity, dt); }
    for (const f of fs) { f.hitScan(); this.updateTrail(f, dt); }

    // Bake dead enemies into PERMANENT lightweight physics corpses (NEVER vanish! Accumulate & push physically!)
    for (const e of [...this.enemies]) {
      if (e.state === 'dead' && e.st > 2.2) {
        this.bakeCorpse(e);
        this.scene.remove(e.group);
        const t = this.trails.get(e); if (t) { this.scene.remove(t.mesh); this.trails.delete(e); }
        this.world.fighters.splice(this.world.fighters.indexOf(e), 1);
        this.enemies.splice(this.enemies.indexOf(e), 1);
        this.kills++;
        if (p.alive) p.hp = Math.min(p.maxHp, p.hp + 15);
      }
    }
    this.stepCorpses(dt);
    const livingEnemies = this.enemies.filter((e) => e.alive).length;
    if (livingEnemies === 0 && p.alive) {
      this.waveTimer += rawDt;
      if (this.waveTimer > 2.6) { this.waveTimer = 0; this.nextWave(); }
    } else {
      this.waveTimer = 0;
    }

    // Player hemorrhage heartbeat & red tremor
    if (p.bleeding > 0 && p.alive) {
      this.heartbeatT -= rawDt;
      if (this.heartbeatT <= 0) {
        this.heartbeatT = 0.65;
        this.sfx.heartbeat();
        this.shakeA = Math.max(this.shakeA, 0.24);
      }
    }

    // Update environment (mud, rain, forest wind, torches, moon), spatial cinema audio, gore, camera & PostFX!
    this.env.update(dt, this.time, p.pos);
    this.sfx.setCinematicMix(simScale, p.state === 'exec' || !!this.xrayEvent || this.parrySlowT > 0.05, this.env.wind.rainIntensity);
    this.gore.update(dt);
    this.updateFx(dt);
    const camDeltaYaw = this.updateCamera(rawDt);

    // Full-Scene Spatial Frustum Culling ("renderizar apenas o que vê": forest, rocks, grass, torches, corpses, limbs!)
    this.cullScene();

    // Project dynamic sun position into screen space for Volumetric God Rays & Colorful Optical Lens Flare Orbs!
    const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const sunDot = camFwd.dot(this.env.sunDir);
    const sunVis = THREE.MathUtils.smoothstep(sunDot, 0.12, 0.72);
    const sunWorld = this.camera.position.clone().addScaledVector(this.env.sunDir, 120);
    sunWorld.project(this.camera);
    const sunUv = new THREE.Vector2(sunWorld.x * 0.5 + 0.5, sunWorld.y * 0.5 + 0.5);

    const targetBlood = p.bleeding > 0 ? Math.min(0.40, 0.22 + p.bleeding * 0.04) : (p.hp < p.maxHp * 0.30 ? 0.32 : 0);
    const speedNorm = Math.min(1.2, p.curSpeed / 5.5 + (p.state === 'dodge' ? 0.65 : 0));
    this.postfx.update(rawDt, this.time, targetBlood, this.xrayEvent ? 1 : 0, camDeltaYaw, speedNorm, sunUv, sunVis, this.env.sunFactor);

    this.pressedEdge.clear();
    this.updateDebug();
    this.renderer.info.reset();
    this.postfx.render();

    this.hudT += rawDt;
    if (this.hudT > 0.08) { this.hudT = 0; this.publish(); }
  }

  /** Bake a collapsed dead fighter into a PERMANENT lightweight static physics corpse (zero AnimationMixer/Skeleton overhead!) */
  private bakeCorpse(e: Fighter) {
    // Keep up to 60 accumulated corpses across the battlefield!
    if (this.corpses.length >= 60) {
      const oldest = this.corpses.shift()!;
      this.scene.remove(oldest.group);
      oldest.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
    }

    e.group.updateMatrixWorld(true);
    e.mesh.skeleton.update();
    const srcPos = e.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const srcCol = e.mesh.geometry.attributes.color as THREE.BufferAttribute | undefined;
    const srcIdx = e.mesh.geometry.index!;

    // Compute real world-space centroid of the collapsed body so rotation & push physics pivot right around the torso!
    const v = new THREE.Vector3();
    const worldPts = new Float32Array(srcIdx.count * 3);
    const outCols = new Float32Array(srcIdx.count * 3);
    let cx = 0, cz = 0, minY = Infinity;

    // Bake only active (non-dismembered!) triangles cleanly in world space
    for (let i = 0; i < srcIdx.count; i++) {
      const vi = srcIdx.getX(i);
      v.fromBufferAttribute(srcPos, vi);
      e.mesh.applyBoneTransform(vi, v);
      v.applyMatrix4(e.mesh.matrixWorld);
      worldPts[i * 3] = v.x;
      worldPts[i * 3 + 1] = v.y;
      worldPts[i * 3 + 2] = v.z;
      cx += v.x; cz += v.z;
      if (v.y < minY) minY = v.y;
      if (srcCol) {
        // Darken & blood-stain fallen corpse slightly so it blends authentically into the wet mud
        const r = srcCol.getX(vi) * e.tint.r;
        const g = srcCol.getY(vi) * e.tint.g;
        const b = srcCol.getZ(vi) * e.tint.b;
        const blood = Math.min(0.62, 0.16 + e.bloodCoat * 0.45);
        outCols[i * 3] = r * (1 - blood) + 0.12 * blood;
        outCols[i * 3 + 1] = g * (1 - blood) + 0.008 * blood;
        outCols[i * 3 + 2] = b * (1 - blood) + 0.012 * blood;
      } else {
        outCols[i * 3] = 0.55; outCols[i * 3 + 1] = 0.55; outCols[i * 3 + 2] = 0.58;
      }
    }
    const nVerts = Math.max(1, srcIdx.count);
    cx /= nVerts; cz /= nVerts;
    const liftY = isFinite(minY) ? -minY - 0.025 : 0;

    // Recenter baked mesh around (0, ground, 0) + compute per-vertex soft-body flexibility (0=heavy pelvis -> 1=limp arms/legs/head!)
    const flexArr = new Float32Array(srcIdx.count);
    for (let i = 0; i < srcIdx.count; i++) {
      const lx = worldPts[i * 3] - cx;
      const ly = worldPts[i * 3 + 1] + liftY;
      const lz = worldPts[i * 3 + 2] - cz;
      worldPts[i * 3] = lx;
      worldPts[i * 3 + 1] = ly;
      worldPts[i * 3 + 2] = lz;
      // Limbs & extremities further from torso centroid bend and flop softly when stepped on or kicked!
      flexArr[i] = Math.min(1.0, Math.hypot(lx, lz) / 0.68);
    }

    const bakedGeo = new THREE.BufferGeometry();
    bakedGeo.setAttribute('position', new THREE.BufferAttribute(worldPts, 3));
    bakedGeo.setAttribute('color', new THREE.BufferAttribute(outCols, 3));
    bakedGeo.setAttribute('aFlex', new THREE.BufferAttribute(flexArr, 1));
    bakedGeo.computeVertexNormals();
    bakedGeo.computeBoundingSphere();

    const softU = {
      uPushLocal: { value: new THREE.Vector3() },
      uPushVec: { value: new THREE.Vector3() },
      uFlop: { value: new THREE.Vector3() },
      uSquash: { value: 0 },
    };
    const corpseMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.42, metalness: 0.18, envMapIntensity: 0.65, side: THREE.DoubleSide,
    });
    corpseMat.onBeforeCompile = (shader) => {
      shader.uniforms.uPushLocal = softU.uPushLocal;
      shader.uniforms.uPushVec = softU.uPushVec;
      shader.uniforms.uFlop = softU.uFlop;
      shader.uniforms.uSquash = softU.uSquash;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `
          #include <common>
          attribute float aFlex;
          uniform vec3 uPushLocal;
          uniform vec3 uPushVec;
          uniform vec3 uFlop;
          uniform float uSquash;
        `)
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          // Soft-body limp ragdoll deformation: local limb/torso under foot squishes & bends flexibly instead of sliding stiffly!
          float dFoot = length(transformed.xz - uPushLocal.xz);
          float localZone = exp(-dFoot * dFoot * 6.5);
          // Foot stepping directly on corpse squashes flesh/limbs softly down into the mud & pushes them aside!
          transformed.y *= mix(1.0, 0.56, uSquash * localZone);
          transformed.xyz += uPushVec * (0.28 + 0.72 * aFlex) * localZone;
          // Inertial spring wobble on limp arms, legs & head as the corpse rolls/slides!
          transformed.xyz += uFlop * aFlex * aFlex;
          transformed.y = max(0.01, transformed.y);
        `);
    };
    const bodyMesh = new THREE.Mesh(bakedGeo, corpseMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;

    const grp = new THREE.Group();
    grp.position.set(cx, 0, cz);
    grp.add(bodyMesh);
    this.scene.add(grp);

    // Paint thick dark arterial blood pool soaking into mud underneath the fallen corpse!
    this.env.paintBloodOnMud(cx, cz, 0.95);
    this.env.deformMud(cx, cz, 0.44, 0.72, 0, undefined, e.yaw, false);

    this.corpses.push({
      group: grp,
      pos: grp.position,
      vel: new THREE.Vector3(),
      yaw: 0,
      angVel: 0,
      radius: 0.62,
      mudCd: 0,
      sphere: new THREE.Sphere(new THREE.Vector3(cx, 0.25, cz), 1.15),
      softU,
      flopVel: new THREE.Vector3(),
      squash: 0,
      pushDecay: 0,
    });
  }

  /** Real soft-body physical push/squish/bend/pile-up collision when fighters walk/run/dodge over corpses! */
  private stepCorpses(dt: number) {
    if (!this.corpses.length || dt <= 0) return;
    const fighters = this.world.fighters;

    // 1. Living Fighters <-> Corpses: stepping onto a corpse squishes & flexes limbs softly AND shoves/spins it!
    for (const f of fighters) {
      if (!f.alive || f.state === 'exec' || f.state === 'execTarget') continue;
      const fSpd = Math.max(1.4, f.curSpeed);
      for (const c of this.corpses) {
        const dx = c.pos.x - f.pos.x;
        const dz = c.pos.z - f.pos.z;
        const d2 = dx * dx + dz * dz;
        const minD = c.radius + 0.46;
        if (d2 < minD * minD && d2 > 1e-5) {
          const d = Math.sqrt(d2);
          const nx = dx / d, nz = dz / d;
          const pen = minD - d;

          // Transform fighter foot contact point into corpse-local space so EXACT stepped-on limb squishes & bends!
          const cy = Math.cos(-c.yaw), sy = Math.sin(-c.yaw);
          const relX = f.pos.x - c.pos.x, relZ = f.pos.z - c.pos.z;
          c.softU.uPushLocal.value.set(relX * cy - relZ * sy, 0, relX * sy + relZ * cy);
          const lnx = nx * cy - nz * sy, lnz = nx * sy + nz * cy;
          c.softU.uPushVec.value.set(lnx * Math.min(0.28, pen * 0.65), -Math.min(0.10, pen * 0.22), lnz * Math.min(0.28, pen * 0.65));
          c.squash = Math.min(1.0, c.squash + dt * 12.0);
          c.pushDecay = 0.25;

          // Impart limp spring flop impulse to arms/legs/head!
          c.flopVel.x += lnx * (2.2 + fSpd * 0.65) * dt * 10;
          c.flopVel.z += lnz * (2.2 + fSpd * 0.65) * dt * 10;
          c.flopVel.y += 1.4 * dt * 6;

          // Push corpse smoothly aside + rotational spin torque!
          c.pos.x += nx * pen * 0.68;
          c.pos.z += nz * pen * 0.68;
          const kick = (1.6 + fSpd * 0.80) * Math.min(1, pen * 3.2 + 0.30);
          c.vel.x += nx * kick * dt * 13;
          c.vel.z += nz * kick * dt * 13;
          const fwd = f.forward();
          const torque = (fwd.x * nz - fwd.z * nx) * (0.45 + fSpd * 0.18);
          c.angVel += torque * dt * 1.6;
          f.pos.x -= nx * pen * 0.08;
          f.pos.z -= nz * pen * 0.08;
        }
      }
    }

    // 2. Corpse <-> Corpse: pushing one corpse shoves & softly drapes/piles neighboring corpses!
    for (let i = 0; i < this.corpses.length; i++) {
      const a = this.corpses[i];
      let stackLift = 0;
      for (let j = i + 1; j < this.corpses.length; j++) {
        const b = this.corpses[j];
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        const minD = 0.88;
        if (d2 < minD * minD && d2 > 1e-5) {
          const d = Math.sqrt(d2);
          const nx = dx / d, nz = dz / d;
          const pen = (minD - d) * 0.35;
          a.pos.x -= nx * pen; a.pos.z -= nz * pen;
          b.pos.x += nx * pen; b.pos.z += nz * pen;
          const rvx = a.vel.x - b.vel.x, rvz = a.vel.z - b.vel.z;
          const vn = rvx * nx + rvz * nz;
          if (vn > 0) {
            a.vel.x -= nx * vn * 0.4; a.vel.z -= nz * vn * 0.4;
            b.vel.x += nx * vn * 0.5; b.vel.z += nz * vn * 0.5;
            b.flopVel.x += nx * vn * 0.6; b.flopVel.z += nz * vn * 0.6;
          }
          stackLift = Math.max(stackLift, (1 - d / minD) * 0.16);
        }
      }

      // Soft-body spring integration (limp fleshy rebound + floppy arms/legs!)
      const fl = a.softU.uFlop.value;
      a.flopVel.addScaledVector(fl, -26.0 * dt);
      a.flopVel.multiplyScalar(Math.exp(-5.4 * dt));
      fl.addScaledVector(a.flopVel, dt);
      if (fl.lengthSq() > 0.24 * 0.24) fl.setLength(0.24);
      a.squash = Math.max(0, a.squash - dt * 2.8);
      a.softU.uSquash.value = a.squash;
      if (a.pushDecay > 0) a.pushDecay -= dt;
      else a.softU.uPushVec.value.multiplyScalar(Math.exp(-5.5 * dt));

      // Integrate sliding velocity & wet-mud friction damping
      const damp = Math.exp(-5.6 * dt);
      a.vel.multiplyScalar(damp);
      a.angVel *= Math.exp(-9.5 * dt);
      const spd = Math.hypot(a.vel.x, a.vel.z);
      if (spd > 0.02 || Math.abs(a.angVel) > 0.02) {
        const px = a.pos.x, pz = a.pos.z;
        a.pos.x += a.vel.x * dt;
        a.pos.z += a.vel.z * dt;
        a.yaw += a.angVel * dt;
        a.group.rotation.y = a.yaw;
        // Subtle body pitch/roll rocking softly as corpse drags over mud!
        a.group.rotation.z = THREE.MathUtils.clamp(-a.vel.x * 0.06, -0.14, 0.14);
        a.group.rotation.x = THREE.MathUtils.clamp(a.vel.z * 0.06, -0.14, 0.14);

        const r = Math.hypot(a.pos.x, a.pos.z);
        if (r > 15.6) { a.pos.x *= 15.6 / r; a.pos.z *= 15.6 / r; a.vel.multiplyScalar(-0.2); }
        for (const rk of this.env.rockColliders) {
          const rx = a.pos.x - rk.x, rz = a.pos.z - rk.z;
          const rd = Math.hypot(rx, rz);
          const minR = rk.r + 0.55;
          if (rd < minR && rd > 1e-4) {
            a.pos.x = rk.x + (rx / rd) * minR;
            a.pos.z = rk.z + (rz / rd) * minR;
          }
        }

        a.mudCd -= dt;
        if (spd > 0.25 && a.mudCd <= 0) {
          a.mudCd = 0.08;
          this.env.deformMud(a.pos.x, a.pos.z, 0.28, 0.58, spd > 1.2 ? 3 : 1, a.vel, a.yaw, false, px, pz);
          this.env.paintBloodOnMud(a.pos.x, a.pos.z, 0.36);
        }
      } else {
        a.group.rotation.z *= Math.exp(-6 * dt);
        a.group.rotation.x *= Math.exp(-6 * dt);
      }
      a.pos.y = THREE.MathUtils.lerp(a.pos.y, stackLift, Math.min(1, dt * 8));
      a.sphere.center.set(a.pos.x, a.pos.y + 0.25, a.pos.z);
    }
  }

  /** Cycle targeted anatomical vital point on locked-on opponent (skipping severed limbs!) */
  private cycleVitalPoint(dir: number) {
    const t = this.player?.target;
    for (let tries = 0; tries < VITAL_POINTS.length; tries++) {
      this.vitalIdx = (this.vitalIdx + dir + VITAL_POINTS.length) % VITAL_POINTS.length;
      if (!t || !t.severedLimbs.has(VITAL_POINTS[this.vitalIdx].limb)) break;
    }
    if (this.player) this.player.targetLimb = VITAL_POINTS[this.vitalIdx].limb;
  }

  /** Unified Frustum & Distance Culling Pass ("renderizar apenas o que vê") */
  private cullScene() {
    this.env.cullWithCamera(this.camera);
    this.cullMat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.cullFrustum.setFromProjectionMatrix(this.cullMat);
    this.gore.cullWithFrustum(this.cullFrustum);
    const camP = this.camera.position;
    for (const c of this.corpses) {
      const vis = this.cullFrustum.intersectsSphere(c.sphere);
      c.group.visible = vis;
      if (vis) {
        const cast = camP.distanceToSquared(c.pos) < 14 * 14;
        const m = c.group.children[0] as THREE.Mesh | undefined;
        if (m) m.castShadow = cast;
      }
    }
  }

  /** Cinematic 360° Over-The-Shoulder Camera (cursor-free via Pointer Lock) */
  updateCamera(dt: number): number {
    const p = this.player;
    const k = this.keys;
    // Arrow keys fallback when not using mouse
    if (k.has('arrowleft')) this.camYaw += 2.2 * dt;
    if (k.has('arrowright')) this.camYaw -= 2.2 * dt;
    if (k.has('arrowup')) this.camPitch = Math.min(0.88, this.camPitch + 1.1 * dt);
    if (k.has('arrowdown')) this.camPitch = Math.max(-0.06, this.camPitch - 1.1 * dt);

    // Optional soft lock-on camera assist (still allows free 360° when unlocked!)
    if (this.lockOnActive && p.target && p.target.alive) {
      const a = Math.atan2(p.target.pos.x - p.pos.x, p.target.pos.z - p.pos.z);
      let d = a - this.camYaw;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      this.camYaw += d * Math.min(1, dt * 4.5);
    }

    let deltaYaw = this.camYaw - this.prevCamYaw;
    while (deltaYaw > Math.PI) deltaYaw -= 2 * Math.PI;
    while (deltaYaw < -Math.PI) deltaYaw += 2 * Math.PI;
    this.prevCamYaw = this.camYaw;

    // Cinematic dynamic FOV (heroic zoom during X-Ray/Parry + dramatic speed-rush widen when Sprinting!)
    const sprinting = p.curSpeed > 4.0 && p.state === 'free';
    const wantFov = this.xrayEvent ? 37 : (this.parrySlowT > 0 ? 39 : (p.state === 'exec' ? 38 : (p.state === 'dodge' ? 60 : (sprinting ? 59 : 49))));
    this.camFov = THREE.MathUtils.lerp(this.camFov, wantFov, Math.min(1, dt * 8));
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    let wantPos: THREE.Vector3;
    let wantLook: THREE.Vector3;

    if (this.xrayEvent && this.decapHead && !this.decapHead.grounded) {
      // CINEMATIC DECAPITATION FLY-BY: frames the spinning severed head pouring blood as it sails past the player & camera!
      this.xrayCamAngle += dt * 0.45;
      const headP = this.decapHead.pos;
      const playerChest = p.pos.clone().add(new THREE.Vector3(0, 1.28, 0));
      const heroMid = headP.clone().lerp(playerChest, 0.44);
      const orbitDist = 2.45;
      wantPos = heroMid.clone().add(new THREE.Vector3(
        Math.sin(this.xrayCamAngle) * orbitDist,
        -0.12,
        Math.cos(this.xrayCamAngle) * orbitDist
      ));
      wantPos.y = Math.max(0.55, wantPos.y);
      // Track right between the flying spinning head & the player's slow-mo sword follow-through!
      wantLook = headP.clone().lerp(playerChest, 0.34);
    } else if (this.xrayEvent && this.slowMoTarget) {
      // CINEMATIC SLOW-MO CUTSCENE ORBIT: frames BOTH the player's smooth slow-motion slash/execution AND the mannequin + erupting blood whips!
      this.xrayCamAngle += dt * 0.52;
      const cutCenter = this.slowMoTarget.pos.clone().add(new THREE.Vector3(0, Math.max(0.65, Math.min(1.55, this.xrayCutPoint.y)), 0));
      const heroMid = cutCenter.clone().lerp(p.pos.clone().add(new THREE.Vector3(0, 1.24, 0)), 0.38);
      const orbitDist = 2.55;
      wantPos = heroMid.clone().add(new THREE.Vector3(
        Math.sin(this.xrayCamAngle) * orbitDist,
        -0.14 + (this.xrayCutPoint.y < 0.7 ? 0.20 : 0.04),
        Math.cos(this.xrayCamAngle) * orbitDist
      ));
      wantPos.y = Math.max(0.52, wantPos.y);
      wantLook = heroMid;
    } else if (p.state === 'exec' && p.execPartner) {
      // HEROIC EXECUTION CUTSCENE DOLLY-ORBIT: smooth cinematic low-angle sweep showcasing the player's slow-mo execution!
      this.xrayCamAngle += dt * 0.58;
      const duelAxis = Math.atan2(p.execPartner.pos.x - p.pos.x, p.execPartner.pos.z - p.pos.z);
      const sweepAng = duelAxis + 1.15 + Math.sin(this.time * 0.9) * 0.35;
      const heroMid = p.pos.clone().lerp(p.execPartner.pos, 0.46).add(new THREE.Vector3(0, 1.22, 0));
      wantPos = heroMid.clone().add(new THREE.Vector3(Math.sin(sweepAng) * 2.65, -0.08, Math.cos(sweepAng) * 2.65));
      wantPos.y = Math.max(0.55, wantPos.y);
      wantLook = heroMid;
    } else {
      // Closer heroic over-the-right-shoulder framing behind the Ronin!
      const rightVec = new THREE.Vector3(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw));
      const fwdVec = new THREE.Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      const shoulderOff = p.state === 'exec' ? 0.15 : 0.28;
      const baseDist = p.state === 'exec' ? 2.35 : this.camDist + (p.curSpeed > 4 ? 0.26 : 0);

      const focus = p.pos.clone().add(new THREE.Vector3(0, 1.36 + Math.max(0, p.airY) * 0.25, 0)).addScaledVector(rightVec, shoulderOff);
      if (p.state === 'exec' && p.execPartner) {
        focus.lerp(p.execPartner.pos.clone().add(new THREE.Vector3(0, 1.28, 0)), 0.48);
      } else if (this.lockOnActive && p.target) {
        focus.lerp(p.target.pos.clone().add(new THREE.Vector3(0, 1.32, 0)), 0.24);
      }

      const camOffset = new THREE.Vector3(
        -Math.sin(this.camYaw) * Math.cos(this.camPitch),
        Math.sin(this.camPitch),
        -Math.cos(this.camYaw) * Math.cos(this.camPitch)
      ).multiplyScalar(baseDist);

      wantPos = focus.clone().add(camOffset);
      wantPos.y = Math.max(0.45, wantPos.y);
      wantLook = focus.clone().addScaledVector(fwdVec, 1.8).add(new THREE.Vector3(0, -0.08, 0));
    }

    if (this.time < 0.12) {
      this.camPosSmooth.copy(wantPos);
      this.camLookSmooth.copy(wantLook);
    } else {
      const kPos = Math.min(1, dt * 11.5);
      this.camPosSmooth.lerp(wantPos, kPos);
      this.camLookSmooth.lerp(wantLook, Math.min(1, dt * 14));
    }

    // Brutal impact & hemorrhage shake + subtle dodge bank roll
    this.shakeA = Math.max(0, this.shakeA - dt * 2.8);
    const sx = (Math.random() - 0.5) * this.shakeA * 0.26;
    const sy = (Math.random() - 0.5) * this.shakeA * 0.26;
    const sz = (Math.random() - 0.5) * this.shakeA * 0.16;

    this.camera.position.copy(this.camPosSmooth).add(new THREE.Vector3(sx, sy, sz));
    this.camera.lookAt(this.camLookSmooth);

    const targetRoll = this.xrayEvent
      ? 0.052
      : (p.state === 'exec' ? -0.042 : (p.state === 'dodge' ? (p.dodgeId.endsWith('L') ? -0.055 : p.dodgeId.endsWith('R') ? 0.055 : 0) : 0));
    this.camRoll = THREE.MathUtils.lerp(this.camRoll, targetRoll, Math.min(1, dt * 10));
    if (Math.abs(this.camRoll) > 0.001 || this.shakeA > 0.05) {
      this.camera.rotateZ(this.camRoll + (Math.random() - 0.5) * this.shakeA * 0.035);
    }
    return deltaYaw / Math.max(0.001, dt);
  }

  updateDebug() {
    this.dbg.clear();
    if (!this.showHit) return;
    const mat = new THREE.LineBasicMaterial({ color: 0x00ff88, depthTest: false });
    const red = new THREE.LineBasicMaterial({ color: 0xff3355, depthTest: false });
    for (const f of this.world.fighters) {
      const h = new THREE.Vector3(), t = new THREE.Vector3();
      f.bladeSeg(h, t);
      const active = f.state === 'attack' && f.atk?.wins.some((w) => f.st >= w.start - 0.04 && f.st <= w.end + 0.06);
      this.dbg.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([h, t]), active ? red : mat));
      const c = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.5, 1.5, 14, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x33aaff, wireframe: true, depthTest: false })
      );
      c.position.set(f.pos.x, 0.93, f.pos.z);
      this.dbg.add(c);
    }
  }

  publish() {
    const p = this.player;
    const info = this.renderer.info;
    const w: [string, number][] = [];
    for (const id of Object.keys(p.w)) if (p.w[id] > 0.02) w.push([id, +p.w[id].toFixed(2)]);
    const stunned = this.enemies.find((e) => e.alive && e.state === 'staggered' && e.staggerTimer > 0.1 && e.dist(p) < 4.2 && p.armed);
    const ex = this.enemies.find((e) => e.executable && e.dist(p) < 3.4 && p.armed && p.state === 'free');
    let prompt = '';
    if (!p.alive) prompt = 'VOCÊ CAIU — pressione R para recomeçar';
    else if (!this.pointerLocked) prompt = 'CLIQUE NA ARENA — câmera 360° sem cursor (ESC solta)';
    else if (!p.armed) prompt = 'F — sacar arma';
    else if (stunned) prompt = `CLIQUE / J / E — EXECUÇÃO BRUTAL DE PARRY EM ${stunned.name.toUpperCase()}!`;
    else if (p.state === 'down') prompt = 'DE JOELHOS — L / Botão Direito para PARRY!';
    else if (ex) prompt = `E — EXECUTAR ${ex.name} (RAIO-X + DESMEMBRAMENTO)`;
    else if (this.world.forceCritNext) prompt = 'CRÍTICO RAIO-X PRONTO — acerte um inimigo!';
    else if (p.counterWindow > 0) prompt = 'CONTRA-ATAQUE LETAL! (Clique / J)';

    const ev = p.atk
      ? `${p.atk.id} t=${p.st.toFixed(2)}s ${p.atk.wins.map((x) => `[${x.start.toFixed(2)}→${x.impact.toFixed(2)}→${x.end.toFixed(2)}]`).join(' ')}`
      : '—';

    // Project 3D locked-on anatomical vital-point bone into screen space for live HUD reticle!
    let lockMarker: LockMarker | null = null;
    if (this.lockOnActive && p.target && p.target.alive && p.state !== 'exec' && !this.xrayEvent) {
      const vp = VITAL_POINTS[this.vitalIdx];
      const bone = p.target.boneMap.get(vp.bone) ?? p.target.bones[1];
      const wp = new THREE.Vector3();
      if (bone) bone.getWorldPosition(wp);
      else wp.copy(p.target.pos).add(new THREE.Vector3(0, 1.25, 0));
      wp.project(this.camera);
      if (wp.z < 1.0) {
        lockMarker = {
          x: THREE.MathUtils.clamp((wp.x * 0.5 + 0.5) * 100, 4, 96),
          y: THREE.MathUtils.clamp((-wp.y * 0.5 + 0.5) * 100, 8, 92),
          label: vp.label,
          limb: vp.limb,
          enemyName: p.target.name,
          vitalIndex: this.vitalIdx,
          totalVitals: VITAL_POINTS.length,
        };
      }
    }

    this.hud = {
      hp: p.hp / p.maxHp,
      posture: p.posture / 100,
      armed: p.armed,
      weapon: p.weaponType,
      state: p.state,
      clip: p.curClip,
      combo: p.combo.step,
      fps: this.fps,
      tris: info.render.triangles,
      calls: info.render.calls,
      geoms: info.memory.geometries,
      enemies: this.enemies.filter((e) => e.alive).map((e) => ({
        name: e.name, hp: e.hp / e.maxHp, posture: e.posture / 100, state: e.state,
        dist: e.dist(p), weapon: e.weaponType, bleeding: e.bleeding > 0,
      })),
      prompt,
      log: [...this.logs],
      wave: this.wave,
      kills: this.kills,
      dead: !p.alive,
      weights: w,
      lastSelect: p.lastSelect,
      showHit: this.showHit,
      showSkel: this.showSkel,
      mem: info.memory.textures,
      eventTime: ev,
      pointerLocked: this.pointerLocked,
      lockOn: this.lockOnActive,
      bleeding: p.bleeding,
      forceCrit: this.world.forceCritNext,
      xray: this.xrayEvent ? { ...this.xrayEvent } : null,
      modelType: this.playerModel,
      muted: this.sfx.muted,
      inCutscene: p.state === 'exec' || !!this.xrayEvent,
      lockMarker,
      bladeId: p.bladeId,
      bladeLabel: BLADE_LABEL[p.bladeId],
    };
    this.onHud?.(this.hud);
  }
}
