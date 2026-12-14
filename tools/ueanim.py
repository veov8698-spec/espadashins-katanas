"""UEFormat (.ueanim) reader - implements the h4lfheart/UEFormat spec (UEAnim, v<=10)."""
import struct, gzip

class R:
    def __init__(s, b): s.b = b; s.p = 0
    def i32(s): v = struct.unpack_from('<i', s.b, s.p)[0]; s.p += 4; return v
    def u8(s): v = s.b[s.p]; s.p += 1; return v
    def f32(s): v = struct.unpack_from('<f', s.b, s.p)[0]; s.p += 4; return v
    def fv(s, n): v = struct.unpack_from('<%df' % n, s.b, s.p); s.p += 4 * n; return v
    def str(s):
        n = s.i32(); v = s.b[s.p:s.p + n].decode('utf-8', 'replace'); s.p += n; return v

def read(path):
    raw = open(path, 'rb').read()
    r = R(raw)
    if raw[:8] != b'UEFORMAT': raise ValueError('bad magic')
    r.p = 8
    ident = r.str(); ver = r.u8(); name = r.str(); opath = r.str(); comp = r.u8()
    ctype = None
    if comp:
        ctype = r.str(); usz = r.i32(); csz = r.i32()
        data = raw[r.p:r.p + csz]
        if ctype.upper() == 'GZIP': data = gzip.decompress(data)
        elif ctype.upper() == 'ZSTD':
            import zstandard; data = zstandard.ZstdDecompressor().decompress(data, max_output_size=usz)
        else: raise ValueError('compression ' + ctype)
        r = R(data)
    out = dict(ident=ident, version=ver, name=name, path=opath, compression=ctype, tracks=[], curves=[], meta={})
    n = r.i32()
    for _ in range(n):
        an = r.str(); size = r.i32(); end = r.p + size
        if an == 'METADATA':
            m = out['meta']
            m['frames'] = r.i32(); m['fps'] = r.f32()
            if r.p < end:
                m['refpose'] = r.str(); m['additive'] = r.u8(); m['refposeType'] = r.u8(); m['refFrame'] = r.i32()
        elif an == 'TRACKS':
            cnt = r.i32()
            for _ in range(cnt):
                bn = r.str()
                pk = [(r.i32(), r.fv(3)) for _ in range(r.i32())]
                rk = [(r.i32(), r.fv(4)) for _ in range(r.i32())]
                sk = [(r.i32(), r.fv(3)) for _ in range(r.i32())]
                out['tracks'].append(dict(bone=bn, pos=pk, rot=rk, scl=sk))
        elif an == 'CURVES':
            cnt = r.i32()
            for _ in range(cnt):
                cn = r.str(); ks = [(r.i32(), r.f32()) for _ in range(r.i32())]
                out['curves'].append(dict(name=cn, keys=ks))
        r.p = end
    return out
