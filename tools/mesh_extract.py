"""Extract merged triangle mesh (+UV, normals, embedded textures) from binary FBX. Output: npz + textures."""
import sys, os, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from fbxinfo import read_fbx, arr

def euler_xyz(rx, ry, rz):
    rx, ry, rz = np.radians([rx, ry, rz])
    cx, sx, cy, sy, cz, sz = np.cos(rx), np.sin(rx), np.cos(ry), np.sin(ry), np.cos(rz), np.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]); Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Rz @ Ry @ Rx  # FBX eulerXYZ order

def extract(path, outdir, prefix):
    os.makedirs(outdir, exist_ok=True)
    ver, nodes = read_fbx(path)
    top = {n[0]: n for n in nodes}
    objs = top['Objects'][2]
    conns = top['Connections'][2]
    geoms = {}; models = {}
    for k in objs:
        if k[0] == 'Geometry': geoms[k[1][0]] = k
        if k[0] == 'Model': models[k[1][0]] = k
    # model -> geometry
    m2g = {}; m2mat = {}
    for c in conns:
        t, a, b = c[1][0], c[1][1], c[1][2]
        if t == 'OO' and a in geoms and b in models: m2g[b] = a
    allc = []; allv = []; allt = []; alln = []; alluv = []; off = 0; names = []
    for mid, gid in m2g.items():
        m = models[mid]; g = geoms[gid]
        T = np.zeros(3); R = np.zeros(3); S = np.ones(3)
        for pk in m[2]:
            if pk[0] == 'Properties70':
                for pp in pk[2]:
                    n = pp[1][0]
                    if n == 'Lcl Translation': T = np.array(pp[1][4:7], float)
                    if n == 'Lcl Rotation': R = np.array(pp[1][4:7], float)
                    if n == 'Lcl Scaling': S = np.array(pp[1][4:7], float)
        Rm = euler_xyz(*R)
        d = {s[0]: s for s in g[2]}
        V = np.array(arr(d['Vertices'][1][0]), float).reshape(-1, 3)
        PI = np.array(arr(d['PolygonVertexIndex'][1][0]), int)
        # triangulate (fan)
        ends = np.where(PI < 0)[0]; start = 0; tris = []; tri_pv = []  # polygon-vertex idx for attributes
        for e in ends:
            n = e - start + 1
            for i in range(1, n - 1): tris.append((start, start + i, start + i + 1))
            start = e + 1
        tris = np.array(tris)  # indexes into polygon-vertex array
        vidx = np.where(PI < 0, -PI - 1, PI)
        # attributes by polygon-vertex
        N = None; UV = None; C = None
        for ls in g[2]:
            if ls[0] == 'LayerElementNormal':
                dd = {s[0]: s for s in ls[2]}
                nn = np.array(arr(dd['Normals'][1][0]), float).reshape(-1, 3)
                mapping = dd['MappingInformationType'][1][0]
                if mapping == 'ByPolygonVertex':
                    if 'NormalsIndex' in dd: nn = nn[np.array(arr(dd['NormalsIndex'][1][0]))]
                    N = nn
                elif mapping == 'ByVertice' or mapping == 'ByVertex': N = nn[vidx]
            if ls[0] == 'LayerElementColor':
                dd = {s2[0]: s2 for s2 in ls[2]}
                cc = np.array(arr(dd['Colors'][1][0]), float).reshape(-1, 4)
                C = cc[np.array(arr(dd['ColorIndex'][1][0]))] if 'ColorIndex' in dd else cc
            if ls[0] == 'LayerElementUV' and UV is None:
                dd = {s[0]: s for s in ls[2]}
                uu = np.array(arr(dd['UV'][1][0]), float).reshape(-1, 2)
                idx = np.array(arr(dd['UVIndex'][1][0])) if 'UVIndex' in dd else None
                UV = uu[idx] if idx is not None else uu
        pv_pos = V[vidx] * S
        pv_pos = pv_pos @ Rm.T + T
        if N is None: N = np.zeros_like(pv_pos) + [0, 1, 0]
        N = (N @ Rm.T)
        if UV is None: UV = np.zeros((len(vidx), 2))
        allc.append(C if C is not None else np.ones((len(vidx), 4))); allv.append(pv_pos); alln.append(N); alluv.append(UV)
        allt.append(tris + off); off += len(vidx)
        names.append(m[1][1].split('\x00')[0])
    P = np.concatenate(allv); Nn = np.concatenate(alln); UVs = np.concatenate(alluv); Tr = np.concatenate(allt); Cc = np.concatenate(allc)
    np.savez_compressed(os.path.join(outdir, prefix + '_raw.npz'), P=P, N=Nn, UV=UVs, T=Tr, C=Cc)
    print(prefix, 'polyverts', len(P), 'tris', len(Tr), 'bbox', P.min(0), P.max(0))
    # textures
    for k in objs:
        if k[0] == 'Video':
            nm = k[1][1].split('\x00')[0].replace(' ', '_')
            for s in k[2]:
                if s[0] == 'Content' and s[1] and isinstance(s[1][0], (bytes, bytearray)):
                    fn = os.path.join(outdir, prefix + '_' + nm + '.bin'); open(fn, 'wb').write(s[1][0]); print('tex', fn, len(s[1][0]))
    # texture -> video connection types
    tex = {}
    for k in objs:
        if k[0] == 'Texture': tex[k[1][0]] = k[1][1].split('\x00')[0]
    vid = {k[1][0]: k[1][1].split('\x00')[0] for k in objs if k[0] == 'Video'}
    for c in conns:
        if c[1][0] == 'OO' and c[1][1] in vid and c[1][2] in tex: print('video', vid[c[1][1]], '->', tex[c[1][2]])
        if c[1][0] == 'OP' and c[1][1] in tex: print('texture', tex[c[1][1]], '->', c[1][3] if len(c[1]) > 3 else '')

if __name__ == '__main__':
    extract(sys.argv[1], sys.argv[2], sys.argv[3])
