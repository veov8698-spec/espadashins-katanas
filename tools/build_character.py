"""Build runtime character: simplified skinned mesh, auto-rigged UE-compatible skeleton, katana + sheath, textures."""
import sys, os, io, json, gzip, struct
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from rig import *
from sample import *
import fast_simplification as fs
from PIL import Image

WORK = '/tmp/work'; OUT = 'src/assets'; os.makedirs(OUT, exist_ok=True)
HEIGHT_M = 1.85
K = HEIGHT_M / 114.339          # ronin units -> metres
BASE = '/tmp/repo/Katana_Anims/Sword_Animations/Content/'
SEQ1 = BASE + 'Sword_Animations/Animations/Sequence1/'

# ------------------------------------------------------------------ target joint positions (ronin units; x=left, y=up, z=fwd)
J = {'root': (0, 0, 0), 'pelvis': (0, 57, -0.5), 'spine_01': (0, 63.5, -0.5), 'spine_02': (0, 70.5, 0), 'spine_03': (0, 79, 0.5),
     'neck_01': (0, 92.5, 0.5), 'head': (0, 97.5, 0.8)}
HEAD_TIP = (0, 110, 1.0)
arm_l = {'clavicle': (3, 89.8, 1.5), 'upperarm': (14.5, 89.2, 0.5), 'lowerarm': (25.5, 87.5, 3.8), 'hand': (36.5, 85.6, 8.2)}
TIP = np.array((45.3, 84.6, 12.4))
leg_l = {'thigh': (8.5, 57, 0), 'calf': (10.2, 31, 1.5), 'foot': (11.4, 9.3, -1.5), 'ball': (11.5, 2.8, 7.0)}
TOE = (11.5, 0.8, 12.2)
def mir(v): return (-v[0], v[1], v[2])
for k, v in arm_l.items(): J[f'{k}_l'] = v; J[f'{k}_r'] = mir(v)
for k, v in leg_l.items(): J[f'{k}_l'] = v; J[f'{k}_r'] = mir(v)
hand = np.array(arm_l['hand']); L = TIP - hand
fing = {'thumb': (0.12, 3.2), 'index': (0.30, 1.9), 'middle': (0.32, 0.5), 'ring': (0.30, -0.8), 'pinky': (0.27, -1.9)}
fseg = {'thumb': (0.0, 0.35, 0.65, 0.85), 'index': (0, 0.33, 0.6, 0.8), 'middle': (0, 0.36, 0.64, 0.84), 'ring': (0, 0.33, 0.6, 0.8), 'pinky': (0, 0.3, 0.52, 0.7)}
FTIP = {}
for f, (start, zoff) in fing.items():
    pts = []
    for i, s in enumerate((start, start + (1 - start) * 0.38, start + (1 - start) * 0.68, 1.0 if f != 'thumb' else 0.92)):
        p = hand + L * s + np.array([0, 0, zoff * (0.4 + 0.6 * s)]) * (1 if f != 'thumb' else 1)
        pts.append(p)
    for i in range(3):
        J[f'{f}_0{i+1}_l'] = tuple(pts[i]); J[f'{f}_0{i+1}_r'] = mir(pts[i])
    FTIP[f'{f}_l'] = pts[3]; FTIP[f'{f}_r'] = np.array(mir(pts[3]))
J = {k: np.array(v, float) for k, v in J.items()}
ENDS = {'head': np.array(HEAD_TIP, float), 'ball_l': np.array(TOE), 'ball_r': np.array(mir(TOE))}
for f in fing:
    for s in 'lr': ENDS[f'{f}_03_{s}'] = FTIP[f'{f}_{s}']

# ------------------------------------------------------------------ source rest data
seq = ueanim.read(SEQ1 + '01_Idle/Idle_Seq.ueanim')
rot0, pos0 = pose_at(seq, 0)
manny = ueanim.read(BASE + 'Katana_Animations/Demo/Mannequins/Rigs/Poses/Manny/Manny_hand_l_anim.ueanim')
mrot, mpos = pose_at(manny, 0)
# Manny hierarchy has extra bones; use only core chain (UE5 intermediate spine bones folded)
MP = dict(PARENT); MP.update({'spine_04': 'spine_03', 'spine_05': 'spine_04', 'neck_01': 'spine_05', 'neck_02': 'neck_01', 'head': 'neck_02', 'clavicle_l': 'spine_05', 'clavicle_r': 'spine_05'})
for s in 'lr':
    for f in ['index', 'middle', 'ring', 'pinky']:
        MP[f'{f}_metacarpal_{s}'] = f'hand_{s}'; MP[f'{f}_01_{s}'] = f'{f}_metacarpal_{s}'
def fk_rot(rotd, parent):
    W = {}
    for b in parent:
        if b not in rotd: continue
        p = parent[b]
        W[b] = rotd[b] if (p is None or p not in W) else qnorm(qmul(W[p], rotd[b]))
    return W
order = list(MP.keys())
mW = {}
for b in order:
    if b not in mrot: continue
    p = MP[b]; mW[b] = mrot[b] if (p is None or p not in mW) else qnorm(qmul(mW[p], mrot[b]))
Wa = {b: mW[b] for b in BONES if b in mW}
Wa['spine_03'] = mW.get('spine_05', Wa['spine_03'])   # UE4-style 3-spine rest ≈ UE5 spine_05 orientation

# bone-axis direction l_b (source-local) from translation of main child (UE4-style rig = Sequence1)
ell = {}
for b in BONES:
    c = CHILD.get(b)
    if c and c in pos0 and np.linalg.norm(pos0[c]) > 1e-3: ell[b] = pos0[c] / np.linalg.norm(pos0[c])
ell['root'] = np.array([0, 1.0, 0]); ell['pelvis'] = pos0['spine_01'] / np.linalg.norm(pos0['spine_01'])
ell['head'] = np.array([1.0, 0, 0])
for b in BONES:
    if b not in ell: ell[b] = ell[PARENT[b]]

# ------------------------------------------------------------------ rest frames
Jt = {b: J[b] for b in BONES}
def child_pos(b):
    c = CHILD.get(b)
    if b in ENDS: return ENDS[b]
    return Jt[c] if c else None
Wrest = {}   # three-space world rotation of each bone at bind
for b in BONES:
    if b == 'root': Wrest[b] = np.array([0, 0, 0, 1.0]); continue
    cp = child_pos(b)
    if b == 'pelvis': cp = Jt['spine_01']
    dT3 = cp - Jt[b]; dT_ue = M @ dT3; dT_ue /= np.linalg.norm(dT_ue)   # M is self-inverse
    wa = Wa.get(b, np.array([0, 0, 0, 1.0]))
    da = qrot(wa, ell[b])
    delta = qarc(da, dT_ue)
    Wrest[b] = q_ue2three(qnorm(qmul(delta, wa)))
tloc = {}; qrest = {}
for b in BONES:
    p = PARENT[b]
    if p is None: tloc[b] = np.zeros(3) ; qrest[b] = Wrest[b]; continue
    tloc[b] = qrot(qconj(Wrest[p]), (Jt[b] - Jt[p]) * K)
    qrest[b] = qnorm(qmul(qconj(Wrest[p]), Wrest[b]))

# ------------------------------------------------------------------ mesh: weld per part, simplify, skin
d = np.load(f'{WORK}/ronin_raw.npz'); P = d['P']; Tr = d['T']; Cc = d['C'][:, :3]
q8 = (Cc * 255).round().astype(int); key = q8[:, 0] * 65536 + q8[:, 1] * 256 + q8[:, 2]
ukeys = np.unique(key)
tri_key = key[Tr[:, 0]]
PART_ALBEDO = {  # colour-ID -> (name, sRGB albedo, roughness_mul)  (identified by position, see audit report)
}
parts = []
budget = 62000
sizes = np.array([(tri_key == k).sum() for k in ukeys], float)
wts = sizes ** 0.55; alloc = np.maximum(250, budget * wts / wts.sum()).astype(int)
allV = []; allF = []; allPart = []; vo = 0
for i, k in enumerate(ukeys):
    m = tri_key == k
    tri = Tr[m]; idx = np.unique(tri.reshape(-1)); remap = {v: j for j, v in enumerate(idx)}
    pts = P[idx]; f = np.vectorize(remap.get)(tri) if False else np.searchsorted(idx, tri)
    # weld by position
    rp = np.round(pts, 3); u, inv = np.unique(rp, axis=0, return_inverse=True)
    f = inv[f.reshape(-1)].reshape(-1, 3)
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    tgt = min(len(f), alloc[i]); red = 1 - tgt / len(f)
    if red > 0.01:
        v2, f2 = fs.simplify(u.astype(np.float32), f.astype(np.int32), target_reduction=red, agg=5)
    else: v2, f2 = u, f
    ymin, ymax = v2[:, 1].min(), v2[:, 1].max(); xs = v2[:, 0]
    parts.append(dict(key=int(k), color=tuple(int(c) for c in (k >> 16, (k >> 8) & 255, k & 255)), tris=len(f2), y=(float(ymin), float(ymax)), x=(float(xs.min()), float(xs.max())), mean=v2.mean(0)))
    allV.append(v2); allF.append(f2 + vo); allPart.append(np.full(len(v2), i)); vo += len(v2)
V = np.concatenate(allV).astype(np.float64); F = np.concatenate(allF).astype(np.int64); PART = np.concatenate(allPart)
print('simplified verts', len(V), 'tris', len(F))
# normals
n = np.zeros_like(V); e1 = V[F[:, 1]] - V[F[:, 0]]; e2 = V[F[:, 2]] - V[F[:, 0]]; fn = np.cross(e1, e2)
for j in range(3): np.add.at(n, F[:, j], fn)
n /= (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)

# part classification by geometry -> material
def classify(pt):
    (y0, y1), (x0, x1) = pt['y'], pt['x']; mx = pt['mean']
    if y0 > 97 and (x1 - x0) > 25: return 'hat'
    if y0 > 96 and (x1 - x0) < 14: return 'mask'
    if y0 > 87 and y1 < 103 and (x1 - x0) < 18 and y1 - y0 < 14 and mx[1] > 90: return 'neck'
    if 75 < y0 and y1 < 94 and (x1 - x0) < 26 and 10 < y1 - y0 < 16: return 'beads'
    if y0 > 80 and y1 < 90 and abs(mx[0]) > 40: return 'hand'
    if y0 > 83 and y1 < 92 and 25 < abs(mx[0]) < 40 and (x1 - x0) < 18: return 'wrap'
    if y1 < 19 and y1 - y0 > 15 and (x1 - x0) < 14 and mx[1] < 10: return 'legwrap'
    if y1 < 19 and (x1 - x0) > 30: return 'sandal'
    if y1 < 19: return 'legwrap'
    if y0 > 83 and y1 < 98 and (x1 - x0) > 50: return 'cloth_dark'
    return 'cloth'
for pt in parts: pt['mat'] = classify(pt)
for pt in parts: print(pt['color'], pt['mat'], pt['tris'], 'y%.0f-%.0f' % pt['y'], 'x%.0f..%.0f' % pt['x'])
MATS = {'hat': ((0.50, 0.38, 0.19), 0.85), 'mask': ((0.025, 0.025, 0.03), 0.9), 'neck': ((0.03, 0.03, 0.035), 0.9),
        'beads': ((0.14, 0.07, 0.04), 0.45), 'hand': ((0.36, 0.22, 0.16), 0.6), 'wrap': ((0.36, 0.34, 0.29), 0.95),
        'legwrap': ((0.33, 0.31, 0.27), 0.95), 'sandal': ((0.06, 0.045, 0.035), 0.8), 'cloth': ((0.085, 0.085, 0.095), 0.92),
        'cloth_dark': ((0.06, 0.06, 0.068), 0.92)}
# vary cloth a little per part so layered robes read as separate layers
cloth_tints = [1.0, 1.35, 0.8, 1.15, 0.9, 1.25]
col = np.zeros((len(V), 3)); rough = np.zeros(len(V)); ci = 0
for i, pt in enumerate(parts):
    a, r = MATS[pt['mat']]; t = 1.0
    if pt['mat'] == 'cloth': t = cloth_tints[ci % len(cloth_tints)]; ci += 1
    col[PART == i] = np.array(a) * t; rough[PART == i] = r
# ---- skin weights (capsule distance)
SEG = []  # (bone, a, b)
for b in BONES:
    if b == 'root': continue
    cp = child_pos(b)
    if b == 'pelvis': cp = Jt['spine_01']
    if cp is None: continue
    SEG.append((b, Jt[b], cp))
SEG.append(('pelvis', Jt['thigh_l'], Jt['thigh_r']))
bidx = {b: i for i, b in enumerate(BONES)}
def seg_dist(Pt, a, b):
    ab = b - a; t = np.clip(((Pt - a) @ ab) / (ab @ ab + 1e-9), 0, 1)
    return np.linalg.norm(Pt - (a + t[:, None] * ab), axis=1)
D = np.stack([seg_dist(V, a, b) for _, a, b in SEG], 1)
names = [s[0] for s in SEG]
Wt = 1.0 / (D + 0.35) ** 5
# restrict: hands/wraps only arm-chain + fingers; hat/mask -> head; sandals/legwrap -> leg chain
mat_of = np.array([parts[p]['mat'] for p in PART])
def allow(mask, pred):
    for j, nm in enumerate(names):
        if not pred(nm): Wt[mask, j] = 0
allow(np.isin(mat_of, ['hat', 'mask']), lambda n: n == 'head')
allow(np.isin(mat_of, ['hand']), lambda n: n.endswith('_l') or n.endswith('_r'))
# sides: left-sided bones for x>0 vertices when in hand/finger/arm zone (avoid cross-hand weights)
armzone = (V[:, 1] > 75) & (np.abs(V[:, 0]) > 20)
for j, nm in enumerate(names):
    if nm.endswith('_l'): Wt[armzone & (V[:, 0] < 0), j] = 0
    if nm.endswith('_r'): Wt[armzone & (V[:, 0] > 0), j] = 0
legzone = V[:, 1] < 52
for j, nm in enumerate(names):
    if nm.split('_')[0] in ('thigh', 'calf', 'foot', 'ball'):
        if nm.endswith('_l'): Wt[legzone & (V[:, 0] < -2), j] = 0
        if nm.endswith('_r'): Wt[legzone & (V[:, 0] > 2), j] = 0
JI = np.zeros((len(V), 4), np.uint8); JW = np.zeros((len(V), 4), np.uint8)
order_ = np.argsort(-Wt, axis=1)[:, :4]
for r in range(len(V)):
    sel = order_[r]; w = Wt[r, sel]
    if w.sum() <= 0: w = np.array([1, 0, 0, 0.]); sel = np.array([names.index('pelvis')] * 4)
    w = w / w.sum(); wq = np.round(w * 255).astype(int); wq[0] += 255 - wq.sum()
    for k2 in range(4): JI[r, k2] = bidx[names[sel[k2]]]; JW[r, k2] = max(0, wq[k2])
print('skinned')

# ------------------------------------------------------------------ export character binary
Vm = (V * K).astype(np.float32)
qmin = Vm.min(0); qmax = Vm.max(0); span = (qmax - qmin).max()
pos16 = np.round((Vm - qmin) / span * 65535).astype(np.uint16)
nor8 = np.round(n * 127).astype(np.int8)
cols = np.round(np.clip(col, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)   # sRGB-encoded albedo
rgh = np.round(rough * 255).astype(np.uint8)
idx16 = F.astype(np.uint16)
blob = io.BytesIO()
def put(a): b = a.tobytes(); blob.write(b); return len(b)
off = {}
for name, arr_ in (('pos', pos16), ('nor', nor8), ('col', cols), ('rgh', rgh), ('ji', JI), ('jw', JW), ('idx', idx16)):
    s0 = blob.tell(); put(np.ascontiguousarray(arr_)); off[name] = (s0, blob.tell() - s0)
skeleton = []
for b in BONES:
    skeleton.append(dict(name=b, parent=BONES.index(PARENT[b]) if PARENT[b] else -1, pos=[round(float(x), 5) for x in tloc[b]], quat=[round(float(x), 5) for x in qrest[b]],
                         bindWorldPos=[round(float(x * K), 5) for x in Jt[b]], bindWorldQuat=[round(float(x), 5) for x in Wrest[b]]))
# extras: weapon_r (child of hand_r) and sword_holder (child of pelvis) from sheathed Idle
SC = 0.01 * (Jt['pelvis'][1] * K) / (pos0['pelvis'][2] * 0.01)    # hip-height ratio * cm->m
SCALE_POS = SC
def extra(name, parent):
    p = pos0[name] * SCALE_POS; q = q_ue2three(rot0[name]); p3 = M @ p
    return dict(name=name, parent=BONES.index(parent), pos=[round(float(x), 5) for x in p3], quat=[round(float(x), 5) for x in q])
skeleton.append(extra('weapon_r', 'hand_r')); skeleton.append(extra('sword_holder', 'pelvis'))
meta = dict(nverts=len(V), ntris=len(F), qmin=[float(x) for x in qmin], span=float(span), off=off, skeleton=skeleton, posScale=SCALE_POS,
            parts=[dict(mat=p['mat'], color=p['color'], tris=p['tris']) for p in parts], height=HEIGHT_M, K=K)
mb = json.dumps(meta).encode()
raw = struct.pack('<I', len(mb)) + mb + blob.getvalue()
open(f'{OUT}/ronin.bin', 'wb').write(gzip.compress(raw, 9))
print('ronin.bin', os.path.getsize(f'{OUT}/ronin.bin'), 'bytes; scale', SCALE_POS)

# ------------------------------------------------------------------ textures (normal + ORM) 1024 jpeg
def tex(name): return Image.open(io.BytesIO(open(f'{WORK}/ronin_{name}.bin', 'rb').read())).convert('RGB')
nm = tex('Image_2').resize((1024, 1024), Image.LANCZOS)
ro = tex('Shader_Nodetree_Roughness_Green_separated').resize((512, 512), Image.LANCZOS).convert('L')
me = tex('Shader_Nodetree_Metallic_Blue_separated').resize((512, 512), Image.LANCZOS).convert('L')
orm = Image.merge('RGB', (Image.new('L', (512, 512), 255), ro, me))
nm.save(f'{OUT}/ronin_n.jpg', quality=82); orm.save(f'{OUT}/ronin_orm.jpg', quality=85)
print('textures', os.path.getsize(f'{OUT}/ronin_n.jpg'), os.path.getsize(f'{OUT}/ronin_orm.jpg'))

# ------------------------------------------------------------------ katana + sheath
kd = np.load(f'{WORK}/katana_raw.npz'); KP = kd['P']; KN = kd['N']; KU = kd['UV']; KT = kd['T']
n1 = 1760
def prep(sl, shift, isk):
    p = KP[sl] + shift; nn = KN[sl]; uv = KU[sl]
    t = KT[(KT[:, 0] >= sl.start if sl.start else True) & True] if False else None
    return p, nn, uv
# build per-object indexed meshes
objs = []
for name, lo, hi, shift in (('katana', 0, n1, np.zeros(3)), ('sheath', n1, len(KP), np.array([0, 1.4, 21.4]))):
    tri = KT[(KT[:, 0] >= lo) & (KT[:, 0] < hi)]
    p = KP[lo:hi] + shift
    # file coords -> weapon frame: X_w = z_f, Y_w = y_f, Z_w = -(x_f - gx); grip centre gx
    gx = 36.0
    ang = np.arctan2(-0.81, 0.58)  # swing-derived edge direction in weapon XY plane (see audit)
    rotk = np.array([[np.cos(ang - np.pi / 2), -np.sin(ang - np.pi / 2), 0], [np.sin(ang - np.pi / 2), np.cos(ang - np.pi / 2), 0], [0, 0, 1]])
    def tf(a, isdir=False):
        w = np.stack([a[:, 2], a[:, 1], -(a[:, 0] - (0 if isdir else gx))], 1)
        return w @ rotk.T
    pw = tf(p) * 0.01 * 1.0   # cm -> m
    nw = tf(KN[lo:hi], True)
    objs.append(dict(name=name, P=pw.astype(np.float32), N=nw.astype(np.float32), UV=KU[lo:hi].astype(np.float32), I=(tri - lo).astype(np.uint16)))
    print(name, 'verts', hi - lo, 'tris', len(tri), 'bbox', pw.min(0).round(3), pw.max(0).round(3))
kb = io.BytesIO(); kmeta = []
for o in objs:
    ent = dict(name=o['name'], nv=len(o['P']), nt=len(o['I']))
    for fld in ('P', 'N', 'UV', 'I'):
        a = np.ascontiguousarray(o[fld]); s0 = kb.tell(); kb.write(a.tobytes()); ent[fld] = s0
    kmeta.append(ent)
kmj = json.dumps(kmeta).encode()
open(f'{OUT}/katana.bin', 'wb').write(gzip.compress(struct.pack('<I', len(kmj)) + kmj + kb.getvalue(), 9))
for nm_, files in (('katana', 'Katana'), ('sheath', 'Katana Sheath')):
    base = '/tmp/repo/katana espadachin/Textures/'
    bc = Image.open(base + files + '_Base_color.png').convert('RGB').resize((512, 512), Image.LANCZOS)
    nr = Image.open(base + files + '_Normal_OpenGL.png').convert('RGB').resize((512, 512), Image.LANCZOS)
    rr = Image.open(base + files + '_Roughness.png').convert('L').resize((512, 512), Image.LANCZOS)
    mm = Image.open(base + files + '_Metallic.png').convert('L').resize((512, 512), Image.LANCZOS)
    bc.save(f'{OUT}/{nm_}_c.jpg', quality=84); nr.save(f'{OUT}/{nm_}_n.jpg', quality=82)
    Image.merge('RGB', (Image.new('L', (512, 512), 255), rr, mm)).save(f'{OUT}/{nm_}_orm.jpg', quality=85)
print('katana assets done', os.path.getsize(f'{OUT}/katana.bin'))
json.dump(dict(parts=[dict(color=p['color'], mat=p['mat'], tris=p['tris'], y=p['y'], x=p['x']) for p in parts], joints={b: [float(x) for x in J[b]] for b in BONES}),
          open('/tmp/work/charinfo.json', 'w'))
np.savez('/tmp/work/fit.npz', V=V, F=F, JI=JI, JW=JW, col=col)
