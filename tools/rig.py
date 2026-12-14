"""Rig helpers: quaternion math (x,y,z,w), UE Mannequin core hierarchy, forward kinematics."""
import numpy as np

def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return np.array([aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx,
                     aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz])
def qconj(a): return np.array([-a[0], -a[1], -a[2], a[3]])
def qnorm(a): return a / (np.linalg.norm(a) or 1)
def qrot(q, v):
    qv = np.array(q[:3]); w = q[3]
    t = 2 * np.cross(qv, v)
    return v + w * t + np.cross(qv, t)
def qarc(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    d = float(np.dot(a, b))
    if d > 0.999999: return np.array([0, 0, 0, 1.0])
    if d < -0.999999:
        ax = np.cross(a, [1, 0, 0]);
        if np.linalg.norm(ax) < 1e-3: ax = np.cross(a, [0, 1, 0])
        ax /= np.linalg.norm(ax); return np.array([*ax, 0.0])
    c = np.cross(a, b); return qnorm(np.array([c[0], c[1], c[2], 1 + d]))
def qslerp(a, b, t):
    d = float(np.dot(a, b))
    if d < 0: b = -b; d = -d
    if d > 0.9995: return qnorm(a + (b - a) * t)
    th = np.arccos(d); s = np.sin(th)
    return (a * np.sin((1 - t) * th) + b * np.sin(t * th)) / s
def qmat(q):
    x, y, z, w = q
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])

# basis change source (left-handed: X left, Y fwd, Z up) -> three.js (X left, Y up, Z fwd; right-handed)
M = np.array([[1, 0, 0], [0, 0, 1], [0, 1, 0]], float)   # det = -1 (reflection); measured: src fwd=+Y, left=+X, up=+Z
def v_ue2three(v): return M @ np.asarray(v, float)
def q_ue2three(q):
    # rotation conjugated by a reflection: axis -> det(M)*M*axis
    q = np.asarray(q, float); v = -(M @ q[:3]); return np.array([v[0], v[1], v[2], q[3]])

# Core hierarchy (target skeleton). parent names
SIDE = ['l', 'r']
PARENT = {'root': None, 'pelvis': 'root', 'spine_01': 'pelvis', 'spine_02': 'spine_01', 'spine_03': 'spine_02',
          'neck_01': 'spine_03', 'head': 'neck_01'}
for s in SIDE:
    PARENT[f'clavicle_{s}'] = 'spine_03'; PARENT[f'upperarm_{s}'] = f'clavicle_{s}'; PARENT[f'lowerarm_{s}'] = f'upperarm_{s}'
    PARENT[f'hand_{s}'] = f'lowerarm_{s}'
    for f in ['thumb', 'index', 'middle', 'ring', 'pinky']:
        PARENT[f'{f}_01_{s}'] = f'hand_{s}'; PARENT[f'{f}_02_{s}'] = f'{f}_01_{s}'; PARENT[f'{f}_03_{s}'] = f'{f}_02_{s}'
    PARENT[f'thigh_{s}'] = 'pelvis'; PARENT[f'calf_{s}'] = f'thigh_{s}'; PARENT[f'foot_{s}'] = f'calf_{s}'; PARENT[f'ball_{s}'] = f'foot_{s}'
BONES = list(PARENT.keys())   # parents always precede children (dict insertion order)
CHILD = {}  # main child used for bone direction
for b, p in PARENT.items():
    if p and p not in CHILD: CHILD[p] = b
CHILD['hand_l'] = 'middle_01_l'; CHILD['hand_r'] = 'middle_01_r'
CHILD['spine_03'] = 'neck_01'; CHILD['pelvis'] = 'spine_01'; CHILD['root'] = 'pelvis'
CHILD['upperarm_l'] = 'lowerarm_l'; CHILD['upperarm_r'] = 'lowerarm_r'
CHILD['thigh_l'] = 'calf_l'; CHILD['thigh_r'] = 'calf_r'

def fk_world(rot, pos, bones=BONES):
    """rot/pos dict bone->(q, p) local. Returns world (q,p) dict."""
    W = {}
    for b in bones:
        if b not in rot: continue
        p = PARENT[b]
        if p is None or p not in W: W[b] = (rot[b], np.asarray(pos.get(b, [0, 0, 0]), float)); continue
        pq, pp = W[p]
        W[b] = (qnorm(qmul(pq, rot[b])), pp + qrot(pq, np.asarray(pos.get(b, [0, 0, 0]), float)))
    return W
