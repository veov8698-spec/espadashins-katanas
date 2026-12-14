import * as THREE from 'three';
import { Assets, BladeId, CharacterModel, ClipInfo, ClipEvent, GROUND_OFFSET, LimbId, XrayZone } from './assets';
import { GoreManager, InternalAnatomy, SeveredPiece, createFleshStumpCap } from './gore';

export type WeaponType = 'katana' | 'spear';
export type FState =
  | 'free' | 'draw' | 'sheathe' | 'attack' | 'block' | 'dodge' | 'jump'
  | 'hit' | 'parry' | 'staggered' | 'down' | 'dead' | 'exec' | 'execTarget';

export interface Cmd {
  mx: number; mz: number; run: boolean; jump: boolean; attack: boolean; heavy: boolean; up: boolean;
  martial: boolean; block: boolean; blockEdge: boolean; dodge: boolean; exec: boolean; draw: boolean;
}
export const emptyCmd = (): Cmd => ({
  mx: 0, mz: 0, run: false, jump: false, attack: false, heavy: false, up: false,
  martial: false, block: false, blockEdge: false, dodge: false, exec: false, draw: false,
});

export interface HitReport {
  attacker: Fighter;
  victim: Fighter;
  point: THREE.Vector3;
  sweepDir: THREE.Vector3;
  limb: LimbId;
  zone: XrayZone;
  dmg: number;
  heavy: boolean;
  critical: boolean;
  dismembered: boolean;
  hemorrhage: boolean;
  killed: boolean;
  headPiece?: SeveredPiece | null;
  fullBodyDismembered?: boolean;
}

export interface World {
  fighters: Fighter[];
  gore: GoreManager;
  wind: { x: number; z: number; strength: number };
  hitstop(t: number): void;
  shake(a: number): void;
  spark(p: THREE.Vector3, n: THREE.Vector3, kind: 'hit' | 'block' | 'parry'): void;
  mudStep(
    x: number, z: number, radius: number, depth: number, splashes: number,
    vel?: THREE.Vector3, yaw?: number, isFoot?: boolean, prevX?: number, prevZ?: number
  ): void;
  onSlashSwing(f: Fighter, heavy: boolean): void;
  onDraw(f: Fighter): void;
  onHitLanded(r: HitReport): void;
  onBlock(f: Fighter, p: THREE.Vector3, n: THREE.Vector3, parry: boolean): void;
  onDash(f: Fighter): void;
  spawnAfterimage(mesh: THREE.SkinnedMesh, color: number): void;
  log(m: string): void;
  attackToken: Fighter | null;
  time: number;
  forceCritNext: boolean;
}

const LOCO_KATANA = ['idle', 'idle_combat', 'walk', 'walk_combat_f', 'walk_combat_b', 'walk_combat_l', 'walk_combat_r', 'run', 'run_combat', 'sprint_combat', 'block_loop', 'kd_loop', 'jump_loop'];
const LOCO_SPEAR = ['sp_idle', 'sp_idle_combat', 'sp_walk_f', 'sp_walk_b', 'sp_walk_l', 'sp_walk_r', 'sp_run', 'sp_sprint', 'sp_block_loop', 'sp_jump_loop'];
const ALL_LOCO = [...LOCO_KATANA, ...LOCO_SPEAR];

// Exact verified in-hand Katana combat grip transform on weapon_r (prevents floating sword in ALL attacks & blends!)
const COMBAT_WEAPON_POS = new THREE.Vector3(-0.1119, -0.0108, 0.0462);
const COMBAT_WEAPON_QUAT = new THREE.Quaternion(0.0, 0.709, 0.7052, 0.0002).normalize();

const Y = new THREE.Vector3(0, 1, 0);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const angDiff = (a: number, b: number) => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

const LIMB_TO_ZONE: Record<LimbId, XrayZone> = {
  head: 'head',
  torso_upper: 'torso',
  torso_lower: 'torso',
  arm_l: 'arm',
  arm_r: 'arm',
  leg_l: 'leg',
  leg_r: 'leg',
  foot_l: 'foot',
  foot_r: 'foot',
};

const LIMB_STUMP_BONE: Record<LimbId, { bone: string; radius: number }> = {
  head: { bone: 'neck_01', radius: 0.068 },
  arm_l: { bone: 'clavicle_l', radius: 0.055 },
  arm_r: { bone: 'clavicle_r', radius: 0.055 },
  leg_l: { bone: 'pelvis', radius: 0.075 },
  leg_r: { bone: 'pelvis', radius: 0.075 },
  foot_l: { bone: 'calf_l', radius: 0.044 },
  foot_r: { bone: 'calf_r', radius: 0.044 },
  torso_upper: { bone: 'spine_01', radius: 0.145 },
  torso_lower: { bone: 'pelvis', radius: 0.145 },
};

// =====================================================================
// Character: PBR + Cloth Vertex Physics + Dual Weapons + Dismemberable Mesh + Internal Organs
// =====================================================================
export class Character {
  group = new THREE.Group();
  yaw = 0;
  bones: THREE.Bone[] = [];
  boneMap = new Map<string, THREE.Bone>();
  mesh: THREE.SkinnedMesh;
  bodyMat: THREE.MeshStandardMaterial;
  contactShadow: THREE.Mesh;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction> = {};
  w: Record<string, number> = {};
  tw: Record<string, number> = {};
  rate: Record<string, number> = {};
  once: string | null = null;
  timeScale = 1;
  weaponBone!: THREE.Bone;
  sheathBone!: THREE.Bone;
  sheathPivot = new THREE.Group();
  katana: THREE.Group;
  sheath: THREE.Group;
  spear: THREE.Mesh;
  weaponType: WeaponType = 'katana';
  bladeId: BladeId = 'custom';
  private sheathPitch = 0;
  private sheathRoll = 0;
  private sheathVelP = 0;
  private sheathVelR = 0;
  protected leftHoldBlend = 0;
  private headYawSmooth = 0;
  private headPitchSmooth = 0;
  private turnLeanSmooth = 0;
  skeleton!: THREE.Skeleton;
  onceT = 0;
  curClip = 'idle';
  tint = new THREE.Color(1, 1, 1);

  // Cloth physics + gentle rain dampness + blood wetness uniforms (NEVER touches body anatomy!)
  clothUniforms = {
    uTime: { value: 0 },
    uClothVel: { value: new THREE.Vector3() },
    uClothWind: { value: new THREE.Vector3() },
    uBloodCoat: { value: 0 },
    uRainWet: { value: 0 },
  };
  bladeUniforms = {
    uBladeBlood: { value: 0 },
    uBladeMud: { value: 0 },
  };
  private prevPos = new THREE.Vector3();
  private prevYaw = 0;
  private smoothVel = new THREE.Vector3();

  // Gore & Anatomy
  model: CharacterModel;
  anatomy: InternalAnatomy;
  severedLimbs = new Set<LimbId>();
  stumpCaps: THREE.Object3D[] = [];
  xrayTimer = 0;
  bloodCoat = 0;
  bladeBlood = 0;
  bladeMud = 0;

  constructor(public A: Assets, public gore: GoreManager, modelType: 'ronin' | 'warrior' | 'mannequin' = 'ronin', tint?: THREE.Color) {
    this.model = modelType === 'mannequin' ? A.mannequin : (modelType === 'warrior' ? A.warrior : A.ronin);
    const sm = this.model.skeletonMeta;
    const inv: THREE.Matrix4[] = [];
    this.bones = sm.map((s: any) => {
      const b = new THREE.Bone();
      b.name = s.name;
      b.position.fromArray(s.pos);
      b.quaternion.fromArray(s.quat);
      this.boneMap.set(s.name, b);
      return b;
    });
    sm.forEach((s: any, i: number) => { if (s.parent >= 0) this.bones[s.parent].add(this.bones[i]); });
    this.bones[0].position.y = GROUND_OFFSET;
    this.bones[0].updateMatrixWorld(true);
    sm.forEach((s: any, i: number) => {
      if (s.bindWorldPos) {
        inv.push(new THREE.Matrix4().compose(
          new THREE.Vector3().fromArray(s.bindWorldPos),
          new THREE.Quaternion().fromArray(s.bindWorldQuat),
          new THREE.Vector3(1, 1, 1)
        ).invert());
      } else {
        inv.push(this.bones[i].matrixWorld.clone().invert());
      }
    });
    this.skeleton = new THREE.Skeleton(this.bones, inv);

    // Clone geometry container (shares vertex buffers, own dynamic index buffer for live dismemberment!)
    const geom = this.model.geometry.clone();
    geom.setIndex(new THREE.BufferAttribute(new Uint16Array(this.model.allIndices), 1));

    // Authentic Razor-Sharp Texture Material:
    // Uses the REAL 1536x1536 original Ronin T-Pose texture map when present (ZERO blurry vertex-color mud!),
    // falling back seamlessly to per-part procedural PBR for Warrior & UE4 Mannequin!
    const hasColorMap = !!this.model.colorMap;
    this.bodyMat = new THREE.MeshStandardMaterial({
      map: this.model.colorMap ?? null,
      vertexColors: !hasColorMap,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.55,
      side: THREE.DoubleSide,
    });
    if (tint) { this.tint.copy(tint); this.bodyMat.color.copy(tint); }
    this.bodyMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.clothUniforms.uTime;
      shader.uniforms.uClothVel = this.clothUniforms.uClothVel;
      shader.uniforms.uClothWind = this.clothUniforms.uClothWind;
      shader.uniforms.uBloodCoat = this.clothUniforms.uBloodCoat;
      shader.uniforms.uRainWet = this.clothUniforms.uRainWet;
      shader.uniforms.uHasMap = { value: hasColorMap ? 1.0 : 0.0 };

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `
          #include <common>
          attribute float aClothWeight;
          attribute float aPartId;
          uniform float uTime;
          uniform vec3 uClothVel;
          uniform vec3 uClothWind;
          varying float vClothW;
          varying float vPartId;
          varying vec3 vObjPos;
          varying vec3 vObjNor;
        `)
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vClothW = aClothWeight;
          vPartId = aPartId;
          vObjPos = position;
          vObjNor = normal;
        `)
        .replace('#include <skinning_vertex>', `
          #include <skinning_vertex>
          // Realistic cloth flutter & inertia on lower hakama/robe/sleeves ONLY (body remains 100% untouched!)
          if (aClothWeight > 0.005) {
            float w = aClothWeight;
            float phase = uTime * 5.2 + vObjPos.x * 7.5 + vObjPos.z * 6.5 - vObjPos.y * 5.5;
            float ripple = sin(phase) * 0.020 + cos(phase * 1.73 + vObjPos.x * 11.0) * 0.010;
            float gust = 0.7 + 0.3 * sin(uTime * 2.1 + vObjPos.z * 3.0);
            vec3 drag = -uClothVel * 0.048 * w;
            vec3 blow = uClothWind * 0.028 * gust * w;
            vec3 outDir = normalize(vec3(vObjPos.x, 0.0, vObjPos.z) + vec3(0.0001, 0.0, 0.0001));
            transformed.xyz += drag + blow + outDir * (abs(ripple) * 1.05 + length(uClothVel) * 0.014) * w;
            transformed.x += ripple * w;
            transformed.z += ripple * 0.80 * w;
          }
        `);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `
          #include <common>
          uniform float uTime;
          uniform float uBloodCoat;
          uniform float uRainWet;
          uniform float uHasMap;
          varying float vPartId;
          varying vec3 vObjPos;
          varying vec3 vObjNor;

          float chash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float cnoise(vec2 p) {
            vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(chash(i), chash(i + vec2(1.0, 0.0)), f.x), mix(chash(i + vec2(0.0, 1.0)), chash(i + vec2(1.0, 1.0)), f.x), f.y);
          }
          // Triplanar 2D coord free of UV stretching!
          vec2 triCoord(vec3 p, vec3 n) {
            vec3 an = abs(n);
            if (an.y > an.x && an.y > an.z) return p.xz;
            if (an.x > an.z) return p.zy;
            return p.xy;
          }
        `)
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          int pid = int(floor(vPartId + 0.5));
          vec2 tc = triCoord(vObjPos, vObjNor);
          float grung = cnoise(tc * 14.0) * 0.5 + cnoise(tc * 34.0) * 0.5;

          if (uHasMap > 0.5) {
            // RAZOR-SHARP ORIGINAL SAMURAI PHOTO TEXTURE (ronin_c.jpg): preserve 100% crisp woven linen, beads, rope & bandages!
            // Enhance ONLY top-facing bamboo Kasa hat crown (where orthographic front view grazes horizontally) with radial straw ribs!
            if (pid == 1 && vObjNor.y > 0.35) {
              float ang = atan(vObjPos.z, vObjPos.x);
              float rad = length(vObjPos.xz);
              float ribs = sin(ang * 64.0) * 0.5 + 0.5;
              float rings = sin(rad * 140.0) * 0.5 + 0.5;
              float weave = mix(ribs, rings, 0.45);
              vec3 strawTone = mix(vec3(0.32, 0.22, 0.11), vec3(0.62, 0.46, 0.24), weave);
              diffuseColor.rgb = mix(diffuseColor.rgb, strawTone, smoothstep(0.35, 0.78, vObjNor.y) * 0.78);
            }
          } else if (pid == 0) {
            // AUTHENTIC JAPANESE WOVEN LINEN KIMONO / HAKAMA (vertical stripes + fine cross-weave like reference!)
            float warp = sin(tc.x * 165.0) * 0.5 + 0.5;
            float weft = sin(tc.y * 165.0) * 0.5 + 0.5;
            float fineWeave = mix(warp, weft, 0.5);
            float stripe = smoothstep(0.62, 0.92, sin(tc.x * 46.0) * 0.5 + 0.5);
            float crossBar = smoothstep(0.76, 0.95, sin(tc.y * 42.0) * 0.5 + 0.5);
            float plaid = stripe * 0.26 + crossBar * 0.14;
            float wear = 0.72 + 0.44 * grung;
            diffuseColor.rgb = diffuseColor.rgb * (0.70 + 0.42 * fineWeave + plaid) * wear;
          } else if (pid == 1) {
            // RADIAL WOVEN BAMBOO / STRAW KASA HAT (radial ribs + concentric braided rings!)
            float ang = atan(vObjPos.z, vObjPos.x);
            float rad = length(vObjPos.xz);
            float ribs = sin(ang * 56.0) * 0.5 + 0.5;
            float rings = sin(rad * 125.0) * 0.5 + 0.5;
            float weave = mix(ribs, rings, 0.48);
            float age = 0.75 + 0.40 * cnoise(vec2(ang * 8.0, rad * 18.0));
            diffuseColor.rgb = mix(diffuseColor.rgb * 0.62, diffuseColor.rgb * 1.18, weave) * age;
          } else if (pid == 2) {
            // DIAGONALLY WRAPPED CLOTH BANDAGES (forearms & shins)
            float band = sin((vObjPos.y * 58.0 + vObjPos.x * 26.0)) * 0.5 + 0.5;
            float fold = smoothstep(0.05, 0.22, band);
            float weave = sin(tc.x * 180.0) * sin(tc.y * 180.0) * 0.12;
            diffuseColor.rgb = diffuseColor.rgb * (0.64 + 0.38 * fold + weave) * (0.78 + 0.32 * grung);
          } else if (pid == 3) {
            // THICK TWISTED HEMP OBI ROPE
            float twist = sin(vObjPos.x * 55.0 + vObjPos.y * 70.0 + vObjPos.z * 55.0) * 0.5 + 0.5;
            float strand = sin(vObjPos.x * 165.0 - vObjPos.y * 140.0) * 0.5 + 0.5;
            diffuseColor.rgb = diffuseColor.rgb * (0.58 + 0.55 * twist) * (0.85 + 0.25 * strand);
          } else if (pid == 4) {
            // AGED DARK WOOD PRAYER BEADS
            float grain = cnoise(tc * 45.0);
            diffuseColor.rgb *= 0.75 + 0.45 * grain;
          } else if (pid == 6) {
            // WEATHERED LACQUERED SAMURAI ARMOR / FORGED IRON PLATES
            float scratch = smoothstep(0.78, 0.94, cnoise(tc * 55.0));
            float plates = smoothstep(0.10, 0.24, sin(vObjPos.y * 52.0) * 0.5 + 0.5);
            diffuseColor.rgb = diffuseColor.rgb * (0.68 + 0.38 * plates) + vec3(0.14) * scratch;
          } else if (pid == 8) {
            // ICONIC UE4 SK_MANNEQUIN SATIN SILVER-GREY BIOMECHANICAL ARMOR PANELS
            float brushed = sin(tc.x * 220.0) * 0.025 + (cnoise(tc * 32.0) - 0.5) * 0.05;
            float panelGrid = smoothstep(0.94, 0.99, abs(sin(vObjPos.y * 28.0))) * 0.14;
            diffuseColor.rgb = diffuseColor.rgb * (0.96 + brushed - panelGrid);
          } else if (pid == 9) {
            // UE4 SK_MANNEQUIN DARK CARBON-RUBBER ARTICULATED JOINTS
            float rib = sin(vObjPos.y * 140.0 + vObjPos.x * 90.0) * 0.06;
            diffuseColor.rgb *= 0.92 + rib;
          } else {
            diffuseColor.rgb *= 0.82 + 0.28 * grung;
          }

          // Gentle, soft weather-linked rain dampness on clothes (builds smoothly during rain, dries naturally in sun!)
          float rainExpose = smoothstep(-0.08, 0.78, vObjNor.y);
          float rainStreak = smoothstep(0.62, 0.92, cnoise(vec2(vObjPos.x * 26.0 + vObjPos.z * 26.0, vObjPos.y * 7.5 + uTime * 1.35)));
          float rainWet = clamp((rainExpose * 0.65 + rainStreak * 0.25) * uRainWet, 0.0, 0.85);
          diffuseColor.rgb *= mix(1.0, 0.84, rainWet);

          // Realistic wet mud stains soaking lower kimono hem, leg wraps & sandals (y < 0.42m)!
          float mudLine = smoothstep(0.42, 0.04, vObjPos.y) * (0.45 + 0.55 * cnoise(vec2(vObjPos.x * 12.0, vObjPos.y * 16.0)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.042, 0.028), clamp(mudLine * 0.85, 0.0, 0.85));

          // Natural realistic dried/damp blood splatters localized on chest/sleeves/hem (NEVER neon, NEVER flooding whole robe/hat!)
          if (uBloodCoat > 0.01) {
            float hatBlock = (pid == 1) ? 0.12 : 1.0; // keep kasa hat nearly clean except tiny rim specks
            float fineDrops = smoothstep(0.68, 0.88, cnoise(tc * 38.0 + vec2(4.2, 1.9)));
            float midSplat = smoothstep(0.66 - uBloodCoat * 0.14, 0.86, cnoise(tc * 15.0 + vec2(3.1, 7.4)) * 0.7 + cnoise(vec2(tc.x * 28.0, tc.y * 8.0)) * 0.3);
            float bMask = clamp((midSplat * 0.65 + fineDrops * 0.45) * uBloodCoat * hatBlock, 0.0, 0.78);
            // Deep authentic dark crimson-brown soaked into fabric (realistic, never glowing red!)
            vec3 darkBlood = mix(vec3(0.055, 0.002, 0.004), vec3(0.11, 0.005, 0.007), fineDrops);
            diffuseColor.rgb = mix(diffuseColor.rgb, darkBlood, bMask);
          }
        `)
        .replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          int rpid = int(floor(vPartId + 0.5));
          // Cloth, straw, bandages, rope, mask are strictly MATTE (0.88..0.96 -> ZERO clay/plastic look!)
          if (rpid == 0 || rpid == 1 || rpid == 2 || rpid == 3 || rpid == 7) roughnessFactor = 0.93;
          else if (rpid == 4) roughnessFactor = 0.48;
          else if (rpid == 5) roughnessFactor = 0.76;
          else if (rpid == 6) roughnessFactor = 0.36;
          else if (rpid == 8) roughnessFactor = 0.28;
          else if (rpid == 9) roughnessFactor = 0.68;
          else roughnessFactor = 0.85;
          // Gentle soft wet sheen on shoulders/hat/sleeves ONLY while raining (dries back to crisp matte linen in sun!)
          float rainTop = smoothstep(-0.04, 0.76, vObjNor.y);
          float rainRun = smoothstep(0.64, 0.94, cnoise(vec2(vObjPos.x * 30.0 + vObjPos.z * 30.0, vObjPos.y * 8.5 + uTime * 1.5)));
          float wetHem = smoothstep(0.34, 0.04, vObjPos.y) * 0.45;
          float rainGloss = (rainTop * 0.36 + rainRun * 0.18) * uRainWet;
          roughnessFactor = mix(roughnessFactor, 0.46, clamp(rainGloss + wetHem + uBloodCoat * 0.16, 0.0, 0.68));
        `)
        .replace('#include <metalnessmap_fragment>', `
          #include <metalnessmap_fragment>
          int mpid = int(floor(vPartId + 0.5));
          metalnessFactor = (mpid == 6) ? 0.58 : ((mpid == 8) ? 0.24 : ((mpid == 9) ? 0.14 : 0.0));
        `)
        .replace('#include <normal_fragment_maps>', `
          #include <normal_fragment_maps>
          // Subtle triplanar micro-fabric / straw / rope relief without UV seams (keep UE4 mannequin sleek!)
          int npid = int(floor(vPartId + 0.5));
          if (npid != 8 && npid != 9) {
            vec2 ntc = triCoord(vObjPos, vObjNor);
            float nx = sin(ntc.x * 165.0) * 0.07 + (cnoise(ntc * 42.0) - 0.5) * 0.12;
            float ny = sin(ntc.y * 165.0) * 0.07 + (cnoise(ntc * 42.0 + 9.2) - 0.5) * 0.12;
            normal = normalize(normal + vec3(nx, ny, 0.0));
          }
        `);
    };

    this.mesh = new THREE.SkinnedMesh(geom, this.bodyMat);
    this.mesh.add(this.bones[0]);
    this.mesh.bind(this.skeleton, new THREE.Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);

    // Realistic grounded ambient-occlusion contact shadow directly under character in the mud!
    const csCv = document.createElement('canvas'); csCv.width = csCv.height = 128;
    const csG = csCv.getContext('2d')!;
    const csGr = csG.createRadialGradient(64, 64, 8, 64, 64, 62);
    csGr.addColorStop(0, 'rgba(0,0,0,0.85)');
    csGr.addColorStop(0.55, 'rgba(0,0,0,0.48)');
    csGr.addColorStop(1, 'rgba(0,0,0,0)');
    csG.fillStyle = csGr; csG.fillRect(0, 0, 128, 128);
    const csTex = new THREE.CanvasTexture(csCv);
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.MeshBasicMaterial({ map: csTex, transparent: true, depthWrite: false, opacity: 0.80 })
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.025;
    this.group.add(this.contactShadow);

    // Attach 3D Internal Organs & Skeleton inside torso!
    this.anatomy = new InternalAnatomy(this.bones, gore.M);

    // Weapons (Katana with live Blood & Mud blade staining shader + Sheath on bones)
    this.weaponBone = this.boneMap.get('weapon_r')!;
    this.sheathBone = this.boneMap.get('sword_holder')!;
    this.katana = new THREE.Group();
    this.sheath = A.sheathModel.clone(true);
    this.spear = new THREE.Mesh(A.spearGeo, A.spearMat);
    this.spear.visible = false;
    this.weaponBone.add(this.katana);
    this.group.add(this.spear);
    // Mount sheath inside damped spring pendulum pivot at waist so scabbard sways & bounces realistically!
    this.sheathBone.add(this.sheathPivot);
    this.sheathPivot.add(this.sheath);
    this.setBlade('custom');
    this.setWeapon('katana');

    this.mixer = new THREE.AnimationMixer(this.group);
    for (const id of ALL_LOCO) {
      if (!A.clips[id]) continue;
      const a = this.act(id);
      a.play();
      a.setEffectiveWeight(0);
      this.w[id] = 0;
      this.tw[id] = 0;
    }
    this.w.idle = 1;
    this.tw.idle = 1;
  }

  /** Equip any Kagurabachi Enchanted Blade or Custom Katana with live blood & mud blade staining! */
  setBlade(id: BladeId) {
    this.bladeId = id;
    this.katana.clear();
    const model = this.A.bladeModels[id].clone(true);
    const patchMat = (srcMat: THREE.Material): THREE.Material => {
      const m = srcMat.clone();
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uBladeBlood = this.bladeUniforms.uBladeBlood;
        shader.uniforms.uBladeMud = this.bladeUniforms.uBladeMud;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vBladePos;`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBladePos = position;`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `
            #include <common>
            uniform float uBladeBlood;
            uniform float uBladeMud;
            varying vec3 vBladePos;
            float bhash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float bnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
              return mix(mix(bhash(i),bhash(i+vec2(1,0)),f.x), mix(bhash(i+vec2(0,1)),bhash(i+vec2(1,1)),f.x), f.y); }
          `)
          .replace('#include <color_fragment>', `
            #include <color_fragment>
            float onBlade = smoothstep(0.14, 0.24, vBladePos.z);
            if (onBlade > 0.01) {
              float tipBias = smoothstep(0.28, 1.15, vBladePos.z);
              if (uBladeMud > 0.01) {
                float mn = bnoise(vec2(vBladePos.z * 14.0, vBladePos.y * 42.0 + 3.1)) * 0.65
                         + bnoise(vec2(vBladePos.z * 32.0, vBladePos.x * 55.0)) * 0.35;
                float mudMask = smoothstep(0.68 - uBladeMud * 0.44 - tipBias * 0.16, 0.86, mn) * onBlade * uBladeMud;
                vec3 wetMudCol = mix(vec3(0.055, 0.036, 0.022), vec3(0.11, 0.075, 0.048), mn);
                diffuseColor.rgb = mix(diffuseColor.rgb, wetMudCol, clamp(mudMask * 0.92, 0.0, 0.90));
              }
              if (uBladeBlood > 0.01) {
                float bn = bnoise(vec2(vBladePos.z * 18.0 + 7.2, vBladePos.y * 48.0)) * 0.62
                         + bnoise(vec2(vBladePos.z * 44.0, vBladePos.x * 60.0 + 1.4)) * 0.38;
                float bMask = smoothstep(0.66 - uBladeBlood * 0.46 - tipBias * 0.14, 0.85, bn) * onBlade * uBladeBlood;
                vec3 darkBlood = mix(vec3(0.05, 0.001, 0.003), vec3(0.26, 0.006, 0.011), bn);
                diffuseColor.rgb = mix(diffuseColor.rgb, darkBlood, clamp(bMask * 0.94, 0.0, 0.92));
              }
            }
          `)
          .replace('#include <roughnessmap_fragment>', `
            #include <roughnessmap_fragment>
            float onBladeR = smoothstep(0.14, 0.24, vBladePos.z);
            if (onBladeR > 0.01) {
              roughnessFactor = mix(roughnessFactor, 0.10, clamp(uBladeBlood * 0.65 * onBladeR, 0.0, 0.65));
              roughnessFactor = mix(roughnessFactor, 0.38, clamp(uBladeMud * 0.55 * onBladeR, 0.0, 0.55));
            }
          `);
      };
      return m;
    };
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        mesh.castShadow = true;
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map(patchMat)
          : patchMat(mesh.material);
      }
    });
    this.katana.add(model);
  }

  setWeapon(type: WeaponType) {
    this.weaponType = type;
    const hasArm = !this.severedLimbs.has('arm_r');
    this.katana.visible = type === 'katana' && hasArm;
    this.sheath.visible = type === 'katana';
    this.spear.visible = type === 'spear' && hasArm;
    if (type === 'spear' && this.w) {
      for (const k of Object.keys(this.w)) { this.w[k] = 0; this.tw[k] = 0; }
      this.w.sp_idle_combat = 1; this.tw.sp_idle_combat = 1;
    }
  }

  info(id: string): ClipInfo {
    return this.A.clips[id] ?? this.A.clips.idle;
  }
  hasClip(id: string) { return !!this.A.clips[id]; }
  act(id: string) { return (this.actions[id] ??= this.mixer.clipAction(this.info(id).clip)); }

  setLoco(t: Record<string, number>, fade = 0.2, ts: Record<string, number> = {}) {
    for (const id of Object.keys(this.tw)) {
      if (ALL_LOCO.includes(id)) {
        const v = t[id] ?? 0;
        if (this.tw[id] !== v) { this.tw[id] = v; this.rate[id] = 1 / fade; }
      } else if (this.tw[id] > 0) {
        this.tw[id] = 0; this.rate[id] = 1 / fade;
      }
    }
    for (const id of Object.keys(t)) {
      if (!this.hasClip(id)) continue;
      if (!(id in this.tw)) { this.tw[id] = t[id]; this.w[id] = 0; this.rate[id] = 1 / fade; }
    }
    for (const id of Object.keys(ts)) {
      if (this.hasClip(id)) this.act(id).timeScale = ts[id];
    }
    this.once = null;
  }

  playOnce(id: string, fade = 0.12, speed = 1, start = 0) {
    if (!this.hasClip(id)) id = 'idle_combat';
    const a = this.act(id);
    const info = this.info(id);
    if (!(this.w[id] > 0.001)) this.w[id] = 0;
    a.reset();
    a.setLoop(info.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !info.loop;
    a.timeScale = speed;
    a.time = start;
    a.enabled = true;
    a.play();
    a.setEffectiveWeight(this.w[id]);
    for (const k of Object.keys(this.tw)) if (k !== id) { this.tw[k] = 0; this.rate[k] = 1 / fade; }
    this.tw[id] = 1;
    this.rate[id] = 1 / fade;
    this.once = id;
    this.onceT = start;
    this.curClip = id;
  }

  get onceDone() { return !!this.once && this.onceT >= this.info(this.once).dur - 1e-3; }

  sampleRM(info: ClipInfo, t: number, out: THREE.Vector3): number {
    if (!info.rmPos || !info.rmQuat) { out.set(0, 0, 0); return 0; }
    const f = Math.min(info.n - 1.0001, Math.max(0, t / info.dt));
    const i = Math.floor(f), k = f - i;
    const p = info.rmPos, q = info.rmQuat;
    out.set(
      p[i * 3] * (1 - k) + p[i * 3 + 3] * k,
      p[i * 3 + 1] * (1 - k) + p[i * 3 + 4] * k,
      p[i * 3 + 2] * (1 - k) + p[i * 3 + 5] * k
    );
    const qy = q[i * 4 + 1] * (1 - k) + q[i * 4 + 5] * k;
    const qw = q[i * 4 + 3] * (1 - k) + q[i * 4 + 7] * k;
    return 2 * Math.atan2(qy, qw);
  }

  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();

  stepAnim(dt: number, rmScale = 1, time = 0, wind?: { x: number; z: number }, lookYaw?: number, lookPitch?: number, isArmed = true, lockYaw = false, allowLeftHold = true) {
    const sdt = dt * this.timeScale;
    let sum = 0;
    const ids = Object.keys(this.w);
    for (const id of ids) {
      const t = this.tw[id] ?? 0;
      const r = (this.rate[id] ?? 5) * dt;
      const d = t - this.w[id];
      this.w[id] += Math.abs(d) <= r ? d : Math.sign(d) * r;
      sum += this.w[id];
    }
    for (const id of ids) {
      const a = this.act(id);
      const wn = sum > 1e-4 ? this.w[id] / sum : 0;
      a.setEffectiveWeight(wn);
      if (!ALL_LOCO.includes(id) && this.w[id] <= 0 && (this.tw[id] ?? 0) === 0 && id !== this.once) {
        if (a.isRunning()) a.stop();
      }
    }
    let t0 = 0;
    let info: ClipInfo | null = null;
    if (this.once) { info = this.info(this.once); t0 = this.act(this.once).time; }
    this.mixer.update(sdt);
    // IRONCLAD KATANA HAND-LOCK: never allow weapon_r to snap to sheathed bind offset or float away during ANY attack or blend!
    if (isArmed && this.weaponType === 'katana' && this.once !== 'draw' && this.once !== 'sheathe') {
      if (this.weaponBone.position.distanceTo(COMBAT_WEAPON_POS) > 0.055) {
        this.weaponBone.position.copy(COMBAT_WEAPON_POS);
        this.weaponBone.quaternion.copy(COMBAT_WEAPON_QUAT);
      }
    }
    if (this.once && info) {
      const a = this.act(this.once);
      const t1 = Math.min(a.time, info.dur);
      this.onceT = t1;
      if (info.rmPos && t1 > t0 && this.timeScale > 0.01) {
        const yaw0 = this.sampleRM(info, t0, this.tmpA);
        const p0 = this.tmpA.clone();
        const yaw1 = this.sampleRM(info, t1, this.tmpB);
        const wn = sum > 1e-4 ? this.w[this.once] / sum : 1;
        const d = this.tmpB.sub(p0).multiplyScalar(rmScale * Math.min(1, wn * 1.4)).applyAxisAngle(Y, this.yaw);
        this.group.position.add(d);
        // Never allow root-motion yaw spin while dead or knocked down!
        if (!lockYaw) this.yaw += angDiff(yaw0, yaw1) * wn;
      }
    }
    this.group.rotation.y = this.yaw;

    let curYawVel = 0;
    // Update cloth vertex shader inertia + storm wind (in character local space!)
    if (dt > 0.0005) {
      const worldV = this.tmpA.copy(this.group.position).sub(this.prevPos).divideScalar(dt);
      const yawVel = angDiff(this.prevYaw, this.yaw) / dt;
      curYawVel = yawVel;
      worldV.applyAxisAngle(Y, -this.yaw);
      worldV.x += yawVel * 0.45;
      this.smoothVel.lerp(worldV.clampLength(0, 9), Math.min(1, dt * 8));
      this.clothUniforms.uClothVel.value.copy(this.smoothVel);
      if (wind) {
        this.tmpB.set(wind.x, 0, wind.z).applyAxisAngle(Y, -this.yaw);
        this.clothUniforms.uClothWind.value.copy(this.tmpB);
      }
      this.prevPos.copy(this.group.position);
      this.prevYaw = this.yaw;
    }

    // Natural Athletic Torso Turn-Lean / Banking + Real-Time Head/Neck Look-At toward Camera Direction!
    const spdXZ = Math.hypot(this.smoothVel.x, this.smoothVel.z);
    const leanTarget = THREE.MathUtils.clamp(curYawVel * Math.min(1, spdXZ / 2.2) * 0.055, -0.22, 0.22);
    this.turnLeanSmooth = THREE.MathUtils.lerp(this.turnLeanSmooth, leanTarget, Math.min(1, dt * 8.5));
    const spine2 = this.boneMap.get('spine_02');
    if (spine2 && !this.severedLimbs.has('torso_upper')) {
      spine2.rotateZ(-this.turnLeanSmooth);
    }

    const canLook = lookYaw !== undefined && !lockYaw && !this.severedLimbs.has('head');
    const rawRelYaw = canLook ? angDiff(this.yaw, lookYaw!) : 0;
    // ONLY turn head naturally within a realistic forward cone (±75° -> clamped to ±39° neck turn; NEVER 360° owl spin!)
    const inFrontCone = canLook && Math.abs(rawRelYaw) < 1.32;
    const atkScale = this.once ? 0.25 : 1.0;
    const wantHeadYaw = inFrontCone ? THREE.MathUtils.clamp(rawRelYaw, -0.68, 0.68) * atkScale : 0;
    const wantHeadPitch = inFrontCone ? THREE.MathUtils.clamp(lookPitch ?? 0, -0.22, 0.22) * atkScale : 0;
    const headRate = inFrontCone ? 7.5 : 18.0;
    this.headYawSmooth = THREE.MathUtils.lerp(this.headYawSmooth, wantHeadYaw, Math.min(1, dt * headRate));
    this.headPitchSmooth = THREE.MathUtils.lerp(this.headPitchSmooth, wantHeadPitch, Math.min(1, dt * headRate));

    if (Math.abs(this.headYawSmooth) > 0.004 || Math.abs(this.headPitchSmooth) > 0.004) {
      // Pure natural neck + head turn (NO spine_03 twist -> ZERO shoulder/hat stretching!)
      const neck = this.boneMap.get('neck_01');
      const head = this.boneMap.get('head');
      if (neck) {
        neck.rotateX(this.headYawSmooth * 0.42);
        neck.rotateY(-this.headPitchSmooth * 0.35);
      }
      if (head) {
        head.rotateX(this.headYawSmooth * 0.58);
        head.rotateY(-this.headPitchSmooth * 0.65);
      }
    }

    // Dynamic Waist Sheath (Bainha) Damped Spring Sway Physics + Exact Inward Closed Left-Fist Wrist Alignment!
    const strideBob = spdXZ > 0.25 ? Math.sin(time * (spdXZ > 3.0 ? 11.5 : 7.8)) * Math.min(0.14, spdXZ * 0.032) : Math.sin(time * 2.1) * 0.014;
    const targetPitch = THREE.MathUtils.clamp(-this.smoothVel.z * 0.042 + strideBob, -0.34, 0.34);
    const targetRoll = THREE.MathUtils.clamp(this.smoothVel.x * 0.055 + curYawVel * 0.065 + strideBob * 0.5, -0.36, 0.36);
    const kSpring = 46, damp = 7.2;
    this.sheathVelP += ((targetPitch - this.sheathPitch) * kSpring - this.sheathVelP * damp) * dt;
    this.sheathVelR += ((targetRoll - this.sheathRoll) * kSpring - this.sheathVelR * damp) * dt;
    this.sheathPitch = THREE.MathUtils.clamp(this.sheathPitch + this.sheathVelP * dt, -0.40, 0.40);
    this.sheathRoll = THREE.MathUtils.clamp(this.sheathRoll + this.sheathVelR * dt, -0.40, 0.40);
    this.sheathPivot.rotation.set(this.sheathPitch, 0, this.sheathRoll);

    // ZERO-CONTORTION DIRECTION-INVARIANT LEFT ARM PRONATION:
    // Pure local forearm + wrist pronation (NO upperarm_l twist, NO world atan2 ±180° flip when turning/looking!)
    const lArmL = this.boneMap.get('lowerarm_l');
    const handL = this.boneMap.get('hand_l');
    const wantHold = (allowLeftHold && this.weaponType === 'katana' && !this.once && !this.severedLimbs.has('arm_l')) ? 1 : 0;
    this.leftHoldBlend = THREE.MathUtils.lerp(this.leftHoldBlend, wantHold, Math.min(1, dt * (wantHold > 0 ? 9 : 24)));
    if (handL && this.leftHoldBlend > 0.02 && this.weaponType === 'katana' && !this.severedLimbs.has('arm_l')) {
      const w = this.leftHoldBlend;
      // Verified sign-consistent across idle, idle_combat, walk_combat & run_combat: turns palm cleanly INWARD in ALL 360° headings!
      if (lArmL) {
        lArmL.rotateX(-1.05 * w);
        lArmL.rotateZ(this.sheathPitch * 0.12 * w);
      }
      handL.rotateX(-0.48 * w);
    }

    this.clothUniforms.uTime.value = time;
    this.clothUniforms.uBloodCoat.value = this.bloodCoat;
    this.bladeUniforms.uBladeBlood.value = this.bladeBlood;
    this.bladeUniforms.uBladeMud.value = this.bladeMud;

    // Update internal beating heart & X-ray 3D visual mode
    if (this.xrayTimer > 0) {
      this.xrayTimer = Math.max(0, this.xrayTimer - dt);
      this.mesh.material = this.xrayTimer > 0 ? this.gore.M.xrayBody : this.bodyMat;
      this.anatomy.setXray(this.xrayTimer > 0);
    }
    this.anatomy.update(time);
    this.updateSpearGrip();
  }

  /** Smoothly update gentle rain dampness on clothes & light rain-rinsing of blade blood/mud */
  setRainWetness(rainAmt: number, dt: number) {
    const rate = rainAmt > this.clothUniforms.uRainWet.value ? 0.35 : 0.18;
    this.clothUniforms.uRainWet.value = THREE.MathUtils.lerp(
      this.clothUniforms.uRainWet.value,
      THREE.MathUtils.clamp(rainAmt, 0, 1),
      Math.min(1, dt * rate)
    );
    if (rainAmt > 0.15) {
      this.bladeBlood = Math.max(0, this.bladeBlood - dt * 0.012 * rainAmt);
      this.bladeMud = Math.max(0, this.bladeMud - dt * 0.016 * rainAmt);
    }
  }

  /** Accurate weapon blade/spear segment in world space! */
  private lastSpearDir = new THREE.Vector3(0, 0, 1);
  private spearQ = new THREE.Quaternion();
  private spearZ = new THREE.Vector3(0, 0, 1);

  /** Real-time 2-Hand Spear Grip IK: locks spear shaft straight through BOTH right & left palms every single frame! */
  updateSpearGrip() {
    if (this.weaponType !== 'spear' || !this.spear.visible) return;
    const hr = this.boneMap.get('hand_r');
    const hl = this.boneMap.get('hand_l');
    if (!hr || !hl) return;
    this.group.updateMatrixWorld(true);
    const invGroup = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const pR = new THREE.Vector3(); hr.getWorldPosition(pR); pR.applyMatrix4(invGroup);
    const pL = new THREE.Vector3(); hl.getWorldPosition(pL); pL.applyMatrix4(invGroup);
    // Offset slightly into closed palms from wrist joint
    const fr = this.boneMap.get('middle_01_r');
    const fl = this.boneMap.get('middle_01_l');
    if (fr) { const m = new THREE.Vector3(); fr.getWorldPosition(m); m.applyMatrix4(invGroup); pR.lerp(m, 0.55); }
    if (fl) { const m = new THREE.Vector3(); fl.getWorldPosition(m); m.applyMatrix4(invGroup); pL.lerp(m, 0.55); }

    const diff = pL.clone().sub(pR);
    const dist = diff.length();
    if (dist > 0.16) {
      diff.divideScalar(dist);
      this.lastSpearDir.lerp(diff, 0.65).normalize();
    }
    this.spear.position.copy(pR);
    this.spearQ.setFromUnitVectors(this.spearZ, this.lastSpearDir);
    this.spear.quaternion.copy(this.spearQ);
  }

  bladeSeg(h: THREE.Vector3, t: THREE.Vector3) {
    if (this.weaponType === 'spear') {
      this.updateSpearGrip();
      this.spear.updateWorldMatrix(true, false);
      h.set(0, 0, 0.68).applyMatrix4(this.spear.matrixWorld);
      t.set(0, 0, 1.62).applyMatrix4(this.spear.matrixWorld);
    } else {
      this.weaponBone.updateWorldMatrix(true, false);
      h.set(-0.046, -0.024, 0.14).applyMatrix4(this.weaponBone.matrixWorld);
      t.set(-0.046, -0.024, 1.24).applyMatrix4(this.weaponBone.matrixWorld);
    }
  }

  /** Real-time 3D dismemberment: strips limb triangles from SkinnedMesh, spawns physics severed limb + wet flesh stump cap! */
  severLimb(limb: LimbId, cutDir: THREE.Vector3): SeveredPiece | null {
    if (this.severedLimbs.has(limb) || limb === 'torso_lower') return null;
    const toRemove: LimbId[] = [limb];
    if (limb === 'leg_l') toRemove.push('foot_l');
    if (limb === 'leg_r') toRemove.push('foot_r');
    if (limb === 'torso_upper') toRemove.push('head', 'arm_l', 'arm_r');

    // Bake world-space posed geometry of the severed limb(s) at the exact impact frame!
    this.group.updateMatrixWorld(true);
    this.skeleton.update();
    const srcPos = this.model.geometry.attributes.position as THREE.BufferAttribute;
    const srcNor = this.model.geometry.attributes.normal as THREE.BufferAttribute;
    const srcCol = this.model.geometry.attributes.color as THREE.BufferAttribute;
    const srcUv = this.model.geometry.attributes.uv as THREE.BufferAttribute;

    const limbIndices: number[] = [];
    for (const l of toRemove) {
      if (this.severedLimbs.has(l)) continue;
      this.severedLimbs.add(l);
      const arr = this.model.limbTriangles[l];
      for (let i = 0; i < arr.length; i++) limbIndices.push(arr[i]);
    }
    if (limbIndices.length < 9) return null;

    // Remap unique vertices for the detached limb piece
    const vMap = new Map<number, number>();
    const uniqueV: number[] = [];
    const newIdx = new Uint16Array(limbIndices.length);
    for (let i = 0; i < limbIndices.length; i++) {
      const ov = limbIndices[i];
      let nv = vMap.get(ov);
      if (nv === undefined) { nv = uniqueV.length; vMap.set(ov, nv); uniqueV.push(ov); }
      newIdx[i] = nv;
    }

    const bakedP = new Float32Array(uniqueV.length * 3);
    const bakedN = new Float32Array(uniqueV.length * 3);
    const bakedC = new Float32Array(uniqueV.length * 3);
    const bakedUV = new Float32Array(uniqueV.length * 2);
    const v = new THREE.Vector3();
    const center = new THREE.Vector3();

    for (let i = 0; i < uniqueV.length; i++) {
      const ov = uniqueV[i];
      v.fromBufferAttribute(srcPos, ov);
      this.mesh.applyBoneTransform(ov, v);
      v.applyMatrix4(this.mesh.matrixWorld);
      bakedP[i * 3] = v.x; bakedP[i * 3 + 1] = v.y; bakedP[i * 3 + 2] = v.z;
      center.add(v);
      bakedN[i * 3] = srcNor.getX(ov); bakedN[i * 3 + 1] = srcNor.getY(ov); bakedN[i * 3 + 2] = srcNor.getZ(ov);
      bakedC[i * 3] = srcCol.getX(ov); bakedC[i * 3 + 1] = srcCol.getY(ov); bakedC[i * 3 + 2] = srcCol.getZ(ov);
      bakedUV[i * 2] = srcUv.getX(ov); bakedUV[i * 2 + 1] = srcUv.getY(ov);
    }
    center.divideScalar(uniqueV.length);
    for (let i = 0; i < uniqueV.length; i++) {
      bakedP[i * 3] -= center.x; bakedP[i * 3 + 1] -= center.y; bakedP[i * 3 + 2] -= center.z;
    }

    const detachedGeo = new THREE.BufferGeometry();
    detachedGeo.setAttribute('position', new THREE.BufferAttribute(bakedP, 3));
    detachedGeo.setAttribute('normal', new THREE.BufferAttribute(bakedN, 3));
    detachedGeo.setAttribute('color', new THREE.BufferAttribute(bakedC, 3));
    detachedGeo.setAttribute('uv', new THREE.BufferAttribute(bakedUV, 2));
    detachedGeo.setIndex(new THREE.BufferAttribute(newIdx, 1));
    detachedGeo.computeVertexNormals();

    // Rebuild remaining body index buffer (excluding all severed limbs)
    const remaining: number[] = [];
    (Object.keys(this.model.limbTriangles) as LimbId[]).forEach((k) => {
      if (this.severedLimbs.has(k)) return;
      const arr = this.model.limbTriangles[k];
      for (let i = 0; i < arr.length; i++) remaining.push(arr[i]);
    });
    this.mesh.geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(remaining), 1));

    // Attach realistic layered flesh+bone stump cap to the character's parent bone!
    const stumpInfo = LIMB_STUMP_BONE[limb];
    const stumpBone = this.boneMap.get(stumpInfo.bone) ?? this.bones[1];
    const cap = createFleshStumpCap(this.gore.M, stumpInfo.radius, true);
    stumpBone.add(cap);
    this.stumpCaps.push(cap);

    // If torso bisected or severely opened, EXPOSE realistic beating 3D organs inside!
    if (limb === 'torso_upper') {
      this.anatomy.setExposed(true);
    }

    // Drop weapon if right arm severed!
    let droppedWeapon: THREE.Object3D | undefined;
    if (toRemove.includes('arm_r')) {
      this.katana.visible = false;
      this.spear.visible = false;
      droppedWeapon = this.weaponType === 'spear'
        ? new THREE.Mesh(this.A.spearGeo, this.A.spearMat)
        : this.katana.clone(true);
      if (droppedWeapon) droppedWeapon.visible = true;
    }

    // Static clone material (without skinning) for the flying detached limb / head
    const detachedMat = new THREE.MeshStandardMaterial({
      map: this.model.colorMap ?? null,
      vertexColors: !this.model.colorMap,
      normalMap: this.model.normalMap,
      color: this.tint,
      roughness: 0.48,
      metalness: 0.14,
      side: THREE.DoubleSide,
    });
    const piece = this.gore.spawnSeveredLimb(detachedGeo, detachedMat, center, cutDir, stumpInfo.radius * 0.9, droppedWeapon, limb === 'head');
    this.bloodCoat = Math.min(1, this.bloodCoat + 0.5);
    return piece;
  }

  /** Total Full-Body Dismemberment: cleaves head + both arms + both legs + upper torso into tumbling airborne limbs in slow-mo! */
  severFullBody(cutDir: THREE.Vector3): { headPiece: SeveredPiece | null; count: number } {
    const baseDir = cutDir.clone().normalize();
    const right = new THREE.Vector3(-baseDir.z, 0, baseDir.x).normalize();
    const order: { limb: LimbId; dir: THREE.Vector3; boostY: number; speedMul: number }[] = [
      { limb: 'head', dir: baseDir.clone().multiplyScalar(0.85).add(new THREE.Vector3(0, 1.35, 0)), boostY: 4.1, speedMul: 1.15 },
      { limb: 'arm_l', dir: right.clone().multiplyScalar(-1.1).addScaledVector(baseDir, 0.55).add(new THREE.Vector3(0, 0.95, 0)), boostY: 3.3, speedMul: 1.18 },
      { limb: 'arm_r', dir: right.clone().multiplyScalar(1.1).addScaledVector(baseDir, 0.55).add(new THREE.Vector3(0, 0.95, 0)), boostY: 3.4, speedMul: 1.22 },
      { limb: 'leg_l', dir: right.clone().multiplyScalar(-0.85).addScaledVector(baseDir, -0.35).add(new THREE.Vector3(0, 0.65, 0)), boostY: 2.35, speedMul: 0.92 },
      { limb: 'leg_r', dir: right.clone().multiplyScalar(0.85).addScaledVector(baseDir, 0.45).add(new THREE.Vector3(0, 0.65, 0)), boostY: 2.45, speedMul: 0.96 },
      { limb: 'torso_upper', dir: baseDir.clone().multiplyScalar(0.65).add(new THREE.Vector3(0, 1.15, 0)), boostY: 2.85, speedMul: 0.88 },
    ];
    let headPiece: SeveredPiece | null = null;
    let count = 0;
    for (const item of order) {
      if (this.severedLimbs.has(item.limb)) continue;
      const p = this.severLimb(item.limb, item.dir);
      if (p) {
        p.vel.multiplyScalar(item.speedMul);
        p.vel.y = Math.max(p.vel.y, item.boostY);
        this.gore.spawnBloodSpray(p.pos, item.dir, 14, 0.85);
        if (item.limb === 'head') headPiece = p;
        count++;
      }
    }
    this.anatomy.setExposed(true);
    this.bloodCoat = 1.0;
    return { headPiece, count };
  }

  /** Trigger temporary 3D X-Ray vision directly on this character's skeleton & organs */
  triggerXray3D(dur = 1.25) {
    this.xrayTimer = Math.max(this.xrayTimer, dur);
    this.mesh.material = this.gore.M.xrayBody;
    this.anatomy.setXray(true);
  }
}

// =====================================================================
// Geometry helper
// =====================================================================
const _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _r = new THREE.Vector3();
function segSegDist(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3, outP?: THREE.Vector3) {
  _d1.subVectors(q1, p1); _d2.subVectors(q2, p2); _r.subVectors(p1, p2);
  const a = _d1.dot(_d1), e = _d2.dot(_d2), f = _d2.dot(_r);
  let s = 0, t = 0;
  const c = _d1.dot(_r), b = _d1.dot(_d2), den = a * e - b * b;
  s = den > 1e-8 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
  t = (b * s + f) / e;
  if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
  else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
  const c1 = p1.clone().addScaledVector(_d1, s);
  const c2 = p2.clone().addScaledVector(_d2, t);
  if (outP) outP.copy(c1);
  return c1.distanceTo(c2);
}

// =====================================================================
// Fighter: Full Expanded Combat State Machine (Katana + Spear + Freeflow + Gore + Hemorrhage + Mud + Dash Ghosts)
// =====================================================================
export class Fighter extends Character {
  hp = 100; maxHp = 100; posture = 0; armed = false; state: FState = 'free'; st = 0;
  cmd = emptyCmd(); target: Fighter | null = null;
  targetLimb: LimbId | null = null;
  isPlayer = false; name = ''; curSpeed = 0;
  atk: {
    id: string; info: ClipInfo; wins: ClipEvent[]; hit: Set<number>[];
    dmgMul: number; counter: boolean; heavyTag: boolean; martial: boolean;
    swungSound: boolean[];
  } | null = null;
  combo = { group: 0, step: 0, lastGroup: 0, buffer: 0, count: 0 };
  blockT = 99; blockHeld = false; parryArmT = 0; parryTarget: Fighter | null = null; counterWindow = 0; invuln = false; dmgMul = 1; recentClips: string[] = [];
  prevH = new THREE.Vector3(); prevT = new THREE.Vector3(); hasPrev = false;
  hitFlash = 0; dodgeId = ''; downPhase = 0; execKill = 0; execDone = false; execPartner: Fighter | null = null;
  execDist = 1.02; execParryMode = false; staggerTimer = 0;
  execSwings: { t: number; dir: number[]; done: boolean; final: boolean }[] = [];
  ai = { mode: 'approach', t: 0, cd: rnd(0.5, 1.5), plan: 0, circle: 1, aggression: 1 };
  lastSelect = '';
  lastParryLeft = false;
  id = Math.floor(Math.random() * 1e9);

  // Hemorrhage & Per-Foot real-time mud contact tracking + Dash afterimage timer
  bleeding = 0;        // seconds of active arterial hemorrhage remaining
  bleedBone = 'spine_02';
  private bleedTick = 0;
  private feetState = [
    { ankle: 'foot_l', ball: 'ball_l', prevX: 0, prevZ: 0, init: false, planted: false, splashCd: 0 },
    { ankle: 'foot_r', ball: 'ball_r', prevX: 0, prevZ: 0, init: false, planted: false, splashCd: 0 },
  ];
  private footTmpA = new THREE.Vector3();
  private footTmpB = new THREE.Vector3();
  private footVel = new THREE.Vector3();
  private ghostAccum = 0;
  private lastSwingSfxT = -9;

  // Real Vertical Jump + Double-Jump + Aerial Combat Physics!
  airY = 0;
  airVy = 0;
  airJumps = 0;
  airAtkCount = 0;     // caps aerial attack chains per jump so player NEVER flies infinitely!
  jumpPhase = 0;       // 0=takeoff, 1=airborne loop, 2=landing
  isAirAtk = false;
  isPlunging = false;
  private airVelX = 0;
  private airVelZ = 0;

  constructor(A: Assets, public world: World, modelType: 'ronin' | 'warrior' | 'mannequin' = 'ronin', tint?: THREE.Color) {
    super(A, world.gore, modelType, tint);
  }

  get pos() { return this.group.position; }
  get alive() { return this.state !== 'dead'; }
  get blocking() { return this.state === 'block'; }
  get lowHp() { return this.hp <= this.maxHp * 0.35; }
  get executable() {
    return this.alive && this.state !== 'exec' && this.state !== 'execTarget' &&
      (this.state === 'staggered' || this.state === 'down' || (this.lowHp && this.state !== 'attack'));
  }
  forward() { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  local(v: THREE.Vector3) { return v.clone().applyAxisAngle(Y, -this.yaw); }
  dist(o: Fighter) { return Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z); }
  private setState(s: FState) { this.state = s; this.st = 0; }
  private faceTo(p: THREE.Vector3, rate: number, dt: number) {
    const want = Math.atan2(p.x - this.pos.x, p.z - this.pos.z);
    const d = angDiff(this.yaw, want);
    this.yaw += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
  }
  private note(id: string) { this.recentClips.push(id); if (this.recentClips.length > 8) this.recentClips.shift(); }

  /** Switch weapon cleanly between Katana & Optimized Yari Spear */
  switchWeapon(w: WeaponType) {
    if (this.weaponType === w || !this.alive || this.state === 'exec' || this.state === 'execTarget') return;
    this.setWeapon(w);
    this.armed = true;
    this.atk = null;
    this.setState('free');
    this.playOnce(w === 'spear' ? 'sp_draw' : 'draw', 0.14, 1.35);
    this.setState('draw');
    this.world.onDraw(this);
    this.world.log(`${this.name} equipou ${w === 'spear' ? 'Lança Yari' : 'Katana'}`);
  }

  // ---- Intelligent multi-weapon combo selection (Katana 11 chains incl. V02 + Spear 6 chains incl. Air + Freeflow!) ----
  selectLight(): { id: string; group: number } {
    const t = this.target;
    const d = t ? this.dist(t) : 2.2;
    const running = this.curSpeed > 3.0;

    if (this.weaponType === 'spear') {
      if (running && d > 2.4) return { id: pick(['sp_run_atk1', 'sp_run_atk2', 'sp_dash_atk']), group: 0 };
      if (t && t.blocking && Math.random() < 0.65) return { id: pick(['sp_skill_2', 'sp_skill_3', 'sp_skill_3v2']), group: 0 };
      const cands: { id: string; group: number; score: number }[] = [];
      for (const g of [1, 2, 3, 4, 5, 6]) {
        const id = g === 6 ? 'sp_air_1' : `sp_atk${g}_1`;
        if (!this.hasClip(id)) continue;
        const c = this.info(id);
        let score = -Math.abs((c.rmDist ?? 0) - Math.max(0, d - 1.35)) * 0.7 + rnd(0, 1.45);
        if (10 + g === this.combo.lastGroup) score -= 2.5;
        if (this.recentClips.includes(id)) score -= 1.2;
        cands.push({ id, group: 10 + g, score });
      }
      cands.sort((a, b) => b.score - a.score);
      return cands[0];
    }

    // Katana: 11 distinct combo trees (atk1..4, wave, air, airw + ALL 4 V02 combo trees kv2a..d) + lightning iaido dash!
    if (running && d > 2.3) return { id: pick(['run_attack_1', 'run_attack_2', 'dash_atk', 'speed_kat1', 'speed_kat2']), group: 0 };
    if (t && t.blocking && Math.random() < 0.65) return { id: pick(['power_end', 'power_v1', 'ff_guard_punch', 'slam_1', 'slam_3']), group: 0 };
    const katTrees: [number, string][] = [
      [1, 'atk1_1'], [2, 'atk2_1'], [3, 'atk3_1'], [4, 'atk4_1'],
      [5, 'wave_1'], [6, 'air_1'], [7, 'airw_1'],
      [21, 'kv2a_1'], [22, 'kv2b_1'], [23, 'kv2c_1'], [24, 'kv2d_1'],
    ];
    const cands: { id: string; group: number; score: number }[] = [];
    for (const [g, id] of katTrees) {
      if (!this.hasClip(id)) continue;
      const c = this.info(id);
      const need = Math.max(0, d - 1.0);
      let score = -Math.abs((c.rmDist ?? 0) - need) * 0.72 + rnd(0, 1.65);
      if (g === this.combo.lastGroup) score -= 2.5;
      if (this.recentClips.includes(id)) score -= 1.3;
      cands.push({ id, group: g, score });
    }
    cands.sort((a, b) => b.score - a.score);
    return cands[0];
  }

  startAttack(
    id: string, group = 0, step = 1,
    opts: { dmgMul?: number; counter?: boolean; fade?: number; speed?: number; heavyTag?: boolean; martial?: boolean } = {}
  ) {
    const info = this.info(id);
    const swings = info.swings ?? [];
    const maxp = Math.max(0, ...swings.map((s) => s.peakSpeed));
    // Keep EVERY genuine blade pass in multi-hit combos (lowered filter 0.45 -> 0.22 so NO slash is ever dropped!)
    const wins = swings.filter((s) => s.peakSpeed >= maxp * 0.22);
    const finalWins = wins.length ? wins : [{
      windup: info.dur * 0.15, start: info.dur * 0.25, impact: info.dur * 0.45,
      end: info.dur * 0.65, recovery: info.dur * 0.80, peakSpeed: 9, dir: [1, 0, 0], tipAtImpact: [0, 1.2, 1],
    }];
    this.atk = {
      id, info, wins: finalWins, hit: finalWins.map(() => new Set<number>()),
      dmgMul: opts.dmgMul ?? 1, counter: !!opts.counter, heavyTag: !!opts.heavyTag,
      martial: !!opts.martial, swungSound: finalWins.map(() => false),
    };
    this.combo.group = group;
    this.combo.step = step;
    if (step === 1) this.combo.lastGroup = group;
    this.combo.buffer = 0;
    this.hasPrev = false;
    this.note(id);
    this.lastSelect = id;
    this.setState('attack');
    this.playOnce(id, opts.fade ?? 0.09, (opts.speed ?? 1.06) * (this.isPlayer ? 1.05 : 0.92));
  }

  private startFree() {
    this.setState('free');
    this.atk = null;
    this.once = null;
    this.invuln = false;
  }

  step(dt: number, lookYaw?: number, lookPitch?: number) {
    // Capture position BEFORE locomotion/attacks so walking & running ALSO carve deep 3D mud tracks!
    const oldX = this.pos.x, oldZ = this.pos.z;
    this.st += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.combo.buffer = Math.max(0, this.combo.buffer - dt);
    this.counterWindow = Math.max(0, this.counterWindow - dt);
    this.parryArmT = Math.max(0, this.parryArmT - dt);
    if (this.state === 'free' || this.state === 'block') this.posture = Math.max(0, this.posture - 9 * dt);
    if (this.cmd.attack) this.combo.buffer = 0.52;
    if (this.cmd.blockEdge) { this.blockT = 0; this.parryArmT = 0.38; }
    if (this.cmd.block) { if (!this.blockHeld) { this.blockT = 0; this.parryArmT = Math.max(this.parryArmT, 0.36); } this.blockHeld = true; }
    else this.blockHeld = false;
    this.blockT += dt;

    // Active Arterial Hemorrhage (pulsatile arterial jets + ongoing HP drain!)
    if (this.bleeding > 0) {
      this.bleeding = Math.max(0, this.bleeding - dt);
      this.bleedTick += dt;
      const ph = (this.world.time * 1.6) % 1;
      const pulse = Math.exp(-Math.pow((ph - 0.14) * 12, 2));
      if (this.bleedTick > (pulse > 0.35 ? 0.065 : 0.18)) {
        this.bleedTick = 0;
        const b = this.boneMap.get(this.bleedBone) ?? this.bones[1];
        const bp = new THREE.Vector3(); b.getWorldPosition(bp);
        const dir = new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.9, (Math.random() - 0.5) * 0.7);
        this.world.gore.spawnArterialJet(bp, dir, pulse);
      }
      if (this.alive) {
        const drain = (this.isPlayer ? 3.2 : 6.5) * dt;
        this.hp = Math.max(this.isPlayer ? 1 : 0, this.hp - drain);
        if (this.hp <= 0) {
          this.setState('dead');
          this.playOnce('death_large', 0.06);
          this.world.log(`${this.name} morreu por hemorragia!`);
        }
      }
    }

    let rmScale = 1;
    switch (this.state) {
      case 'free': this.stepFree(dt); break;
      case 'draw': if (this.onceDone) { this.armed = true; this.startFree(); } break;
      case 'sheathe': if (this.onceDone) { this.armed = false; this.startFree(); } break;
      case 'attack': rmScale = this.stepAttack(dt); break;
      case 'block': this.stepBlock(dt); break;
      case 'jump': this.stepJump(dt); break;
      case 'dodge': {
        const dur = this.info(this.dodgeId).dur;
        this.invuln = this.st < dur * 0.65 && this.st > 0.03;
        // Spawn ghostly afterimages distorting the air during cinematic dash!
        this.ghostAccum += dt;
        if (this.ghostAccum >= 0.055 && this.st < dur * 0.58) {
          this.ghostAccum = 0;
          this.world.spawnAfterimage(this.mesh, this.isPlayer ? 0x7bd4ff : 0xff4433);
        }
        if (this.onceDone) {
          if (this.airY > 0.08) {
            this.setState('jump');
            this.jumpPhase = 1;
            this.setLoco({ [this.weaponType === 'spear' ? 'sp_jump_loop' : 'jump_loop']: 1 }, 0.12);
          } else {
            this.startFree();
          }
        } else if (this.st > dur * 0.58 && (this.cmd.attack || this.cmd.block || this.cmd.heavy || this.cmd.jump)) {
          if (this.airY > 0.08) {
            if (this.cmd.heavy) this.startAirAttack('plunge');
            else if (this.cmd.attack) this.startAirAttack('light');
            else if (this.cmd.jump && this.airJumps < 2) this.startJump();
          } else {
            this.startFree(); this.stepFree(dt);
          }
        }
        break;
      }
      case 'hit':
        if (this.isPlayer && this.armed && this.cmd.blockEdge && this.st > 0.05) {
          this.enterGuard();
        } else if (this.onceDone || (this.st > 0.45 * this.info(this.once || 'hit_F').dur && this.cmd.dodge)) {
          this.startFree();
        }
        break;
      case 'parry': {
        // Brief parry i-frames during clash flash, then instant cancel into Brutal Parry Counter-Execution, attack, dodge, or move!
        this.invuln = this.st < 0.26;
        const wantsMove = Math.hypot(this.cmd.mx, this.cmd.mz) > 0.18;
        if (this.st > 0.07 && (this.cmd.attack || this.cmd.exec) && this.counterWindow > 0) {
          const pt = this.parryTarget && this.parryTarget.alive && this.parryTarget.state === 'staggered' && this.dist(this.parryTarget) < 4.2
            ? this.parryTarget : null;
          if (pt && this.isPlayer) {
            this.startExecution(pt, undefined, true);
          } else {
            const cid = this.weaponType === 'spear'
              ? (this.lastParryLeft ? 'sp_counter_l' : 'sp_counter_r')
              : (this.lastParryLeft ? 'counter_l' : 'counter_r');
            this.startAttack(cid, 0, 1, { dmgMul: 2.45, counter: true, heavyTag: true, fade: 0.05 });
            this.world.log('Contra-ataque letal!');
          }
        } else if (this.st > 0.12 && (this.cmd.dodge || this.cmd.heavy || this.cmd.up || this.cmd.martial || wantsMove)) {
          this.startFree();
          this.stepFree(dt);
        } else if (this.onceDone) {
          this.startFree();
        }
        break;
      }
      case 'staggered':
        this.staggerTimer = Math.max(0, this.staggerTimer - dt);
        // Player NEVER stands frozen when parried — quick recoil cancelable via dodge, block or movement!
        if (this.isPlayer && this.st > 0.14 && (this.cmd.dodge || this.cmd.block || Math.hypot(this.cmd.mx, this.cmd.mz) > 0.25)) {
          this.posture = Math.min(this.posture, 65);
          this.startFree();
          this.stepFree(dt);
          break;
        }
        if (this.staggerTimer <= 0 && (this.isPlayer || this.onceDone)) { this.posture = 35; this.startFree(); }
        break;
      case 'down': this.stepDown(); break;
      case 'exec': {
        // LOCK victim alignment frame-by-frame so executions NEVER drift far away or bug out!
        if (this.execPartner) {
          const f = this.forward();
          const wantPos = this.pos.clone().addScaledVector(f, this.execDist);
          this.execPartner.pos.lerp(wantPos, Math.min(1, dt * 18));
          this.execPartner.yaw = this.yaw + Math.PI;
        }
        // EVERY SINGLE SLASH in multi-hit execution cutscenes counts (intermediate cuts + guaranteed final lethal blow)!
        if (this.execPartner) {
          const victim = this.execPartner;
          for (const sw of this.execSwings) {
            if (sw.done) continue;
            if (this.st >= sw.t || (sw.final && this.onceDone)) {
              sw.done = true;
              const cutDir = new THREE.Vector3(sw.dir[0], sw.dir[1], sw.dir[2]).applyAxisAngle(Y, this.yaw);
              if (cutDir.lengthSq() < 0.01) cutDir.copy(this.forward().cross(Y)).add(new THREE.Vector3(0, 0.3, 0));
              cutDir.normalize();
              const p = victim.pos.clone(); p.y += 1.28;

              if (!sw.final) {
                // Intermediate execution slash: real damage + blood burst + sparks + bleed!
                const midDmg = this.execParryMode ? victim.maxHp * 0.22 : victim.maxHp * 0.28;
                victim.hp = Math.max(1, victim.hp - midDmg);
                victim.bloodCoat = Math.min(1, victim.bloodCoat + 0.3);
                victim.bleeding = Math.max(victim.bleeding, 5.0);
                this.world.onHitLanded({
                  attacker: this, victim, point: p, sweepDir: cutDir, limb: 'torso_upper', zone: 'torso',
                  dmg: midDmg, heavy: true, critical: false, dismembered: false, hemorrhage: true, killed: false,
                });
              } else if (!this.execDone) {
                // GUARANTEED FINAL EXECUTION BLOW: lethal brutal execution on Parry Counter or Finishers + FULL-BODY/head dismemberment + 3D X-Ray!
                this.execDone = true;
                const dmg = this.execParryMode ? victim.maxHp * 1.15 : 999;
                victim.hp = Math.max(0, victim.hp - dmg);
                const killed = victim.hp <= 0;
                const lockedLimb = this.targetLimb && !victim.severedLimbs.has(this.targetLimb) ? this.targetLimb : null;
                const doFullBody = !lockedLimb && killed && !victim.isPlayer && Math.random() < (this.execParryMode ? 0.58 : 0.48);
                let limb: LimbId = lockedLimb ?? pick(['head', 'head', 'torso_upper', 'arm_r', 'leg_r']);
                // Snap cutscene focus point directly onto the targeted vital bone!
                const vitalBoneMap: Record<LimbId, string> = {
                  head: 'neck_01', torso_upper: 'spine_02', torso_lower: 'pelvis',
                  arm_l: 'lowerarm_l', arm_r: 'lowerarm_r', leg_l: 'calf_l', leg_r: 'calf_r', foot_l: 'foot_l', foot_r: 'foot_r',
                };
                const vb = victim.boneMap.get(vitalBoneMap[limb]);
                if (vb) vb.getWorldPosition(p);
                let piece: SeveredPiece | null = null;
                let fullBodyDismembered = false;
                if (doFullBody) {
                  const res = victim.severFullBody(cutDir);
                  piece = res.headPiece;
                  fullBodyDismembered = res.count >= 3;
                  limb = 'head';
                } else if (killed && limb !== 'torso_lower') {
                  piece = victim.severLimb(limb, cutDir);
                }
                const dismembered = !!piece || fullBodyDismembered;
                if (killed) victim.anatomy.setExposed(true);
                victim.bleeding = Math.max(victim.bleeding, 8.5);
                victim.bleedBone = LIMB_STUMP_BONE[limb].bone;
                victim.triggerXray3D(fullBodyDismembered ? 2.4 : 1.85);
                const xZone: XrayZone = limb === 'head' ? pick(['head', 'skull'])
                  : (limb === 'torso_lower' ? 'groin' : (limb === 'torso_upper' ? 'torso' : LIMB_TO_ZONE[limb]));
                this.world.onHitLanded({
                  attacker: this, victim, point: p, sweepDir: cutDir, limb, zone: xZone,
                  dmg, heavy: true, critical: true, dismembered, hemorrhage: true, killed,
                  headPiece: limb === 'head' ? piece : null,
                  fullBodyDismembered,
                });
                this.world.log(fullBodyDismembered
                  ? `CORTE TOTAL — ${victim.name} DESMEMBRADO POR COMPLETO!`
                  : (this.execParryMode ? `FINALIZAÇÃO DE PARRY em ${victim.name}!` : `EXECUÇÃO BRUTAL em ${victim.name}!`));
              }
            }
          }
        }
        if (this.onceDone) this.startFree();
        break;
      }
      case 'execTarget':
        if (this.execPartner && this.execPartner.state !== 'exec') {
          if (this.hp <= 0) { this.setState('dead'); this.playOnce('death_large', 0.05); }
          else { this.setState('down'); this.downPhase = 0; this.playOnce('kd_start', 0.06); this.posture = 50; }
        }
        break;
      case 'dead': break;
    }

    // Vertical Jump & Realistic Aerial Gravity Integration (NO infinite flying during aerial combos!)
    if (this.airY > 0 || this.airVy > 0) {
      const grav = this.isPlunging
        ? 34.0
        : (this.state === 'attack' ? (this.st < 0.24 ? 10.5 : 17.5) : (this.state === 'dodge' ? 12.0 : 19.6));
      this.airVy -= grav * dt;
      this.airY += this.airVy * dt;
      if (this.airY <= 0) {
        this.airY = 0;
        const impactVy = Math.abs(this.airVy);
        this.airVy = 0;
        this.airJumps = 0;
        this.airAtkCount = 0;
        if (this.isPlunging) {
          // DEVASTATING PLUNGE SLAM IMPACT: massive mud crater + shockwave cleave on nearby opponents!
          this.isPlunging = false;
          this.isAirAtk = false;
          this.world.mudStep(this.pos.x, this.pos.z, 0.55, 1.0, 18, undefined, this.yaw, false);
          this.world.shake(0.82);
          for (const d of this.world.fighters) {
            if (d === this || !d.alive || d.state === 'exec' || d.state === 'execTarget') continue;
            if (this.dist(d) < 2.25) {
              const hitP = d.pos.clone(); hitP.y += 1.15;
              const dir = d.pos.clone().sub(this.pos).setY(-0.55).normalize();
              d.receiveHit(this, {
                dmg: 62 * this.dmgMul, heavy: true, step: 4, id: this.atk?.id ?? 'slam_1',
                point: hitP, sweepDir: dir, breaks: true, limb: this.detectHitLimb(d, hitP), martial: false,
              });
            }
          }
        } else if (this.state === 'jump') {
          this.world.mudStep(this.pos.x, this.pos.z, 0.20, Math.min(1, 0.5 + impactVy * 0.08), 8, undefined, this.yaw, false);
          this.jumpPhase = 2;
          const landClip = this.weaponType === 'spear' ? 'sp_jump_end' : 'jump_end';
          if (this.hasClip(landClip)) this.playOnce(landClip, 0.06, 1.35);
          else this.startFree();
        } else {
          this.isAirAtk = false;
          this.world.mudStep(this.pos.x, this.pos.z, 0.22, 0.75, 8, undefined, this.yaw, false);
        }
      }
    }

    const noLook = this.state === 'down' || this.state === 'staggered' || this.state === 'dead' || this.state === 'exec' || this.state === 'execTarget' || this.state === 'parry';
    const lockYaw = this.state === 'dead' || this.state === 'down';
    const allowLeftHold = this.state === 'free' && this.armed;
    this.stepAnim(dt, rmScale, this.world.time, this.world.wind, noLook ? undefined : lookYaw, noLook ? undefined : lookPitch, this.armed, lockYaw, allowLeftHold);

    // Physical 3D mud sinking on ground vs smooth airborne height when jumping!
    const sink = this.state === 'dead' || this.state === 'down'
      ? -0.068
      : (-0.036 - Math.min(0.018, this.curSpeed * 0.004));
    this.group.position.y = this.airY > 0.005 ? this.airY : sink;
    this.contactShadow.position.y = -this.group.position.y + 0.025;
    const shadowScale = Math.max(0.40, 1.0 - this.airY * 0.22);
    this.contactShadow.scale.setScalar(shadowScale);
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.80 * shadowScale;

    // REAL-TIME PER-FOOT FLUID MUD TRACKING (paused while airborne so jumping never draws streaks in mid-air!)
    this.group.updateMatrixWorld(true);
    const invDt = 1 / Math.max(0.004, dt);
    this.footVel.set((this.pos.x - oldX) * invDt, 0, (this.pos.z - oldZ) * invDt);
    const fast = this.curSpeed > 2.8 || this.state === 'dodge';
    const draggingState = this.state === 'dodge' || this.state === 'attack';

    for (const f of this.feetState) {
      f.splashCd = Math.max(0, f.splashCd - dt);
      if (this.airY > 0.06) { f.planted = false; f.init = false; continue; }
      const bAnkle = this.boneMap.get(f.ankle);
      if (!bAnkle) continue;
      bAnkle.getWorldPosition(this.footTmpA);
      const bBall = this.boneMap.get(f.ball);
      if (bBall) {
        bBall.getWorldPosition(this.footTmpB);
      } else {
        this.footTmpB.copy(this.footTmpA).addScaledVector(this.forward(), 0.14);
      }

      // Exact sole center & real sandal/boot heading in world space
      const cx = this.footTmpA.x * 0.42 + this.footTmpB.x * 0.58;
      const cz = this.footTmpA.z * 0.42 + this.footTmpB.z * 0.58;
      const dxF = this.footTmpB.x - this.footTmpA.x;
      const dzF = this.footTmpB.z - this.footTmpA.z;
      const footYaw = (dxF * dxF + dzF * dzF) > 0.0004 ? Math.atan2(dxF, dzF) : this.yaw;

      // Ground contact pressure from true foot sole height (ball.y or heel ankle.y - 0.09)
      const soleY = Math.min(this.footTmpB.y, this.footTmpA.y - 0.09);
      const liftCutoff = draggingState ? 0.145 : 0.105;
      const contact = Math.max(0, Math.min(1, (liftCutoff - soleY) / 0.075));

      if (!f.init) {
        f.prevX = cx; f.prevZ = cz; f.init = true; f.planted = false;
        continue;
      }

      const moveD = Math.hypot(cx - f.prevX, cz - f.prevZ);
      if (moveD > 1.2) {
        // Respawn / teleport guard: reset without drawing a streak across the arena
        f.prevX = cx; f.prevZ = cz; f.planted = contact > 0.35;
        continue;
      }

      if (contact > 0.10) {
        const touchdown = !f.planted && contact > 0.32;
        const depth = Math.min(1.0, (0.58 + 0.42 * contact) * (fast ? 1.05 : 0.90));
        if (touchdown) {
          const sp = f.splashCd <= 0 ? (fast ? 5 : 2) : 0;
          if (sp > 0) f.splashCd = fast ? 0.11 : 0.18;
          // Stamp crisp individual anatomical foot sole right where the foot lands!
          this.world.mudStep(cx, cz, 0.07, depth, sp, this.footVel, footYaw, true);
          f.planted = true;
          f.prevX = cx; f.prevZ = cz;
        } else if (f.planted && moveD > 0.016) {
          // Foot is sliding/pushing through mud (walk push-off, dodge skid, lunge): fluid continuous segment!
          const sp = f.splashCd <= 0 && moveD > 0.04 ? (fast ? 4 : 1) : 0;
          if (sp > 0) f.splashCd = 0.10;
          this.world.mudStep(cx, cz, 0.07, depth * 0.92, sp, this.footVel, footYaw, true, f.prevX, f.prevZ);
          f.prevX = cx; f.prevZ = cz;
        }
      } else {
        // Foot lifted in mid-air: keep tracking silently so next touchdown doesn't drag a trench through the air!
        f.planted = false;
        f.prevX = cx; f.prevZ = cz;
      }
    }

    const R = this.state === 'exec' || this.state === 'execTarget' ? 16.5 : 15.8;
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > R) { this.pos.x *= R / r; this.pos.z *= R / r; }
  }

  private stepFree(dt: number) {
    const c = this.cmd;
    if (c.draw) {
      this.world.onDraw(this);
      if (!this.armed) { this.setState('draw'); this.playOnce(this.weaponType === 'spear' ? 'sp_draw' : 'draw', 0.14); }
      else { this.setState('sheathe'); this.playOnce(this.weaponType === 'spear' ? 'sp_sheathe' : 'sheathe', 0.14); }
      return;
    }
    if (c.jump) { this.startJump(); return; }
    if (c.dodge && this.armed) { this.startDodge(); return; }
    if (c.attack || c.heavy || c.up || c.martial || (this.combo.buffer > 0.3 && this.armed)) {
      if (!this.armed) {
        this.setState('draw');
        this.world.onDraw(this);
        this.playOnce(this.weaponType === 'spear' ? 'sp_draw' : 'draw', 0.12, 1.35);
        this.combo.buffer = 0.9;
        return;
      }
      this.combo.buffer = 0;
      if (this.counterWindow > 0 && c.attack) {
        const cid = this.weaponType === 'spear'
          ? (this.lastParryLeft ? 'sp_counter_l' : 'sp_counter_r')
          : (this.lastParryLeft ? 'counter_l' : 'counter_r');
        this.startAttack(cid, 0, 1, { dmgMul: 2.35, counter: true, heavyTag: true });
        return;
      }
      if (c.martial) {
        // Freeflow martial strike / guard-breaking punch / wall-smash / brutal lunge!
        const pool = ['ff_strike_f1', 'ff_strike_f2', 'ff_strike_l1', 'ff_strike_r1', 'ff_strike_l2', 'ff_strike_r2', 'ff_strike_b1', 'ff_wall_l', 'ff_wall_r']
          .filter((x) => this.hasClip(x));
        const id = this.target && this.target.blocking ? 'ff_guard_punch'
          : (this.target && this.dist(this.target) > 2.6 ? 'ff_lunge' : pick(pool));
        this.startAttack(id, 8, 1, { dmgMul: 1.55, heavyTag: id === 'ff_guard_punch' || id === 'ff_lunge' || id.startsWith('ff_wall'), martial: true });
        return;
      }
      if (c.heavy) {
        const heavyPool = (this.weaponType === 'spear'
          ? ['sp_ult_end', 'sp_ult_all', 'sp_skill_2', 'sp_skill_3', 'sp_skill_3v2', 'sp_slam_1', 'sp_slam_2']
          : ['power_end', 'power_v1', 'slam_1', 'slam_2', 'slam_3', 'speed_kat1', 'speed_kat2']
        ).filter((x) => this.hasClip(x));
        this.startAttack(pick(heavyPool), 0, 1, { dmgMul: 2.35, heavyTag: true });
        return;
      }
      if (c.up) {
        const upPool = (this.weaponType === 'spear'
          ? ['sp_atk_up', 'sp_air_1']
          : ['attack_up', 'launch_up', 'air_up']
        ).filter((x) => this.hasClip(x));
        this.startAttack(pick(upPool), 0, 1, { dmgMul: 1.65, heavyTag: true });
        return;
      }
      const s = this.selectLight();
      this.startAttack(s.id, s.group, 1);
      return;
    }
    if (c.block && this.armed) {
      this.enterGuard();
      return;
    }
    this.locomote(dt);
  }

  /** Ultra-fast snappy guard/parry entry (0.04s blend @ 1.48x speed, zero 3D arm twist!) */
  private enterGuard() {
    this.atk = null;
    this.invuln = false;
    this.setState('block');
    this.blockT = 0;
    this.parryArmT = 0.38;
    const bStart = this.weaponType === 'spear' ? 'sp_block_start' : 'block_start';
    this.playOnce(bStart, 0.04, 1.48);
  }

  private startJump() {
    const c = this.cmd;
    const isDouble = this.airY > 0.08 && this.airJumps === 1;
    if (this.airY > 0.08 && this.airJumps >= 2) return;
    const mv = new THREE.Vector3(c.mx, 0, c.mz);
    const mag = mv.length();
    if (mag > 0.1) {
      mv.divideScalar(mag);
      const spd = Math.max(3.8, this.curSpeed);
      this.airVelX = mv.x * spd;
      this.airVelZ = mv.z * spd;
      this.yaw = Math.atan2(mv.x, mv.z);
    } else if (!isDouble) {
      const f = this.forward();
      this.airVelX = f.x * this.curSpeed * 0.85;
      this.airVelZ = f.z * this.curSpeed * 0.85;
    }

    this.atk = null;
    this.isAirAtk = false;
    this.isPlunging = false;
    this.setState('jump');
    this.jumpPhase = 0;

    if (isDouble) {
      this.airVy = 6.75;
      this.airJumps = 2;
      const dj = this.weaponType === 'spear' ? 'sp_double_jump' : 'double_jump';
      this.playOnce(this.hasClip(dj) ? dj : (this.weaponType === 'spear' ? 'sp_jump_start' : 'jump_start'), 0.06, 1.25);
      this.world.onDash(this);
      this.world.spawnAfterimage(this.mesh, this.isPlayer ? 0x7bd4ff : 0xff4433);
    } else {
      this.airVy = 7.45;
      this.airY = Math.max(this.airY, 0.04);
      this.airJumps = 1;
      const js = this.weaponType === 'spear'
        ? 'sp_jump_start'
        : (mag > 0.25 && this.hasClip('jump_start_f') ? 'jump_start_f' : 'jump_start');
      this.playOnce(this.hasClip(js) ? js : 'idle_combat', 0.06, 1.25);
      this.world.mudStep(this.pos.x, this.pos.z, 0.22, 0.92, 9, undefined, this.yaw, false);
    }
  }

  private startAirAttack(kind: 'light' | 'up' | 'plunge') {
    if (!this.armed) this.armed = true;
    // Soft homing toward closest enemy within 5.5m so aerial slashes & plunges feel effortless!
    if (!this.target || !this.target.alive) {
      let best: Fighter | null = null, bestD = 5.8;
      for (const f of this.world.fighters) {
        if (f === this || !f.alive) continue;
        const d = this.dist(f);
        if (d < bestD) { bestD = d; best = f; }
      }
      if (best) this.target = best;
    }
    if (this.target && this.dist(this.target) < 6.0) {
      this.yaw = Math.atan2(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z);
      const toT = this.target.pos.clone().sub(this.pos).setY(0);
      const dist = toT.length();
      if (dist > 1.0) {
        toT.divideScalar(dist);
        const pull = Math.min(dist - 0.85, kind === 'plunge' ? 2.4 : 1.4);
        this.airVelX = toT.x * (pull * 2.6);
        this.airVelZ = toT.z * (pull * 2.6);
      }
    }

    this.isAirAtk = true;
    if (kind === 'plunge') {
      this.isPlunging = true;
      this.airVy = -11.8;
      const pool = (this.weaponType === 'spear' ? ['sp_slam_1', 'sp_slam_2'] : ['slam_1', 'slam_2', 'slam_3']).filter((x) => this.hasClip(x));
      this.startAttack(pick(pool), 0, 4, { dmgMul: 2.75, heavyTag: true, fade: 0.07, speed: 1.15 });
      this.world.log('QUEDA CORTANTE AÉREA!');
      return;
    }
    // Cap to 1 aerial combo starter per jump so player falls cleanly back to the mud (zero infinite flying!)
    if (this.airAtkCount >= 1) return;
    this.airAtkCount++;
    this.isPlunging = false;
    if (kind === 'up') {
      this.airVy = Math.min(1.4, Math.max(this.airVy, 0.75));
      const id = this.weaponType === 'spear'
        ? (this.hasClip('sp_air_ult') ? 'sp_air_ult' : 'sp_air_1')
        : (this.hasClip('air_up') ? 'air_up' : 'air_1');
      this.startAttack(id, this.weaponType === 'spear' ? 16 : 6, 1, { dmgMul: 1.85, heavyTag: true, fade: 0.07, speed: 1.15 });
      return;
    }
    // Crisp aerial slash chain (brief fall arrest on first swing ONLY -> realistic gravity brings Ronin back down!)
    this.airVy = Math.min(1.0, Math.max(this.airVy, 0.35));
    if (this.weaponType === 'spear') {
      this.startAttack('sp_air_1', 16, 1, { dmgMul: 1.35, fade: 0.06, speed: 1.22 });
    } else {
      const g = Math.random() < 0.55 ? 6 : 7;
      const id = g === 6 ? 'air_1' : 'airw_1';
      this.startAttack(id, g, 1, { dmgMul: 1.35, fade: 0.06, speed: 1.22 });
    }
  }

  private stepJump(dt: number) {
    const c = this.cmd;
    // Landing phase (jumpPhase === 2): instant cancel into any action or smooth recovery!
    if (this.jumpPhase === 2) {
      if (c.jump) { this.startJump(); return; }
      if (c.dodge) { this.startDodge(); return; }
      if (c.attack || c.heavy || c.up || c.martial || c.block || Math.hypot(c.mx, c.mz) > 0.22) {
        this.startFree();
        this.stepFree(dt);
        return;
      }
      if (this.onceDone || this.st > 0.22) this.startFree();
      return;
    }

    // Mid-air actions: Double Jump, Air Dash, Aerial Light Combo, Aerial Up Slash, Aerial Heavy Plunge Slam!
    if (c.jump && this.airJumps < 2 && this.st > 0.11) { this.startJump(); return; }
    if (c.dodge && this.armed) { this.startDodge(); return; }
    if (c.heavy) { this.startAirAttack('plunge'); return; }
    if (c.up) { this.startAirAttack('up'); return; }
    if (c.attack || c.martial) { this.startAirAttack('light'); return; }

    // Responsive 360° air steering
    const mv = new THREE.Vector3(c.mx, 0, c.mz);
    const mag = Math.min(1, mv.length());
    if (mag > 0.08) {
      const dir = mv.divideScalar(mag);
      const wantSpd = c.run ? 5.6 : 4.2;
      this.airVelX = THREE.MathUtils.lerp(this.airVelX, dir.x * wantSpd, Math.min(1, dt * 5.2));
      this.airVelZ = THREE.MathUtils.lerp(this.airVelZ, dir.z * wantSpd, Math.min(1, dt * 5.2));
      const wantYaw = Math.atan2(dir.x, dir.z);
      this.yaw += angDiff(this.yaw, wantYaw) * Math.min(1, dt * 9.0);
    } else {
      this.airVelX *= Math.max(0, 1 - dt * 1.6);
      this.airVelZ *= Math.max(0, 1 - dt * 1.6);
    }
    this.pos.x += this.airVelX * dt;
    this.pos.z += this.airVelZ * dt;

    // Transition jump takeoff -> mid-air hang loop smoothly
    if (this.jumpPhase === 0 && (this.onceDone || this.st > 0.26)) {
      this.jumpPhase = 1;
      const loopClip = this.weaponType === 'spear' ? 'sp_jump_loop' : 'jump_loop';
      if (this.hasClip(loopClip)) this.setLoco({ [loopClip]: 1 }, 0.14);
    }
  }

  private startDodge() {
    const c = this.cmd;
    const mv = new THREE.Vector3(c.mx, 0, c.mz);
    const l = mv.lengthSq() > 0.01 ? this.local(mv.normalize()) : new THREE.Vector3(0, 0, -1);
    const dir = Math.abs(l.z) > Math.abs(l.x) ? (l.z > 0 ? 'F' : 'B') : (l.x > 0 ? 'L' : 'R');
    const id = this.weaponType === 'spear' ? `sp_dodge_${dir}` : `dodge_${dir}`;
    this.dodgeId = this.hasClip(id) ? id : `dodge_${dir}`;
    this.note(this.dodgeId);
    this.ghostAccum = 0;
    this.setState('dodge');
    this.playOnce(this.dodgeId, 0.06, 1.18);
    this.world.onDash(this);
    this.world.spawnAfterimage(this.mesh, this.isPlayer ? 0x7bd4ff : 0xff4433);
  }

  private stepBlock(dt: number) {
    const bStart = this.weaponType === 'spear' ? 'sp_block_start' : 'block_start';
    const bLoop = this.weaponType === 'spear' ? 'sp_block_loop' : 'block_loop';
    const bEnd = this.weaponType === 'spear' ? 'sp_block_end' : 'block_end';
    const first = this.once === bStart;
    if (first && this.onceDone) {
      if (this.cmd.block) this.setLoco({ [bLoop]: 1 }, 0.1);
      else this.playOnce(bEnd, 0.1);
    } else if (!first && this.once !== bEnd) {
      if (!this.cmd.block) this.playOnce(bEnd, 0.12);
    } else if (this.once === bEnd && this.onceDone) this.startFree();
    if (this.once === null && !this.cmd.block) this.playOnce(bEnd, 0.12);
    if (this.cmd.jump) { this.startJump(); return; }
    if (this.cmd.dodge) { this.startDodge(); return; }
    if (this.target) this.faceTo(this.target.pos, 7, dt);
    this.curSpeed = 0;
  }

  private stepDown() {
    const o = this.once;
    // Player on knees can instantly arm Kneeling Parry (L / Right Click) to deflect incoming strikes right from the ground!
    if (this.isPlayer && this.armed && this.cmd.blockEdge) {
      this.parryArmT = 0.46;
      this.blockT = 0;
      if (this.downPhase >= 1) {
        this.posture = Math.min(this.posture, 45);
        this.enterGuard();
        return;
      }
    }
    if (o === 'kd_start' && this.onceDone) {
      this.setLoco({ kd_loop: 1 }, 0.12); this.downPhase = 1; this.st = 0;
      this.world.mudStep(this.pos.x, this.pos.z, 0.36, 0.88, 12, undefined, this.yaw, false);
    } else if (this.downPhase === 1 && this.st > (this.isPlayer ? 0.55 : 0.9) && this.hp > 0) {
      this.playOnce('kd_end', 0.1, this.isPlayer ? 1.25 : 1.0); this.downPhase = 2;
    } else if (this.downPhase === 2 && this.onceDone) {
      this.playOnce('getup', 0.1, this.isPlayer ? 1.25 : 1.0); this.downPhase = 3;
    } else if (this.downPhase === 3 && this.onceDone) {
      this.posture = 20; this.startFree();
    }
  }

  private stepAttack(dt: number): number {
    const a = this.atk!;
    const t = this.st;
    const w0 = a.wins[0];
    const last = a.wins[a.wins.length - 1];
    if (this.target && t < (w0 ? w0.start + 0.15 : 0.3)) this.faceTo(this.target.pos, this.isPlayer ? 10 : 6.5, dt);

    // Trigger blade whoosh sound cleanly (anti-spam 0.14s gate so multi-window clips never play extra phantom slashes!)
    a.wins.forEach((w, wi) => {
      if (!a.swungSound[wi] && t >= w.windup + 0.02) {
        a.swungSound[wi] = true;
        if (this.world.time - this.lastSwingSfxT > 0.14) {
          this.lastSwingSfxT = this.world.time;
          this.world.onSlashSwing(this, a.heavyTag || (a.info.step ?? 1) >= 4);
        }
      }
    });

    const dur = a.info.dur;
    const lastEnd = last ? last.end : dur * 0.5;
    const rec = last ? last.recovery : dur * 0.7;

    // Sekiro-fast instant Parry cancel out of attack windup/follow-through on L / Right Click!
    if (this.isPlayer && this.cmd.blockEdge && this.airY <= 0.05 && t > 0.05) {
      this.enterGuard();
      return 1;
    }

    // Mid-air drift & cancels during aerial attacks!
    if (this.airY > 0.05) {
      this.pos.x += this.airVelX * dt * (this.isPlunging ? 0.55 : 0.45);
      this.pos.z += this.airVelZ * dt * (this.isPlunging ? 0.55 : 0.45);
      this.airVelX *= Math.max(0, 1 - dt * 3.0);
      this.airVelZ *= Math.max(0, 1 - dt * 3.0);
      if (this.cmd.heavy && !this.isPlunging && t >= lastEnd * 0.55) {
        this.startAirAttack('plunge');
        return 1;
      }
      if (this.cmd.jump && this.airJumps < 2 && t >= lastEnd * 0.65) {
        this.startJump();
        return 1;
      }
    }

    // Allow branching into heavy finisher mid-combo (L -> L -> K)!
    if (this.cmd.heavy && t >= lastEnd * 0.85) {
      const finPool = (this.weaponType === 'spear'
        ? ['sp_ult_end', 'sp_ult_all', 'sp_skill_3', 'sp_skill_3v2', 'sp_slam_1', 'sp_slam_2']
        : ['slam_1', 'power_end', 'power_v1', 'slam_2', 'slam_3', 'speed_kat1', 'speed_kat2']
      ).filter((x) => this.hasClip(x));
      this.startAttack(pick(finPool), 0, 4, { dmgMul: 2.35, heavyTag: true, fade: 0.10 });
      return 1;
    }

    const isCombo = !!a.info.combo && (a.info.step ?? 0) < 4;
    if ((isCombo && t >= lastEnd && this.combo.buffer > 0 && this.cmd.attack) || (isCombo && t >= rec && this.combo.buffer > 0.08)) {
      const g = this.combo.group;
      const step = (a.info.step ?? 1) + 1;
      let id = '';
      if (g === 16) id = `sp_air_${step}`;
      else if (g >= 11 && g <= 15) id = `sp_atk${g - 10}_${step}`;
      else if (g === 21) id = `kv2a_${step}`;
      else if (g === 22) id = `kv2b_${step}`;
      else if (g === 23) id = `kv2c_${step}`;
      else if (g === 24) id = `kv2d_${step}`;
      else if (g === 8) id = ['', 'ff_strike_f1', 'ff_strike_l2', 'ff_strike_r2', 'ff_wall_r'][step] || 'ff_guard_punch';
      else if (g === 5) id = `wave_${step}`;
      else if (g === 6) id = `air_${step}`;
      else if (g === 7) id = `airw_${step}`;
      else id = `atk${g}_${step}`;
      if (this.hasClip(id)) {
        // Never lift player upward on chained air attacks (max 3 slashes before landing smoothly!)
        if (this.airY > 0.08 && step > 3) return 1;
        if (this.airY > 0.08) this.airVy = Math.min(this.airVy, 0.15);
        this.startAttack(id, g, step, { fade: 0.10, heavyTag: step === 4, martial: g === 8, speed: this.airY > 0.08 ? 1.22 : 1.06 });
        return 1;
      }
    }
    if (this.cmd.dodge && t > lastEnd * 0.85) { this.startDodge(); return 1; }
    if (this.cmd.jump && this.airY <= 0.05 && t > lastEnd * 0.90) { this.startJump(); return 1; }
    if (this.onceDone || (t >= rec + 0.16 && (Math.hypot(this.cmd.mx, this.cmd.mz) > 0.3 || this.cmd.block))) {
      if (this.airY > 0.08) {
        this.setState('jump');
        this.atk = null;
        this.jumpPhase = 1;
        this.setLoco({ [this.weaponType === 'spear' ? 'sp_jump_loop' : 'jump_loop']: 1 }, 0.12);
      } else {
        this.startFree(); this.combo.step = 0;
      }
      return 1;
    }

    let scale = 1;
    if (this.target && a.info.rmDist) {
      const d = this.dist(this.target);
      const rel = this.local(this.target.pos.clone().sub(this.pos));
      const total = Math.max(0.01, Math.abs(a.info.rmEnd?.[2] ?? a.info.rmDist));
      const stopD = this.weaponType === 'spear' ? 1.35 : 0.98;
      if (rel.z > 0 && Math.abs(rel.x) < 1.5) scale = Math.max(0, Math.min(1.15, (d - stopD) / total));
    }
    return scale;
  }

  private locomote(dt: number) {
    const c = this.cmd;
    const mv = new THREE.Vector3(c.mx, 0, c.mz);
    const mag = Math.min(1, mv.length());
    const armed = this.armed;
    const t = this.target && this.target.alive ? this.target : null;
    const dirW = mag > 1e-4 ? mv.clone().divideScalar(mag) : this.forward();
    const lockOn = armed && !!t;
    let turnGap = 0;
    if (lockOn) {
      this.faceTo(t!.pos, 10.5, dt);
    } else if (mag > 0.08) {
      const want = Math.atan2(dirW.x, dirW.z);
      const d = angDiff(this.yaw, want);
      turnGap = Math.abs(d);
      // Smooth athletic exponential yaw turning (faster when nimble walking, weighty sweeping arcs when sprinting!)
      const turnRate = (c.run && this.curSpeed > 3.2) ? 7.8 : 10.2;
      this.yaw += d * (1 - Math.exp(-turnRate * dt));
    }
    const l = this.local(dirW);
    const fwd = lockOn ? l.z : Math.max(-1, Math.min(1, l.z));
    let target = 0;
    const running = c.run && mag > 0.1;
    if (mag > 0.1) {
      // Natural weight transfer: slight speed dip during sharp >90° pivot turns instead of robotic sliding!
      const pivotSlow = !lockOn ? (1 - Math.min(0.42, Math.max(0, turnGap - 0.85) * 0.22)) : 1;
      target = (running ? (lockOn && fwd < 0.35 ? 3.8 : 5.4) : (armed ? 1.88 : 1.58)) * pivotSlow;
    }
    const acc = target > this.curSpeed ? 12.5 : 16.5;
    this.curSpeed += Math.sign(target - this.curSpeed) * Math.min(Math.abs(target - this.curSpeed), acc * dt);
    const sp = this.curSpeed;
    if (sp > 0.01) {
      // Blend movement heading smoothly toward desired direction so 360° direction changes carve organic curves!
      const mdir = lockOn ? dirW : this.forward().lerp(dirW, 0.38).normalize();
      this.pos.addScaledVector(mdir, sp * dt);
    }

    const idleW = Math.max(0, 1 - sp / 0.45);
    const mw = 1 - idleW;
    const T: Record<string, number> = {};
    const ts: Record<string, number> = {};
    const spMode = this.weaponType === 'spear';
    // Use real 8-direction directional footwork blending BOTH on lock-on AND during sharp omnidirectional turns!
    const omniBlend = lockOn || (turnGap > 0.45 && sp < 3.6);

    if (!armed) {
      const idleId = spMode ? 'sp_idle' : 'idle';
      if (sp > 3.0) { T.run = mw; ts.run = sp / 4.5; }
      else { T.walk = mw; ts.walk = Math.max(0.4, sp / 1.45); }
      T[idleId] = idleW;
    } else if (spMode) {
      T.sp_idle_combat = idleW;
      if (omniBlend && !(running && fwd > 0.45)) {
        const wf = Math.max(0, l.z), wb = Math.max(0, -l.z), wl = Math.max(0, l.x), wr = Math.max(0, -l.x);
        const s = wf + wb + wl + wr || 1;
        T.sp_walk_f = mw * wf / s; T.sp_walk_b = mw * wb / s; T.sp_walk_l = mw * wl / s; T.sp_walk_r = mw * wr / s;
        const k = Math.max(0.48, sp / 1.7);
        for (const id of ['sp_walk_f', 'sp_walk_b', 'sp_walk_l', 'sp_walk_r']) ts[id] = k;
      } else if (running || sp > 3.2) {
        if (sp > 5.0) { T.sp_sprint = mw; ts.sp_sprint = sp / 7.2; }
        else { T.sp_run = mw; ts.sp_run = sp / 4.5; }
      } else { T.sp_walk_f = mw; ts.sp_walk_f = Math.max(0.45, sp / 1.7); }
    } else {
      T.idle_combat = idleW;
      if (omniBlend && !(running && fwd > 0.45)) {
        const wf = Math.max(0, l.z), wb = Math.max(0, -l.z), wl = Math.max(0, l.x), wr = Math.max(0, -l.x);
        const s = wf + wb + wl + wr || 1;
        T.walk_combat_f = mw * wf / s; T.walk_combat_b = mw * wb / s; T.walk_combat_l = mw * wl / s; T.walk_combat_r = mw * wr / s;
        const k = Math.max(0.48, sp / 1.7);
        for (const id of ['walk_combat_f', 'walk_combat_b', 'walk_combat_l', 'walk_combat_r']) ts[id] = k;
      } else if (running || sp > 3.2) {
        if (sp > 5.0) { T.sprint_combat = mw; ts.sprint_combat = sp / 7.5; }
        else { T.run_combat = mw; ts.run_combat = sp / 4.5; }
      } else { T.walk_combat_f = mw; ts.walk_combat_f = Math.max(0.45, sp / 1.7); }
    }
    this.setLoco(T, 0.18, ts);
  }

  /** Detect exact anatomical limb struck by comparing blade contact point to victim's real bone positions! */
  private detectHitLimb(victim: Fighter, hitP: THREE.Vector3): LimbId {
    const probes: [LimbId, string][] = [
      ['head', 'head'],
      ['torso_upper', 'spine_02'],
      ['torso_lower', 'pelvis'],
      ['arm_l', 'lowerarm_l'],
      ['arm_r', 'lowerarm_r'],
      ['leg_l', 'thigh_l'],
      ['leg_r', 'thigh_r'],
      ['foot_l', 'foot_l'],
      ['foot_r', 'foot_r'],
    ];
    let best: LimbId = 'torso_upper';
    let bestD = 99;
    const bp = new THREE.Vector3();
    for (const [limb, bname] of probes) {
      if (victim.severedLimbs.has(limb)) continue;
      const b = victim.boneMap.get(bname);
      if (!b) continue;
      b.getWorldPosition(bp);
      let d = hitP.distanceTo(bp);
      if (limb === 'head' && hitP.y > 1.44) d *= 0.58;
      if (limb === 'torso_lower' && hitP.y >= 0.72 && hitP.y <= 1.00) d *= 0.62;
      if ((limb === 'foot_l' || limb === 'foot_r') && hitP.y < 0.36) d *= 0.55;
      if ((limb === 'leg_l' || limb === 'leg_r') && hitP.y < 0.72 && hitP.y >= 0.35) d *= 0.70;
      if (d < bestD) { bestD = d; best = limb; }
    }
    return best;
  }

  // ---- Combat Hit Resolution ----
  hitScan() {
    if (this.state !== 'attack' || !this.atk) { this.hasPrev = false; return; }
    const a = this.atk;
    const h = new THREE.Vector3(), tp = new THREE.Vector3();
    if (a.martial) {
      // Martial Freeflow strikes use right hand/forearm + forward reach!
      const hr = this.boneMap.get('hand_r')!;
      hr.getWorldPosition(h);
      tp.copy(h).addScaledVector(this.forward(), 0.55);
    } else {
      this.bladeSeg(h, tp);
    }
    if (!this.hasPrev) { this.prevH.copy(h); this.prevT.copy(tp); this.hasPrev = true; }
    // Ultra-reliable swept hit-detection: 8 sub-steps + generous active windows so EVERY visible blade pass counts!
    a.wins.forEach((w, wi) => {
      if (this.st < Math.max(0, w.windup) || this.st > w.end + 0.14) return;
      for (const d of this.world.fighters) {
        if (d === this || !d.alive || a.hit[wi].has(d.id)) continue;
        if (d.state === 'exec' || d.state === 'execTarget') continue;
        const A0 = new THREE.Vector3(d.pos.x, 0.05, d.pos.z);
        const A1 = new THREE.Vector3(d.pos.x, d.state === 'down' ? 0.62 : (this.airY > 0.12 ? 2.25 : 1.85), d.pos.z);
        let best = 9;
        const hp = new THREE.Vector3();
        for (let k = 0; k <= 7; k++) {
          const f = k / 7;
          const sh = this.prevH.clone().lerp(h, f);
          const st = this.prevT.clone().lerp(tp, f);
          const dd = segSegDist(sh, st, A0, A1, hp);
          if (dd < best) best = dd;
        }
        const airBonus = this.airY > 0.12 ? 0.24 : 0;
        const rad = (d.state === 'down' ? 0.78 : (this.weaponType === 'spear' ? 0.78 : 0.72)) + airBonus;
        if (best < rad) { a.hit[wi].add(d.id); this.landHit(d, a, w, hp); }
      }
    });
    this.prevH.copy(h); this.prevT.copy(tp);
  }

  private landHit(d: Fighter, a: NonNullable<Fighter['atk']>, w: ClipEvent, p: THREE.Vector3) {
    const info = a.info;
    const step = info.step ?? 1;
    const heavy = a.heavyTag || step >= 4 || a.counter || info.sub.includes('correndo') || info.sub.includes('brutal') || info.sub.includes('pesado') || info.sub.includes('especial');
    const baseDmg = a.heavyTag ? 28 : (info.sub.includes('correndo') ? 19 : 11 + step * 3.5);
    const targetedVital = this.isPlayer && this.target === d && this.targetLimb && !d.severedLimbs.has(this.targetLimb)
      ? this.targetLimb : null;
    // Precision vital-point strikes deal +22% damage on necks/groin/joints and strike that exact anatomical bone!
    const vitalMul = targetedVital && targetedVital !== 'torso_upper' ? 1.22 : 1.0;
    const dmg = baseDmg * a.dmgMul * this.dmgMul * vitalMul;
    const sweepWorld = new THREE.Vector3(w.dir[0], w.dir[1], w.dir[2]).applyAxisAngle(Y, this.yaw);
    if (sweepWorld.lengthSq() < 0.01) sweepWorld.copy(this.forward());
    let limb = targetedVital ?? this.detectHitLimb(d, p);
    if (targetedVital) {
      const bMap: Record<LimbId, string> = {
        head: 'neck_01', torso_upper: 'spine_02', torso_lower: 'pelvis',
        arm_l: 'lowerarm_l', arm_r: 'lowerarm_r', leg_l: 'calf_l', leg_r: 'calf_r', foot_l: 'foot_l', foot_r: 'foot_r',
      };
      const vb = d.boneMap.get(bMap[targetedVital]);
      if (vb) vb.getWorldPosition(p);
    }
    d.receiveHit(this, {
      dmg, heavy, step, id: info.id, point: p, sweepDir: sweepWorld.normalize(),
      breaks: a.heavyTag || a.counter || info.id === 'ff_guard_punch', limb, martial: a.martial,
    });
  }

  receiveHit(
    att: Fighter,
    h: { dmg: number; heavy: boolean; step: number; id: string; point: THREE.Vector3; sweepDir: THREE.Vector3; breaks: boolean; limb: LimbId; martial: boolean }
  ) {
    if (!this.alive || this.state === 'exec' || this.state === 'execTarget') return;
    if (this.invuln) { this.world.log(`${this.name} esquivou!`); return; }
    const rel = att.pos.clone().sub(this.pos);
    const l = this.local(rel);
    const inFront = l.z > Math.abs(l.x) * 0.55 && l.z > 0;
    const n = rel.clone().setY(0).normalize();

    // ---- Ultra-Responsive Defence & Perfect Parry (works Standing, Mid-Cancel AND FROM KNEES when knocked down!)
    const fromKneel = this.isPlayer && (this.state === 'down' || this.state === 'staggered') && this.armed
      && (this.parryArmT > 0 || (this.blockHeld && this.blockT <= 0.42));
    const instantReflexParry = this.isPlayer && this.armed && this.parryArmT > 0 && l.z > -0.28;
    const guardParry = this.blocking && inFront && (this.blockT <= 0.36 || this.parryArmT > 0);

    if (fromKneel || instantReflexParry || guardParry) {
      this.lastParryLeft = l.x >= 0;
      // Snap cleanly to face the attacker & clear down/stagger so Parry animation plays 100% pure with ZERO 3D rig artifacts!
      this.yaw = Math.atan2(att.pos.x - this.pos.x, att.pos.z - this.pos.z);
      this.atk = null;
      this.downPhase = 0;
      this.airY = 0;
      this.airVy = 0;
      this.posture = Math.max(0, this.posture - 38);
      this.parryArmT = 0;
      this.leftHoldBlend = 0;
      this.setState('parry');
      const pid = this.weaponType === 'spear'
        ? (this.lastParryLeft ? 'sp_parry_l' : 'sp_parry_r')
        : (this.lastParryLeft ? 'parry_l' : 'parry_r');
      // Flush competing clip weights cleanly before playing Parry so limbs NEVER cross-blend awkwardly!
      for (const k of Object.keys(this.w)) {
        if (k !== pid) { this.w[k] *= 0.08; this.tw[k] = 0; }
      }
      this.playOnce(pid, 0.035, 1.48);
      this.counterWindow = 2.6;
      this.parryTarget = att;
      this.invuln = true;
      att.stagger(100, true);
      this.world.onBlock(this, h.point, n, true);
      this.world.log(fromKneel ? `${this.name}: PARRY DE JOELHOS PERFEITO!` : `${this.name}: PARRY PERFEITO!`);
      return;
    }

    if (this.blocking && inFront) {
      if (h.breaks || (h.heavy && Math.random() < 0.55)) {
        this.setState('staggered');
        this.playOnce(this.weaponType === 'spear' ? 'sp_block_break' : 'block_break', 0.06);
        this.posture = 100;
        this.world.onBlock(this, h.point, n, false);
        this.world.log(`${this.name}: postura destruída!`);
        return;
      }
      this.state = 'block'; this.st = 0; this.hp -= h.dmg * 0.08; this.posture += 16;
      const bhit = this.weaponType === 'spear' ? 'sp_block_hit' : (Math.random() < 0.5 ? 'block_hit' : 'block_hit2');
      this.playOnce(bhit, 0.045, 1.25);
      this.world.onBlock(this, h.point, n, false);
      if (this.posture >= 100) {
        this.setState('staggered');
        this.playOnce(this.weaponType === 'spear' ? 'sp_block_break' : 'block_break', 0.06);
      }
      return;
    }

    // ---- CRITICAL HIT + DISMEMBERMENT + HEMORRHAGE + X-RAY CHECK (honors locked-on vital point!)
    const forced = att.isPlayer && this.world.forceCritNext;
    if (forced) this.world.forceCritNext = false;
    const lockedVital = att.isPlayer && att.target === this && att.targetLimb === h.limb;
    const aimedNonTorso = lockedVital && h.limb !== 'torso_upper';
    const isCritical = forced || (
      !h.martial && (
        (aimedNonTorso && (h.heavy || h.step >= 3 || Math.random() < 0.45)) ||
        (h.heavy && (this.state === 'staggered' || this.hp - h.dmg <= this.maxHp * 0.45 || Math.random() < 0.52)) ||
        (h.step >= 4 && Math.random() < 0.65) ||
        (this.hp - h.dmg <= 0 && (h.heavy || Math.random() < 0.72))
      )
    );
    const finalDmg = isCritical ? h.dmg * 1.55 : h.dmg;
    this.hp = Math.max(0, this.hp - finalDmg);
    this.posture += finalDmg * (aimedNonTorso ? 1.65 : 1.35);
    this.hitFlash = 0.22;
    this.bloodCoat = Math.min(1, this.bloodCoat + (isCritical ? 0.45 : 0.22));
    att.bladeBlood = Math.min(1, att.bladeBlood + 0.35);

    let dismembered = false;
    let fullBodyDismembered = false;
    let headPiece: SeveredPiece | null = null;
    let hemorrhage = false;
    const lethal = this.hp <= 0;

    // On clean critical hit against enemies (never dismember player limbs while alive so gameplay stays playable):
    if (isCritical && !this.isPlayer) {
      const canSever = lethal || h.heavy || forced || aimedNonTorso || this.hp < this.maxHp * 0.55;
      // Only trigger full-body dismemberment when NOT aiming at a specific limb/groin (so aimed cuts obey the targeted point!)
      const brutalFullBody = !aimedNonTorso && ((forced && h.heavy) || (h.heavy && lethal && Math.random() < 0.72) || (h.step >= 4 && lethal && Math.random() < 0.65));
      if (brutalFullBody) {
        const res = this.severFullBody(h.sweepDir);
        headPiece = res.headPiece;
        dismembered = res.count > 0;
        fullBodyDismembered = res.count >= 3;
        hemorrhage = true;
        this.hp = 0;
      } else if (canSever) {
        let limbToCut = h.limb;
        if (limbToCut === 'torso_lower') {
          // Targeted groin/pelvis critical: brutal arterial hemorrhage + drops enemy to knees!
          this.posture = 100;
          hemorrhage = true;
        } else if (limbToCut === 'torso_upper' && !lethal && !forced) {
          this.anatomy.setExposed(true);
          hemorrhage = true;
        } else {
          const piece = this.severLimb(limbToCut, h.sweepDir);
          dismembered = !!piece;
          if (dismembered) {
            if (limbToCut === 'head') headPiece = piece;
            hemorrhage = true;
            if (limbToCut === 'head' || limbToCut === 'torso_upper') this.hp = 0;
          }
        }
      }
      if (!hemorrhage) hemorrhage = true;
      this.bleeding = Math.max(this.bleeding, dismembered ? 9.0 : 5.5);
      this.bleedBone = LIMB_STUMP_BONE[h.limb].bone;
      this.triggerXray3D(fullBodyDismembered ? 2.45 : 1.45);
    } else if (isCritical || (h.heavy && Math.random() < 0.55)) {
      // Player or enemy suffers heavy arterial hemorrhage!
      hemorrhage = true;
      this.bleeding = Math.max(this.bleeding, this.isPlayer ? 4.5 : 5.0);
      this.bleedBone = LIMB_STUMP_BONE[h.limb].bone;
    }

    const killed = this.hp <= 0;
    // Choose exact visceral X-Ray radiograph: skull split on overhead/vertical head strikes, groin/pelvis on upward/pelvis cuts!
    let zone: XrayZone = LIMB_TO_ZONE[h.limb];
    if (h.limb === 'head' && (h.id.includes('slam') || h.id.includes('power') || Math.abs(h.sweepDir.y) > 0.35 || Math.random() < 0.55)) {
      zone = 'skull';
    } else if (h.limb === 'torso_lower' || h.id === 'attack_up' || h.id === 'launch_up' || h.id === 'sp_atk_up' || h.id === 'air_up') {
      zone = 'groin';
    }
    this.world.onHitLanded({
      attacker: att, victim: this, point: h.point, sweepDir: h.sweepDir,
      limb: fullBodyDismembered ? 'head' : h.limb, zone, dmg: finalDmg,
      heavy: h.heavy, critical: isCritical, dismembered, hemorrhage, killed, headPiece, fullBodyDismembered,
    });

    this.atk = null;
    this.combo.buffer = 0;
    const dir = Math.abs(l.z) >= Math.abs(l.x) ? (l.z >= 0 ? 'F' : 'B') : (l.x > 0 ? 'L' : 'R');

    if (killed) {
      this.setState('dead');
      const id = h.heavy || dismembered || dir === 'B' ? 'death_large' : 'death';
      // NEVER flip/spin corpse yaw 180° on death! Keep exact natural orientation!
      this.playOnce(id, 0.05);
      this.world.log(fullBodyDismembered ? `${this.name} TOTALMENTE DESMEMBRADO!` : (dismembered ? `${this.name} DESMEMBRADO!` : `${this.name} abatido`));
      return;
    }
    if (h.heavy || this.posture >= 100 || dismembered) {
      this.setState('down'); this.downPhase = 0;
      // Keep exact natural facing without abrupt 180° flip when knocked to knees!
      this.playOnce('kd_start', 0.05);
      this.posture = 100;
      return;
    }
    const strong = finalDmg >= 16 || h.step >= 3;
    const pool = strong ? [`hitL_${dir}`] : [`hit_${dir}`, `hit_${dir}`, `hitL_${dir}`];
    this.setState('hit');
    this.playOnce(pick(pool), 0.05, 1.05);
  }

  stagger(posture: number, parried = false) {
    if (!this.alive || this.state === 'exec' || this.state === 'execTarget') return;
    this.atk = null;
    this.posture = Math.max(this.posture, posture);
    this.setState('staggered');
    const bid = this.weaponType === 'spear' ? 'sp_block_break' : 'block_break';
    if (this.isPlayer) {
      // Player gets a quick reactive deflection recoil (NEVER locked frozen in place!)
      this.playOnce(parried ? bid : 'hit_F', 0.05, 1.45);
      this.staggerTimer = parried ? 0.26 : 0.20;
      return;
    }
    this.playOnce(parried ? bid : 'hitL_F', 0.06, parried ? 0.65 : 1.0);
    if (parried) {
      this.posture = 100;
      this.staggerTimer = 3.8; // Enemy stunned wide open for 3.8s -> press J or E for Brutal Parry Execution!
    } else {
      this.staggerTimer = 1.4;
    }
  }

  startExecution(t: Fighter, forced?: number, parryFinisher = false) {
    // Pull both combatants away from arena edges so root motion NEVER desyncs them!
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > 12.2) { this.pos.x *= 12.2 / r; this.pos.z *= 12.2 / r; }
    this.yaw = Math.atan2(t.pos.x - this.pos.x, t.pos.z - this.pos.z);

    const useSpear = this.weaponType === 'spear';
    let a = 'exec_1', b = 'exec_t1';
    let dist = 1.02;

    if (t.state === 'down' && this.hasClip('ff_takedown_a') && forced === undefined) {
      a = 'ff_takedown_a'; b = 'ff_takedown_b'; dist = 0.85;
    } else if (parryFinisher && !useSpear && Math.random() < 0.30 && this.hasClip('ff_counter_f') && forced === undefined) {
      a = 'ff_counter_f'; b = 'ff_counter_t'; dist = 0.92;
    } else if (useSpear) {
      const i = forced ?? (1 + Math.floor(Math.random() * 3));
      a = `sp_exec_${i}`; b = `sp_exec_t${i}`; dist = 1.42;
    } else {
      const pool: [string, string, number][] = [
        ['exec_1', 'exec_t1', 0.95],
        ['exec_2', 'exec_t2', 1.12],
        ['exec_3', 'exec_t3', 0.95],
      ];
      if (this.hasClip('exec_4')) pool.push(['exec_4', 'exec_t4', 1.02]);
      if (this.hasClip('exec_5')) pool.push(['exec_5', 'exec_t5', 1.05]);
      if (this.hasClip('exec_6')) pool.push(['exec_6', 'exec_t6', 1.02]);
      if (this.hasClip('ff_finisher_a')) pool.push(['ff_finisher_a', 'ff_finisher_b', 0.92]);
      if (this.hasClip('ff_takedown_ja')) pool.push(['ff_takedown_ja', 'ff_takedown_jb', 1.05]);
      const chosen = forced !== undefined ? pool[(forced - 1) % pool.length] : pick(pool);
      a = chosen[0]; b = chosen[1]; dist = chosen[2];
    }

    const f = this.forward();
    this.execDist = dist;
    this.execParryMode = parryFinisher;
    t.pos.copy(this.pos).addScaledVector(f, dist);
    t.yaw = this.yaw + Math.PI;
    t.atk = null;
    this.setState('exec'); t.setState('execTarget');
    this.execPartner = t; t.execPartner = this;
    this.execDone = false;
    const infoA = this.info(a);
    const swList = [...(infoA.swings ?? [])].sort((x, y) => x.impact - y.impact);
    if (swList.length > 0) {
      this.execSwings = swList.map((sw, idx) => ({
        t: sw.impact, dir: sw.dir, done: false, final: idx === swList.length - 1,
      }));
      this.execKill = swList[swList.length - 1].impact;
    } else {
      this.execKill = infoA.dur * 0.55;
      this.execSwings = [{ t: this.execKill, dir: [1, 0.25, 0], done: false, final: true }];
    }
    this.timeScale = 1; t.timeScale = 1;
    this.playOnce(a, 0.08); t.playOnce(b, 0.08);
    this.world.log(`${parryFinisher ? 'Finalização de Parry' : 'Execução'}: ${a}`);
  }
}
