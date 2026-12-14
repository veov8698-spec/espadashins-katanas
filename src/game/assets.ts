import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createUE4MannequinModel } from './mannequin';
import roninUrl from '../assets/ronin.bin?url';
import warriorUrl from '../assets/warrior.bin?url';
import animsUrl from '../assets/anims.bin?url';
import katanaUrl from '../assets/katana.bin?url';
import spearUrl from '../assets/spear.bin?url';
import roninC from '../assets/ronin_c.jpg?url';
import roninN from '../assets/ronin_n.jpg?url';
import roninOrm from '../assets/ronin_orm.jpg?url';
import warriorN from '../assets/warrior_n.jpg?url';
import warriorOrm from '../assets/warrior_orm.jpg?url';
import katC from '../assets/katana_c.jpg?url';
import katN from '../assets/katana_n.jpg?url';
import katOrm from '../assets/katana_orm.jpg?url';
import shC from '../assets/sheath_c.jpg?url';
import shN from '../assets/sheath_n.jpg?url';
import shOrm from '../assets/sheath_orm.jpg?url';
import mudC from '../assets/mud_c.jpg?url';
import mudN from '../assets/mud_n.jpg?url';
import mudArm from '../assets/mud_arm.jpg?url';
import mudH from '../assets/mud_h.jpg?url';
import barkC from '../assets/bark_c.jpg?url';
import barkN from '../assets/bark_n.jpg?url';
import barkArm from '../assets/bark_arm.jpg?url';
import nightSkyUrl from '../assets/night_sky.jpg?url';
import xrayHeadUrl from '../assets/xray_head.jpg?url';
import xrayTorsoUrl from '../assets/xray_torso.jpg?url';
import xrayArmUrl from '../assets/xray_arm.jpg?url';
import xrayLegUrl from '../assets/xray_leg.jpg?url';
import xrayFootUrl from '../assets/xray_foot.jpg?url';
import xraySkullUrl from '../assets/xray_skull.jpg?url';
import xrayGroinUrl from '../assets/xray_groin.jpg?url';
import catalogJson from '../data/animationCatalog.json';
import qaJson from '../data/qa.json';

export type LimbId = 'head' | 'arm_l' | 'arm_r' | 'leg_l' | 'leg_r' | 'foot_l' | 'foot_r' | 'torso_upper' | 'torso_lower';
export type XrayZone = 'head' | 'skull' | 'torso' | 'groin' | 'arm' | 'leg' | 'foot';

export const XRAY_URLS: Record<XrayZone, string> = {
  head: xrayHeadUrl,
  skull: xraySkullUrl,
  torso: xrayTorsoUrl,
  groin: xrayGroinUrl,
  arm: xrayArmUrl,
  leg: xrayLegUrl,
  foot: xrayFootUrl,
};

export interface ClipEvent {
  windup: number; start: number; impact: number; end: number; recovery: number;
  peakSpeed: number; dir: number[]; tipAtImpact: number[];
}
export interface ClipInfo {
  id: string; file: string; cat: string; sub: string; pack?: string; n: number; dt: number; dur: number; loop: boolean; rm: boolean;
  speed?: number; combo?: number; step?: number; pair?: string; pairOf?: string; rmDist?: number; rmEnd?: number[]; rmYaw?: number;
  swings?: ClipEvent[]; clip: THREE.AnimationClip; rmPos?: Float32Array; rmQuat?: Float32Array;
}

export const CATALOG = catalogJson as Record<string, any>;
export const QA = qaJson as any;
export const GROUND_OFFSET = -(QA.groundAnkleY - 0.1504);

async function gunzip(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  const body = r.body!.pipeThrough(new DecompressionStream('gzip'));
  return await new Response(body).arrayBuffer();
}
function parse(buf: ArrayBuffer) {
  const n = new DataView(buf).getUint32(0, true);
  return { meta: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), base: 4 + n };
}
const loadTex = (url: string, srgb: boolean, repeat = true) =>
  new Promise<THREE.Texture>((res) => {
    new THREE.TextureLoader().load(url, (t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.anisotropy = 8;
      res(t);
    });
  });

export interface CharacterModel {
  geometry: THREE.BufferGeometry;
  skeletonMeta: any[];
  colorMap?: THREE.Texture;
  normalMap: THREE.Texture;
  ormMap: THREE.Texture;
  meta: any;
  limbTriangles: Record<LimbId, Uint16Array>;
  allIndices: Uint16Array;
}

export type BladeId = 'custom' | 'enten' | 'cloudGouger' | 'tobimune' | 'kumeyuri' | 'magatsumi';
export const KAGURABACHI_BLADES: BladeId[] = ['enten', 'cloudGouger', 'tobimune', 'kumeyuri', 'magatsumi'];
export const ALL_BLADES: BladeId[] = ['custom', ...KAGURABACHI_BLADES];
export const BLADE_LABEL: Record<BladeId, string> = {
  custom: 'Katana Forjada',
  enten: 'Enten',
  cloudGouger: 'Kuregumo',
  tobimune: 'Tobimune',
  kumeyuri: 'Kumeyuri',
  magatsumi: 'Magatsumi',
};

export interface Assets {
  ronin: CharacterModel;
  warrior: CharacterModel;
  mannequin: CharacterModel;
  // Back-compat aliases
  geometry: THREE.BufferGeometry;
  skeletonMeta: any[];
  bodyNormal: THREE.Texture;
  meta: any;
  clips: Record<string, ClipInfo>;
  rigNames: string[];
  katanaGeo: THREE.BufferGeometry;
  sheathGeo: THREE.BufferGeometry;
  spearGeo: THREE.BufferGeometry;
  katanaMat: THREE.MeshPhysicalMaterial;
  sheathMat: THREE.MeshStandardMaterial;
  spearMat: THREE.MeshPhysicalMaterial;
  bladeModels: Record<BladeId, THREE.Group>;
  sheathModel: THREE.Group;
  envTex: {
    mudC: THREE.Texture; mudN: THREE.Texture; mudArm: THREE.Texture; mudH: THREE.Texture;
    barkC: THREE.Texture; barkN: THREE.Texture; barkArm: THREE.Texture;
    nightSky: THREE.Texture;
  };
}

function classifyBoneLimb(boneName: string, y: number): LimbId {
  if (boneName === 'head' || boneName === 'neck_01') return 'head';
  if (boneName.endsWith('_l')) {
    if (boneName.startsWith('foot') || boneName.startsWith('ball')) return 'foot_l';
    if (boneName.startsWith('thigh') || boneName.startsWith('calf')) return y < 0.23 ? 'foot_l' : 'leg_l';
    if (boneName.startsWith('clavicle')) return 'torso_upper';
    return 'arm_l';
  }
  if (boneName.endsWith('_r')) {
    if (boneName.startsWith('foot') || boneName.startsWith('ball')) return 'foot_r';
    if (boneName.startsWith('thigh') || boneName.startsWith('calf')) return y < 0.23 ? 'foot_r' : 'leg_r';
    if (boneName.startsWith('clavicle')) return 'torso_upper';
    return 'arm_r';
  }
  if (boneName === 'spine_02' || boneName === 'spine_03') return 'torso_upper';
  return y > 1.05 ? 'torso_upper' : 'torso_lower';
}

async function loadCharModel(binUrl: string, nUrl: string, ormUrl: string, cUrl?: string): Promise<CharacterModel> {
  const cb = await gunzip(binUrl);
  const { meta, base } = parse(cb);
  const slice = (o: number[]) => cb.slice(base + o[0], base + o[0] + o[1]);
  const nv = meta.nverts;
  const pos16 = new Uint16Array(slice(meta.off.pos));
  const P = new Float32Array(nv * 3);
  for (let i = 0; i < nv * 3; i++) P[i] = (pos16[i] / 65535) * meta.span + meta.qmin[i % 3];

  const n8 = new Int8Array(slice(meta.off.nor));
  const N = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const x = n8[i * 3], y = n8[i * 3 + 1], z = n8[i * 3 + 2];
    const l = Math.hypot(x, y, z) || 1;
    N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l;
  }

  const c8 = new Uint8Array(slice(meta.off.col));
  const C = new Float32Array(nv * 3);
  for (let i = 0; i < nv * 3; i++) C[i] = Math.pow(c8[i] / 255, 2.2);

  const ji = new Uint8Array(slice(meta.off.ji));
  const SI = new Uint16Array(nv * 4);
  for (let i = 0; i < nv * 4; i++) SI[i] = ji[i];

  const jw = new Uint8Array(slice(meta.off.jw));
  const SW = new Float32Array(nv * 4);
  for (let i = 0; i < nv * 4; i++) SW[i] = jw[i] / 255;

  // Per-vertex anatomical material ID (0=linen kimono, 1=straw hat, 2=wraps, 3=rope, 4=beads, 5=skin, 6=armor, 7=mask/hair, 8=sandals)
  const PID = new Float32Array(nv);
  if (meta.off.pid) {
    const pid8 = new Uint8Array(slice(meta.off.pid));
    for (let i = 0; i < nv; i++) PID[i] = pid8[i];
  }

  const UV = new Float32Array(nv * 2);
  const hasRealUv = !!meta.off.uv;
  if (hasRealUv) {
    const uv16 = new Uint16Array(slice(meta.off.uv));
    for (let i = 0; i < nv * 2; i++) UV[i] = uv16[i] / 65535;
  }
  const clothW = new Float32Array(nv);
  const boneNames: string[] = meta.skeleton.map((s: any) => s.name);

  // Compute fallback UV (when binary has no real UV) and cloth physics weight (only loose lower robe/hakama/sleeves!)
  for (let i = 0; i < nv; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (!hasRealUv) {
      UV[i * 2] = (x + z * 0.6) * 2.6;
      UV[i * 2 + 1] = y * 2.6;
    }

    const b0 = boneNames[SI[i * 4]] || 'pelvis';
    let cw = 0;
    // Lower skirt / hakama / tattered coat hem (between ankles y=0.22 and waist y=0.95)
    if (y > 0.20 && y < 0.96 && !b0.startsWith('foot') && !b0.startsWith('ball')) {
      const radial = Math.hypot(x, z);
      // Outer fabric shells away from inner leg bones flutter smoothly
      const hemFactor = THREE.MathUtils.clamp((0.96 - y) / 0.62, 0, 1);
      const outer = THREE.MathUtils.clamp((radial - 0.085) / 0.14, 0, 1);
      cw = Math.max(cw, hemFactor * hemFactor * (0.35 + 0.65 * outer));
    }
    // Loose hanging kimono sleeves (under arms, y ~ 1.05..1.42, |x| ~ 0.22..0.52)
    if ((b0.startsWith('upperarm') || b0.startsWith('lowerarm')) && y > 0.95 && y < 1.38 && Math.abs(x) > 0.20) {
      const hang = THREE.MathUtils.clamp((1.38 - y) / 0.35, 0, 1);
      cw = Math.max(cw, hang * 0.72);
    }
    // Never move head, neck, hands, fingers, feet
    if (b0 === 'head' || b0 === 'neck_01' || b0.startsWith('hand') || b0.startsWith('foot') || b0.startsWith('ball') ||
        b0.includes('thumb') || b0.includes('index') || b0.includes('middle') || b0.includes('ring') || b0.includes('pinky')) {
      cw = 0;
    }
    clothW[i] = Math.min(1, cw);
  }

  const allIndices = new Uint16Array(slice(meta.off.idx));

  // Partition triangles into anatomical limb groups for real-time dismemberment!
  const vLimb: LimbId[] = new Array(nv);
  for (let i = 0; i < nv; i++) {
    const b0 = boneNames[SI[i * 4]] || 'pelvis';
    vLimb[i] = classifyBoneLimb(b0, P[i * 3 + 1]);
  }
  const buckets: Record<LimbId, number[]> = {
    head: [], arm_l: [], arm_r: [], leg_l: [], leg_r: [],
    foot_l: [], foot_r: [], torso_upper: [], torso_lower: [],
  };
  for (let t = 0; t < allIndices.length; t += 3) {
    const a = allIndices[t], b = allIndices[t + 1], c = allIndices[t + 2];
    const la = vLimb[a], lb = vLimb[b], lc = vLimb[c];
    // Majority limb (prefer extremities so severed edges stay clean)
    const chosen = (la === lb || la === lc) ? la : (lb === lc ? lb : la);
    buckets[chosen].push(a, b, c);
  }
  const limbTriangles = {} as Record<LimbId, Uint16Array>;
  (Object.keys(buckets) as LimbId[]).forEach((k) => {
    limbTriangles[k] = new Uint16Array(buckets[k]);
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(C, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  geometry.setAttribute('aClothWeight', new THREE.BufferAttribute(clothW, 1));
  geometry.setAttribute('aPartId', new THREE.BufferAttribute(PID, 1));
  geometry.setIndex(new THREE.BufferAttribute(allIndices, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 3.2);
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2.1, 1));

  const [normalMap, ormMap, colorMap] = await Promise.all([
    loadTex(nUrl, false),
    loadTex(ormUrl, false),
    cUrl ? loadTex(cUrl, true, false) : Promise.resolve(undefined),
  ]);
  return { geometry, skeletonMeta: meta.skeleton, colorMap, normalMap, ormMap, meta, limbTriangles, allIndices };
}

export async function loadAssets(progress: (p: number, msg: string) => void): Promise<Assets> {
  progress(0.05, 'Carregando Ronin e Guerreiro 3D…');
  const [ronin, warrior] = await Promise.all([
    loadCharModel(roninUrl, roninN, roninOrm, roninC),
    loadCharModel(warriorUrl, warriorN, warriorOrm),
  ]);

  progress(0.30, 'Carregando animações (Katana, Freeflow e Lança)…');
  const ab = await gunzip(animsUrl);
  const am = parse(ab);
  const rig: string[] = am.meta.rig;
  const clips: Record<string, ClipInfo> = {};
  const q = new THREE.Quaternion();
  for (const [id, e] of Object.entries<any>(am.meta.clips)) {
    const tracks: THREE.KeyframeTrack[] = [];
    const times = new Float32Array(e.n);
    for (let i = 0; i < e.n; i++) times[i] = i * e.dt;
    const t2 = new Float32Array([0, e.dur]);
    for (const b of rig) {
      const [off, cnt] = e.bones[b];
      const raw = new Int16Array(ab.slice(am.base + off, am.base + off + cnt * 8));
      const vals = new Float32Array(cnt === 1 ? 8 : cnt * 4);
      for (let i = 0; i < cnt; i++) {
        q.set(raw[i * 4] / 32767, raw[i * 4 + 1] / 32767, raw[i * 4 + 2] / 32767, raw[i * 4 + 3] / 32767).normalize();
        q.toArray(vals, i * 4);
        if (cnt === 1) q.toArray(vals, 4);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, cnt === 1 ? t2 : times, vals));
    }
    tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, new Float32Array(ab.slice(am.base + e.pel, am.base + e.pel + e.n * 12))));
    if (e.wp) {
      const [o, c] = e.wp;
      const v = new Float32Array(ab.slice(am.base + o, am.base + o + c * 12));
      tracks.push(c === 1
        ? new THREE.VectorKeyframeTrack('weapon_r.position', t2, new Float32Array([...v, ...v]))
        : new THREE.VectorKeyframeTrack('weapon_r.position', times, v));
    }
    const catMeta = CATALOG[id] ?? e;
    const info: ClipInfo = { ...catMeta, clip: new THREE.AnimationClip(id, e.dur, tracks) };
    if (e.rmP !== undefined) {
      info.rmPos = new Float32Array(ab.slice(am.base + e.rmP, am.base + e.rmP + e.n * 12));
      info.rmQuat = new Float32Array(ab.slice(am.base + e.rmQ, am.base + e.rmQ + e.n * 16));
    }
    clips[id] = info;
  }

  progress(0.58, 'Katana forjada e Lança Yari otimizada…');
  const [kb, sb] = await Promise.all([gunzip(katanaUrl), gunzip(spearUrl)]);
  const km = parse(kb);
  const mkKat = (ent: any) => {
    const g = new THREE.BufferGeometry();
    const s = (o: number, len: number) => kb.slice(km.base + o, km.base + o + len);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(s(ent.P, ent.nv * 12)), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(s(ent.N, ent.nv * 12)), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(s(ent.UV, ent.nv * 8)), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(s(ent.I, ent.nt * 6)), 1));
    return g;
  };
  const sm = parse(sb);
  const se = sm.meta;
  const spearGeo = new THREE.BufferGeometry();
  const ss = (o: number, len: number) => sb.slice(sm.base + o, sm.base + o + len);
  spearGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ss(se.P, se.nv * 12)), 3));
  spearGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(ss(se.N, se.nv * 12)), 3));
  spearGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ss(se.UV, se.nv * 8)), 2));
  spearGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ss(se.C, se.nv * 12)), 3));
  spearGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(ss(se.I, se.nt * 6)), 1));

  progress(0.76, 'Texturas PBR (lama molhada, floresta e céu 4K)…');
  const [kc, kn, korm, sc, sn, sorm, tMudC, tMudN, tMudArm, tMudH, tBarkC, tBarkN, tBarkArm, tSky] = await Promise.all([
    loadTex(katC, true), loadTex(katN, false), loadTex(katOrm, false),
    loadTex(shC, true), loadTex(shN, false), loadTex(shOrm, false),
    loadTex(mudC, true), loadTex(mudN, false), loadTex(mudArm, false), loadTex(mudH, false),
    loadTex(barkC, true), loadTex(barkN, false), loadTex(barkArm, false),
    loadTex(nightSkyUrl, true, false),
  ]);
  tSky.mapping = THREE.EquirectangularReflectionMapping;

  progress(0.92, 'Montando materiais cinematográficos…');
  const katanaMat = new THREE.MeshPhysicalMaterial({
    map: kc, normalMap: kn, roughnessMap: korm, metalnessMap: korm, aoMap: korm,
    metalness: 0.94, roughness: 0.24, clearcoat: 0.55, clearcoatRoughness: 0.16,
    envMapIntensity: 1.85, side: THREE.DoubleSide,
  });
  const sheathMat = new THREE.MeshStandardMaterial({
    map: sc, normalMap: sn, roughnessMap: sorm, metalnessMap: sorm,
    metalness: 0.28, roughness: 0.45, envMapIntensity: 1.2, side: THREE.DoubleSide,
  });
  const spearMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, normalMap: kn, normalScale: new THREE.Vector2(0.35, 0.35),
    metalness: 0.62, roughness: 0.32, clearcoat: 0.35, clearcoatRoughness: 0.22,
    envMapIntensity: 1.65, side: THREE.DoubleSide,
  });

  const mannequin = createUE4MannequinModel(ronin.skeletonMeta);

  progress(0.95, 'Carregando Lâminas Encantadas (Kagurabachi & Katana)…');
  const gltfLoader = new GLTFLoader();
  const loadGlb = (url: string) =>
    new Promise<THREE.Group>((resolve, reject) => {
      gltfLoader.load(url, (g) => {
        g.scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            const m = o as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              if (mat && 'envMapIntensity' in mat) (mat as THREE.MeshStandardMaterial).envMapIntensity = 1.65;
            }
          }
        });
        resolve(g.scene);
      }, undefined, reject);
    });

  const [bCustom, bEnten, bCloud, bTobi, bKume, bMaga, sCustom] = await Promise.all([
    loadGlb('./blades/katana_custom.glb'),
    loadGlb('./blades/enten.glb'),
    loadGlb('./blades/cloudGouger.glb'),
    loadGlb('./blades/tobimune.glb'),
    loadGlb('./blades/kumeyuri.glb'),
    loadGlb('./blades/magatsumi.glb'),
    loadGlb('./blades/sheath_custom.glb'),
  ]);
  const bladeModels: Record<BladeId, THREE.Group> = {
    custom: bCustom,
    enten: bEnten,
    cloudGouger: bCloud,
    tobimune: bTobi,
    kumeyuri: bKume,
    magatsumi: bMaga,
  };

  return {
    ronin, warrior, mannequin,
    geometry: ronin.geometry, skeletonMeta: ronin.skeletonMeta, bodyNormal: ronin.normalMap, meta: ronin.meta,
    clips, rigNames: rig,
    katanaGeo: mkKat(km.meta[0]), sheathGeo: mkKat(km.meta[1]), spearGeo,
    katanaMat, sheathMat, spearMat,
    bladeModels,
    sheathModel: sCustom,
    envTex: { mudC: tMudC, mudN: tMudN, mudArm: tMudArm, mudH: tMudH, barkC: tBarkC, barkN: tBarkN, barkArm: tBarkArm, nightSky: tSky },
  };
}
