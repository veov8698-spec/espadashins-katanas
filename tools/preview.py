"""Software skinning preview: poses the ronin with retargeted clips (same math as runtime) and renders front/side views."""
import sys, os, json, gzip, struct
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from rig import *
from PIL import Image, ImageDraw

def load(path):
    raw = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', raw[:4])[0]
    return json.loads(raw[4:4 + n]), raw[4 + n:]
cm, cb = load('src/assets/ronin.bin'); am, ab = load('src/assets/anims.bin')
sk = cm['skeleton']; nb = len(sk)
def arr(off, dt, cnt):
    return np.frombuffer(cb, dtype=dt, count=cnt, offset=off[0])
nv = cm['nverts']
pos16 = arr(cm['off']['pos'], np.uint16, nv * 3).reshape(-1, 3).astype(np.float64)
V = pos16 / 65535 * cm['span'] + np.array(cm['qmin'])
JI = arr(cm['off']['ji'], np.uint8, nv * 4).reshape(-1, 4); JW = arr(cm['off']['jw'], np.uint8, nv * 4).reshape(-1, 4) / 255.0
col = arr(cm['off']['col'], np.uint8, nv * 3).reshape(-1, 3)
def mat(q, p):
    m = np.eye(4); m[:3, :3] = qmat(q); m[:3, 3] = p; return m
bindInv = []
for i, s in enumerate(sk):
    if 'bindWorldPos' in s: bindInv.append(np.linalg.inv(mat(s['bindWorldQuat'], s['bindWorldPos'])))
    else: bindInv.append(np.eye(4))

def pose(clip, frame):
    e = am['clips'][clip]; names = am['rig']
    loc = []
    for i, s in enumerate(sk):
        o, cnt = e['bones'][s['name']]
        q = np.frombuffer(ab, np.int16, count=cnt * 4, offset=o).reshape(-1, 4) / 32767.0
        q = q[min(frame, cnt - 1)]
        p = np.array(s['pos'], float)
        if s['name'] == 'pelvis': p = np.frombuffer(ab, np.float32, count=e['n'] * 3, offset=e['pel']).reshape(-1, 3)[frame].astype(float)
        if s['name'] == 'weapon_r' and 'wp' in e:
            o2, c2 = e['wp']; p = np.frombuffer(ab, np.float32, count=c2 * 3, offset=o2).reshape(-1, 3)[min(frame, c2 - 1)].astype(float)
        loc.append(mat(qnorm(q), p))
    W = []
    for i, s in enumerate(sk): W.append(loc[i] if s['parent'] < 0 else W[s['parent']] @ loc[i])
    return W
def bind_pose():
    W = []
    for i, s in enumerate(sk): W.append(np.linalg.inv(bindInv[i]) if 'bindWorldPos' in s else np.eye(4))
    return W
def skin(W):
    Vh = np.c_[V, np.ones(len(V))]
    out = np.zeros((len(V), 3))
    SM = np.stack([W[i] @ bindInv[i] for i in range(nb)])   # nb,4,4
    for k in range(4):
        m = SM[JI[:, k]]; out += JW[:, k:k+1] * np.einsum('nij,nj->ni', m, Vh)[:, :3]
    return out
def render(P, W=None, size=(300, 400), view='front', center=None, scale=None):
    img = Image.new('RGB', size, (30, 32, 38)); d = ImageDraw.Draw(img)
    if view == 'front': sx, sy, dz = P[:, 0], P[:, 1], P[:, 2]
    else: sx, sy, dz = -P[:, 2], P[:, 1], -P[:, 0]
    cx = center if center is not None else 0.0
    sc = scale or 1.0
    order = np.argsort(dz)
    px = size[0] / 2 + (sx - cx) * sc; py = size[1] - 20 - sy * sc
    c = col[order]
    for i, k in enumerate(order):
        d.point((px[k], py[k]), fill=tuple(int(x) for x in c[i]))
        d.point((px[k] + 1, py[k]), fill=tuple(int(x) for x in c[i])); d.point((px[k], py[k] + 1), fill=tuple(int(x) for x in c[i]))
    if W is not None:
        for i, s in enumerate(sk):
            if s['parent'] >= 0:
                a = W[s['parent']][:3, 3]; b = W[i][:3, 3]
                if view == 'front': A = (a[0], a[1]); B = (b[0], b[1])
                else: A = (-a[2], a[1]); B = (-b[2], b[1])
                d.line([(size[0] / 2 + (A[0] - cx) * sc, size[1] - 20 - A[1] * sc), (size[0] / 2 + (B[0] - cx) * sc, size[1] - 20 - B[1] * sc)], fill=(255, 80, 60), width=1)
    return img

if __name__ == '__main__':
    shots = [('bind', 0)] + [tuple(a.split(':')) for a in sys.argv[2:]]
    tiles = []
    for name, fr in shots:
        if name == 'bind': W = bind_pose()
        else: W = pose(name, int(fr))
        P = skin(W)
        sc = 190
        tiles.append(render(P, W, view='front', scale=sc, center=P[:, 0].mean() if name != 'bind' else 0))
        tiles.append(render(P, W, view='side', scale=sc, center=P[:, 2].mean() * -1 if name != 'bind' else 0))
    cols = 4; rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new('RGB', (300 * cols, 400 * rows))
    for i, t in enumerate(tiles): sheet.paste(t, ((i % cols) * 300, (i // cols) * 400))
    sheet.save(sys.argv[1]); print('saved', sheet.size)
