import * as THREE from 'three';
import { CharacterModel, LimbId } from './assets';

/**
 * Procedural Iconic Unreal Engine 4 Mannequin (SK_Mannequin)
 * Built directly on the exact 53-bone UE4 bind-pose skeleton coordinates (`bindWorldPos`)
 * so EVERY Katana, Spear, Freeflow & Execution animation plays with 100% anatomical fidelity,
 * zero mesh stretching, crisp satin silver plates + dark carbon-rubber joints, and full
 * 3D limb dismemberment + internal organs + X-Ray support!
 */
export function createUE4MannequinModel(skeletonMeta: any[]): CharacterModel {
  const byName = new Map<string, { idx: number; pos: THREE.Vector3 }>();
  skeletonMeta.forEach((s: any, idx: number) => {
    if (s.bindWorldPos) {
      byName.set(s.name, { idx, pos: new THREE.Vector3().fromArray(s.bindWorldPos) });
    }
  });

  const B = (name: string) => byName.get(name) ?? { idx: 1, pos: new THREE.Vector3(0, 1, 0) };

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const partIds: number[] = [];
  const clothWeights: number[] = [];
  const allIndices: number[] = [];
  const limbTris: Record<LimbId, number[]> = {
    head: [], arm_l: [], arm_r: [], leg_l: [], leg_r: [],
    foot_l: [], foot_r: [], torso_upper: [], torso_lower: [],
  };

  // Classic UE4 SK_Mannequin palette
  const COL_PLATE = new THREE.Color(0xc5ccd4);  // Satin brushed silver-grey shell
  const COL_TRIM  = new THREE.Color(0x9099a6);  // Secondary titanium bevel trim
  const COL_JOINT = new THREE.Color(0x1b2028);  // Matte carbon-rubber joints & inner core
  const COL_ACCENT = new THREE.Color(0x3a4350); // Recessed mechanical chest/visor groove

  const tmpV = new THREE.Vector3();
  const tmpN = new THREE.Vector3();
  const normMat = new THREE.Matrix3();

  /** Append a transformed BufferGeometry cleanly skinned to 1 or 2 bones and tagged to its anatomical LimbId */
  const pushGeo = (
    geo: THREE.BufferGeometry,
    mat: THREE.Matrix4,
    boneA: number,
    boneB: number,
    blendAxisY: boolean, // if true, smooth-blends boneA (y=-0.5) -> boneB (y=+0.5)
    limb: LimbId,
    col: THREE.Color,
    partId: number, // 8 = satin UE4 armor plate, 9 = dark carbon joint
  ) => {
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const norAttr = geo.attributes.normal as THREE.BufferAttribute;
    const uvAttr = geo.attributes.uv as THREE.BufferAttribute | undefined;
    const idxAttr = geo.index;

    normMat.getNormalMatrix(mat);
    const baseVert = positions.length / 3;

    // Compute local Y bounds if smooth blending along segment
    let minY = Infinity, maxY = -Infinity;
    if (blendAxisY && boneB !== boneA) {
      for (let i = 0; i < posAttr.count; i++) {
        const y = posAttr.getY(i);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const spanY = Math.max(1e-4, maxY - minY);

    for (let i = 0; i < posAttr.count; i++) {
      tmpV.fromBufferAttribute(posAttr, i).applyMatrix4(mat);
      positions.push(tmpV.x, tmpV.y, tmpV.z);

      tmpN.fromBufferAttribute(norAttr, i).applyMatrix3(normMat).normalize();
      normals.push(tmpN.x, tmpN.y, tmpN.z);

      if (uvAttr) uvs.push(uvAttr.getX(i), uvAttr.getY(i));
      else uvs.push(0.5, 0.5);

      colors.push(col.r, col.g, col.b);
      partIds.push(partId);
      clothWeights.push(0);

      if (blendAxisY && boneB !== boneA) {
        const t = THREE.MathUtils.clamp((posAttr.getY(i) - minY) / spanY, 0, 1);
        // Smooth S-curve kept tight near the joint ends so rigid armor panels don't warp!
        const wB = t < 0.25 ? 0 : (t > 0.75 ? 1 : (t - 0.25) / 0.5);
        skinIndices.push(boneA, boneB, 0, 0);
        skinWeights.push(1 - wB, wB, 0, 0);
      } else {
        skinIndices.push(boneA, 0, 0, 0);
        skinWeights.push(1, 0, 0, 0);
      }
    }

    const triTarget = limbTris[limb];
    if (idxAttr) {
      for (let i = 0; i < idxAttr.count; i += 3) {
        const a = baseVert + idxAttr.getX(i);
        const b = baseVert + idxAttr.getX(i + 1);
        const c = baseVert + idxAttr.getX(i + 2);
        allIndices.push(a, b, c);
        triTarget.push(a, b, c);
      }
    } else {
      for (let i = 0; i < posAttr.count; i += 3) {
        const a = baseVert + i, b = baseVert + i + 1, c = baseVert + i + 2;
        allIndices.push(a, b, c);
        triTarget.push(a, b, c);
      }
    }
    geo.dispose();
  };

  /** Build a sculpted biomechanical tapered shell oriented along p0 -> p1 */
  const addSegment = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    r0: number,
    r1: number,
    bulge: number, // anatomical muscle contour mid-belly factor
    scaleX: number,
    scaleZ: number,
    boneIdx: number,
    limb: LimbId,
    col = COL_PLATE,
    partId = 8,
    trim0 = 0.08,
    trim1 = 0.08,
  ) => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const fullLen = dir.length();
    if (fullLen < 0.01) return;
    const len = Math.max(0.02, fullLen * (1 - trim0 - trim1));
    const mid = new THREE.Vector3().lerpVectors(p0, p1, 0.5 + (trim0 - trim1) * 0.5);

    // Lathe sculpted profile with smooth chamfered caps (authentic UE4 armor shell look!)
    const pts: THREE.Vector2[] = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = (t - 0.5) * len;
      let r = THREE.MathUtils.lerp(r0, r1, t);
      // Muscle contour belly (peaks around 0.38..0.55)
      r *= 1.0 + bulge * Math.sin(t * Math.PI);
      // Crisp chamfered armor ends
      if (i === 0 || i === steps) r *= 0.72;
      else if (i === 1 || i === steps - 1) r *= 0.94;
      pts.push(new THREE.Vector2(Math.max(0.004, r), y));
    }
    // Close bottom & top caps cleanly
    pts.unshift(new THREE.Vector2(0.001, -len * 0.5));
    pts.push(new THREE.Vector2(0.001, len * 0.5));

    const geo = new THREE.LatheGeometry(pts, 16);
    geo.scale(scaleX, 1, scaleZ);
    geo.computeVertexNormals();

    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
    pushGeo(geo, m, boneIdx, boneIdx, false, limb, col, partId);
  };

  /** Add dark articulated carbon-rubber joint sphere/cylinder at exact bone origin */
  const addJoint = (
    pos: THREE.Vector3,
    rx: number, ry: number, rz: number,
    boneIdx: number,
    limb: LimbId,
    col = COL_JOINT,
    partId = 9,
  ) => {
    const geo = new THREE.SphereGeometry(1, 14, 10);
    geo.scale(rx, ry, rz);
    const m = new THREE.Matrix4().makeTranslation(pos.x, pos.y, pos.z);
    pushGeo(geo, m, boneIdx, boneIdx, false, limb, col, partId);
  };

  /** Add sculpted rounded box/plate at exact world position & orientation */
  const addEllipsoid = (
    pos: THREE.Vector3,
    rx: number, ry: number, rz: number,
    rot: THREE.Euler,
    boneA: number,
    limb: LimbId,
    col = COL_PLATE,
    partId = 8,
    boneB = boneA,
    blendY = false,
  ) => {
    const geo = new THREE.SphereGeometry(1, 18, 14);
    // Subtle superellipsoid squaring for crisp UE4 biomechanical armor planes!
    const pa = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      const sq = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.84);
      pa.setXYZ(i, sq(x) * rx, sq(y) * ry, sq(z) * rz);
    }
    geo.computeVertexNormals();
    const q = new THREE.Quaternion().setFromEuler(rot);
    const m = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(1, 1, 1));
    pushGeo(geo, m, boneA, boneB, blendY, limb, col, partId);
  };

  // Fetch exact UE4 bind-pose bone anchors
  const pelvis = B('pelvis');
  const sp1 = B('spine_01');
  const sp2 = B('spine_02');
  const sp3 = B('spine_03');
  const neck = B('neck_01');
  const head = B('head');

  const clavL = B('clavicle_l'), uArmL = B('upperarm_l'), lArmL = B('lowerarm_l'), handL = B('hand_l');
  const clavR = B('clavicle_r'), uArmR = B('upperarm_r'), lArmR = B('lowerarm_r'), handR = B('hand_r');
  const thighL = B('thigh_l'), calfL = B('calf_l'), footL = B('foot_l'), ballL = B('ball_l');
  const thighR = B('thigh_r'), calfR = B('calf_r'), footR = B('foot_r'), ballR = B('ball_r');

  // =========================================================================
  // 1. ICONIC UE4 SK_MANNEQUIN HEAD & ARTICULATED NECK
  // =========================================================================
  // Dark mechanical neck piston + collar ring
  addSegment(sp3.pos.clone().add(new THREE.Vector3(0, 0.14, 0)), head.pos.clone().add(new THREE.Vector3(0, 0.04, 0)), 0.056, 0.048, -0.05, 1.0, 1.05, neck.idx, 'head', COL_JOINT, 9, 0.0, 0.0);
  addJoint(neck.pos.clone().add(new THREE.Vector3(0, 0.02, 0.005)), 0.068, 0.036, 0.068, neck.idx, 'head', COL_TRIM, 8);

  // Sleek aerodynamic UE4 Mannequin Cranium + Jawline
  const headCenter = head.pos.clone().add(new THREE.Vector3(0, 0.095, 0.018));
  {
    const hGeo = new THREE.SphereGeometry(1, 22, 18);
    const pa = hGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pa.count; i++) {
      let x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      // Taper lower jaw & chin cleanly forward like UE4 SK_Mannequin!
      const jawT = THREE.MathUtils.clamp(-y, 0, 1);
      const widthTap = 1.0 - jawT * 0.36;
      const chinPush = jawT > 0.25 && z > 0 ? jawT * 0.14 : 0;
      // Subtle visor plane flattening across brow/face
      if (z > 0.45 && y > -0.35 && y < 0.38) z *= 0.91;
      x *= 0.088 * widthTap;
      y *= 0.118;
      z = z * 0.105 + chinPush * 0.08;
      pa.setXYZ(i, x, y, z);
    }
    hGeo.computeVertexNormals();
    const m = new THREE.Matrix4().makeTranslation(headCenter.x, headCenter.y, headCenter.z);
    pushGeo(hGeo, m, head.idx, head.idx, false, 'head', COL_PLATE, 8);
  }
  // Iconic dark UE4 side ear-hub mechanical discs + recessed brow seam
  for (const s of [-1, 1]) {
    addEllipsoid(headCenter.clone().add(new THREE.Vector3(s * 0.082, -0.006, -0.008)), 0.014, 0.030, 0.030, new THREE.Euler(0, 0, 0), head.idx, 'head', COL_JOINT, 9);
  }
  // Subtle dark face visor groove strip
  addEllipsoid(headCenter.clone().add(new THREE.Vector3(0, 0.022, 0.086)), 0.056, 0.012, 0.016, new THREE.Euler(0.12, 0, 0), head.idx, 'head', COL_ACCENT, 9);

  // =========================================================================
  // 2. SCULPTED CHEST, RIBBED ABDOMEN & PELVIS ARMOR
  // =========================================================================
  // Dark mechanical inner spine & waist core (visible cleanly between armor plates!)
  addSegment(pelvis.pos, sp3.pos.clone().add(new THREE.Vector3(0, 0.16, 0)), 0.105, 0.125, -0.10, 1.15, 0.85, sp1.idx, 'torso_lower', COL_JOINT, 9, 0.04, 0.04);

  // Upper Torso / Pectoral & Back Armor Shell (spine_03)
  const chestPos = sp3.pos.clone().add(new THREE.Vector3(0, 0.095, 0.012));
  addEllipsoid(chestPos, 0.188, 0.128, 0.118, new THREE.Euler(-0.08, 0, 0), sp3.idx, 'torso_upper', COL_PLATE, 8);
  // Sculpted Pectoral Left/Right beveled chest plates + dark Unreal center sternum emblem
  for (const s of [-1, 1]) {
    addEllipsoid(chestPos.clone().add(new THREE.Vector3(s * 0.075, 0.008, 0.068)), 0.078, 0.064, 0.054, new THREE.Euler(-0.12, s * 0.24, -s * 0.08), sp3.idx, 'torso_upper', COL_PLATE, 8);
    // Scapula back plates
    addEllipsoid(chestPos.clone().add(new THREE.Vector3(s * 0.078, 0.015, -0.068)), 0.074, 0.078, 0.046, new THREE.Euler(0.12, -s * 0.22, s * 0.10), sp3.idx, 'torso_upper', COL_TRIM, 8);
  }
  // Iconic UE4 chest badge medallion
  addEllipsoid(chestPos.clone().add(new THREE.Vector3(0, 0.014, 0.114)), 0.030, 0.030, 0.012, new THREE.Euler(-0.08, 0, 0), sp3.idx, 'torso_upper', COL_ACCENT, 9);

  // Mid-Ribcage & Articulated Abdominal Plates (spine_02 & spine_01)
  addEllipsoid(sp2.pos.clone().add(new THREE.Vector3(0, 0.045, 0.010)), 0.148, 0.082, 0.102, new THREE.Euler(0, 0, 0), sp2.idx, 'torso_upper', COL_PLATE, 8);
  addEllipsoid(sp1.pos.clone().add(new THREE.Vector3(0, 0.025, 0.008)), 0.132, 0.068, 0.094, new THREE.Euler(0, 0, 0), sp1.idx, 'torso_lower', COL_TRIM, 8);
  // Dark mechanical waist belt / oblique pistons
  addEllipsoid(sp1.pos.clone().add(new THREE.Vector3(0, -0.025, 0.002)), 0.136, 0.036, 0.098, new THREE.Euler(0, 0, 0), pelvis.idx, 'torso_lower', COL_JOINT, 9);

  // Sculpted UE4 Pelvis & Hip Armor
  addEllipsoid(pelvis.pos.clone().add(new THREE.Vector3(0, -0.020, 0.004)), 0.168, 0.095, 0.108, new THREE.Euler(0, 0, 0), pelvis.idx, 'torso_lower', COL_PLATE, 8);
  // Lower groin codpiece armor wedge
  addEllipsoid(pelvis.pos.clone().add(new THREE.Vector3(0, -0.095, 0.012)), 0.072, 0.068, 0.086, new THREE.Euler(0.08, 0, 0), pelvis.idx, 'torso_lower', COL_TRIM, 8);

  // =========================================================================
  // 3. LEFT & RIGHT ARMS (Clavicle, Deltoid Pauldron, Bicep, Elbow, Forearm, Mechanical Hand)
  // =========================================================================
  const buildArm = (
    side: 1 | -1,
    clav: { idx: number; pos: THREE.Vector3 },
    uArm: { idx: number; pos: THREE.Vector3 },
    lArm: { idx: number; pos: THREE.Vector3 },
    hand: { idx: number; pos: THREE.Vector3 },
    limb: LimbId,
  ) => {
    // Clavicle collar bar & dark shoulder mechanical ball joint
    addSegment(clav.pos, uArm.pos, 0.052, 0.056, 0.08, 1.0, 0.85, clav.idx, 'torso_upper', COL_TRIM, 8, 0.0, 0.12);
    addJoint(uArm.pos, 0.058, 0.058, 0.058, uArm.idx, limb, COL_JOINT, 9);

    // Sculpted UE4 Deltoid Shoulder Pauldron cap
    const shCap = uArm.pos.clone().add(new THREE.Vector3(side * 0.022, 0.018, 0.0));
    addEllipsoid(shCap, 0.068, 0.064, 0.066, new THREE.Euler(0, 0, -side * 0.28), uArm.idx, limb, COL_PLATE, 8);

    // Upper Arm (bicep / tricep contoured shell)
    addSegment(uArm.pos, lArm.pos, 0.054, 0.044, 0.18, 1.0, 0.94, uArm.idx, limb, COL_PLATE, 8, 0.16, 0.14);

    // Dark articulated Elbow mechanical joint + elbow cap
    addJoint(lArm.pos, 0.044, 0.044, 0.046, lArm.idx, limb, COL_JOINT, 9);

    // Forearm armored gauntlet tapering cleanly to wrist
    addSegment(lArm.pos, hand.pos, 0.046, 0.032, 0.16, 1.02, 0.92, lArm.idx, limb, COL_PLATE, 8, 0.14, 0.12);

    // Dark mechanical Wrist joint
    addJoint(hand.pos, 0.030, 0.028, 0.032, hand.idx, limb, COL_JOINT, 9);

    // Closed Articulated UE4 Mechanical Fist (palm + tightly curled grip fingers + locking thumb!)
    const armDir = new THREE.Vector3().subVectors(hand.pos, lArm.pos).normalize();
    const palmPos = hand.pos.clone().addScaledVector(armDir, 0.044);
    const qHand = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), armDir);
    const eHand = new THREE.Euler().setFromQuaternion(qHand);
    // Palm knuckle block
    addEllipsoid(palmPos, 0.036, 0.040, 0.022, eHand, hand.idx, limb, COL_PLATE, 8);
    // Tightly curled closed fist fingers wrapping downward (-Y) around grip
    const fingerPos = hand.pos.clone().addScaledVector(armDir, 0.068).add(new THREE.Vector3(0, -0.028, 0.008));
    addEllipsoid(fingerPos, 0.035, 0.028, 0.026, eHand, hand.idx, limb, COL_TRIM, 8);
    // Thumb curled inward locking across closed fingers
    const thumbPos = hand.pos.clone().addScaledVector(armDir, 0.052).add(new THREE.Vector3(-side * 0.010, -0.024, 0.024));
    addEllipsoid(thumbPos, 0.016, 0.024, 0.016, eHand, hand.idx, limb, COL_JOINT, 9);
  };

  buildArm(1, clavL, uArmL, lArmL, handL, 'arm_l');
  buildArm(-1, clavR, uArmR, lArmR, handR, 'arm_r');

  // =========================================================================
  // 4. LEFT & RIGHT LEGS + 2-PART ARTICULATED FEET (Thigh, Knee, Shin, Ankle, Sole, Toe)
  // =========================================================================
  const buildLeg = (
    thigh: { idx: number; pos: THREE.Vector3 },
    calf: { idx: number; pos: THREE.Vector3 },
    foot: { idx: number; pos: THREE.Vector3 },
    ball: { idx: number; pos: THREE.Vector3 },
    legLimb: LimbId,
    footLimb: LimbId,
  ) => {
    // Dark Hip mechanical socket ball
    addJoint(thigh.pos, 0.074, 0.074, 0.074, thigh.idx, legLimb, COL_JOINT, 9);

    // Sculpted Muscular Thigh Armor Shell
    addSegment(thigh.pos, calf.pos, 0.086, 0.056, 0.16, 0.96, 1.06, thigh.idx, legLimb, COL_PLATE, 8, 0.10, 0.11);

    // Dark articulated Knee Mechanical Joint + Armored Patella Kneecap
    addJoint(calf.pos, 0.054, 0.056, 0.058, calf.idx, legLimb, COL_JOINT, 9);
    addEllipsoid(calf.pos.clone().add(new THREE.Vector3(0, 0.008, 0.048)), 0.038, 0.046, 0.024, new THREE.Euler(0.10, 0, 0), calf.idx, legLimb, COL_TRIM, 8);

    // Sculpted Calf / Shin Guard Armor
    addSegment(calf.pos, foot.pos, 0.062, 0.040, 0.22, 0.92, 1.06, calf.idx, legLimb, COL_PLATE, 8, 0.12, 0.10);

    // Dark Mechanical Ankle Joint
    addJoint(foot.pos, 0.042, 0.042, 0.046, foot.idx, footLimb, COL_JOINT, 9);

    // 2-Part Articulated UE4 Foot (Heel/Arch Shell on foot_* + Hinged Toe Cap on ball_*)
    const heelPos = new THREE.Vector3(foot.pos.x, 0.058, (foot.pos.z + ball.pos.z) * 0.42);
    addEllipsoid(heelPos, 0.050, 0.046, 0.088, new THREE.Euler(0.08, 0, 0), foot.idx, footLimb, COL_PLATE, 8);
    // Dark rubber outsole under heel
    addEllipsoid(new THREE.Vector3(foot.pos.x, 0.022, (foot.pos.z + ball.pos.z) * 0.42), 0.052, 0.018, 0.092, new THREE.Euler(0, 0, 0), foot.idx, footLimb, COL_JOINT, 9);

    // Hinged forefoot / toe armor cap (skinned to ball_* so running/push-off bends naturally!)
    const toePos = new THREE.Vector3(ball.pos.x, 0.038, ball.pos.z + 0.038);
    addEllipsoid(toePos, 0.049, 0.032, 0.060, new THREE.Euler(0, 0, 0), ball.idx, footLimb, COL_TRIM, 8);
  };

  buildLeg(thighL, calfL, footL, ballL, 'leg_l', 'foot_l');
  buildLeg(thighR, calfR, footR, ballR, 'leg_r', 'foot_r');

  // Assemble unified Skinned BufferGeometry matching Ronin/Warrior exact attribute layout
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geometry.setAttribute('aPartId', new THREE.Float32BufferAttribute(partIds, 1));
  geometry.setAttribute('aClothWeight', new THREE.Float32BufferAttribute(clothWeights, 1));

  const allIdxU16 = new Uint16Array(allIndices);
  geometry.setIndex(new THREE.BufferAttribute(allIdxU16, 1));

  const limbTriangles: Record<LimbId, Uint16Array> = {
    head: new Uint16Array(limbTris.head),
    arm_l: new Uint16Array(limbTris.arm_l),
    arm_r: new Uint16Array(limbTris.arm_r),
    leg_l: new Uint16Array(limbTris.leg_l),
    leg_r: new Uint16Array(limbTris.leg_r),
    foot_l: new Uint16Array(limbTris.foot_l),
    foot_r: new Uint16Array(limbTris.foot_r),
    torso_upper: new Uint16Array(limbTris.torso_upper),
    torso_lower: new Uint16Array(limbTris.torso_lower),
  };

  // Flat dummy normal/ORM maps (bodyMat uses procedural triplanar UE4 satin metal shader!)
  const flatCv = document.createElement('canvas'); flatCv.width = flatCv.height = 4;
  const fg = flatCv.getContext('2d')!;
  fg.fillStyle = 'rgb(128,128,255)'; fg.fillRect(0, 0, 4, 4);
  const flatTex = new THREE.CanvasTexture(flatCv);

  return {
    geometry,
    skeletonMeta,
    normalMap: flatTex,
    ormMap: flatTex,
    meta: { nv: positions.length / 3, nt: allIdxU16.length / 3, mannequin: true },
    limbTriangles,
    allIndices: allIdxU16,
  };
}
