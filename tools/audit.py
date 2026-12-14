import os, sys, json, math, collections, re
sys.path.insert(0, os.path.dirname(__file__))
import ueanim

REPO = sys.argv[1]
OUT = sys.argv[2]

def qrot_yaw(q):
    x, y, z, w = q
    return math.degrees(math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)))

def bone_extent(track):
    ks = track['pos']
    if not ks: return 0.0
    a = ks[0][1]; b = ks[-1][1]
    return math.dist(a, b)

rows = []
bonesets = collections.defaultdict(list)
errors = []
for root, _, files in os.walk(REPO):
    if '.git' in root.split(os.sep): continue
    for f in files:
        if not f.endswith('.ueanim'): continue
        p = os.path.join(root, f)
        rel = os.path.relpath(p, REPO)
        try:
            a = ueanim.read(p)
        except Exception as e:
            errors.append((rel, str(e))); continue
        m = a['meta']
        fr = m.get('frames', 0); fps = m.get('fps', 30) or 30
        names = [t['bone'] for t in a['tracks']]
        lower = [n.lower() for n in names]
        sig = tuple(sorted(names))
        bonesets[sig].append(rel)
        tr = {t['bone'].lower(): t for t in a['tracks']}
        rootb = next((n for n in ('root', 'pelvis') if n in tr), None)
        rm = None
        if 'root' in tr and tr['root']['pos']:
            pk = tr['root']['pos']; rm = dict(dist=round(math.dist(pk[0][1], pk[-1][1]), 1),
                                              dx=round(pk[-1][1][0] - pk[0][1][0], 1), dy=round(pk[-1][1][1] - pk[0][1][1], 1),
                                              dz=round(pk[-1][1][2] - pk[0][1][2], 1), keys=len(pk))
        rootyaw = None
        if 'root' in tr and tr['root']['rot']:
            rk = tr['root']['rot']; rootyaw = round(qrot_yaw(rk[-1][1]) - qrot_yaw(rk[0][1]), 1)
        keycount = sum(len(t['pos']) + len(t['rot']) + len(t['scl']) for t in a['tracks'])
        ik = [n for n in names if n.startswith('ik_')]
        fingers = [n for n in lower if re.search(r'(thumb|index|middle|ring|pinky)', n)]
        weapon = [n for n in lower if re.search(r'(weapon|sword|katana|spear|prop)', n)]
        rows.append(dict(
            file=rel, name=a['name'], version=a['version'], frames=fr, fps=round(fps, 3), duration=round(fr / fps if fps else 0, 3),
            tracks=len(names), keys=keycount, additive=m.get('additive', 0), refposeType=m.get('refposeType', 0),
            curves=[c['name'] for c in a['curves']][:12], ncurves=len(a['curves']),
            rootmotion=rm, rootyaw=rootyaw, has_root='root' in tr, has_ik=len(ik), fingers=len(fingers), weapon_bones=weapon,
            bonesig=hash(sig) & 0xffffffff, size=os.path.getsize(p), compression=a['compression'],
        ))
json.dump(dict(rows=rows, errors=errors,
               skeletons=[dict(sig=hash(s) & 0xffffffff, count=len(v), nbones=len(s), bones=list(s), example=v[0]) for s, v in bonesets.items()]),
          open(OUT, 'w'))
print('parsed', len(rows), 'errors', len(errors), 'distinct skeletons(track sets)', len(bonesets))
