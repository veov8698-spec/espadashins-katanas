import struct, sys, zlib, collections

def read_fbx(path):
    d = open(path, 'rb').read()
    ver = struct.unpack_from('<I', d, 23)[0]
    p = 27
    wide = ver >= 7500
    def node(p):
        if wide:
            end, nprops, plen = struct.unpack_from('<QQQ', d, p); p += 24
        else:
            end, nprops, plen = struct.unpack_from('<III', d, p); p += 12
        nl = d[p]; p += 1
        if end == 0: return None, p
        name = d[p:p + nl].decode('latin1'); p += nl
        props = []
        pend = p + plen
        for _ in range(nprops):
            t = chr(d[p]); p += 1
            if t in 'YCFDIL':
                sz = {'Y': 2, 'C': 1, 'F': 4, 'D': 8, 'I': 4, 'L': 8}[t]
                fm = {'Y': '<h', 'C': '<?', 'F': '<f', 'D': '<d', 'I': '<i', 'L': '<q'}[t]
                props.append(struct.unpack_from(fm, d, p)[0]); p += sz
            elif t in 'fdilb':
                ln, enc, cl = struct.unpack_from('<III', d, p); p += 12
                esz = {'f': 4, 'd': 8, 'i': 4, 'l': 8, 'b': 1}[t]
                raw = d[p:p + cl]; p += cl
                props.append(('arr', t, ln, enc, raw))
            elif t in 'SR':
                ln = struct.unpack_from('<I', d, p)[0]; p += 4
                v = d[p:p + ln]; p += ln
                props.append(v.decode('latin1') if t == 'S' else v)
        p = pend
        kids = []
        while p < end:
            k, p = node(p)
            if k is None: break
            kids.append(k)
        p = end
        return (name, props, kids), p
    nodes = []
    while p < len(d) - 160:
        n, p2 = node(p)
        if n is None: break
        nodes.append(n); p = p2
    return ver, nodes

def arr(prop):
    _, t, ln, enc, raw = prop
    if enc == 1: raw = zlib.decompress(raw)
    fm = {'f': 'f', 'd': 'd', 'i': 'i', 'l': 'q', 'b': 'b'}[t]
    return struct.unpack('<%d%s' % (ln, fm), raw)

if __name__ == '__main__':
    ver, nodes = read_fbx(sys.argv[1])
    print('FBX version', ver)
    top = {n[0]: n for n in nodes}
    cnt = collections.Counter()
    objs = top['Objects']
    for k in objs[2]: cnt[k[0]] += 1
    print(dict(cnt))
    models = []
    for k in objs[2]:
        if k[0] == 'Model':
            nm = k[1][1].split('\x00')[0]; sub = k[1][2]
            props = {}
            for pk in k[2]:
                if pk[0] == 'Properties70':
                    for pp in pk[2]:
                        if pp[1][0] in ('Lcl Translation', 'Lcl Rotation', 'Lcl Scaling', 'PreRotation'):
                            props[pp[1][0]] = pp[1][4:7]
            models.append((nm, sub, props))
    print('models', len(models))
    for m in models: print(m)
    gs = top.get('GlobalSettings')
    if gs:
        for pp in gs[2][1][2] if len(gs[2]) > 1 else []:
            if pp[1][0] in ('UpAxis', 'FrontAxis', 'UnitScaleFactor', 'CoordAxis'): print(pp[1][:5])
    for k in objs[2]:
        if k[0] in ('AnimationStack', 'AnimationLayer'): print(k[0], k[1][1])
    for k in objs[2]:
        if k[0] == 'Geometry':
            for sub in k[2]:
                if sub[0] == 'Vertices': print('geometry', k[1][1].split('\x00')[0], 'verts', sub[1][0][2] // 3)
                if sub[0] == 'PolygonVertexIndex': print('  polyidx', sub[1][0][2])
    for k in objs[2]:
        if k[0] in ('Video', 'Texture'): print(k[0], k[1][1].split('\x00')[0], [s[0] for s in k[2]][:8])
