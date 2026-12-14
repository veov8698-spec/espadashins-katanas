"""QA numerico das animacoes retargetadas no rig do ronin: flutuacao, penetracao no chao, foot-sliding, loop seam, root motion."""
import sys, json, numpy as np
sys.path.insert(0, 'tools')
import preview as P
from rig import qmat
sk = P.sk; names = [s['name'] for s in sk]; idx = {n: i for i, n in enumerate(names)}
am = P.am['clips']
res = {}
def ankles(clip, frame):
    W = P.pose(clip, frame)
    return {s: W[idx['foot_' + s]][:3, 3].copy() for s in 'lr'}, {s: W[idx['ball_' + s]][:3, 3].copy() for s in 'lr'}, W[idx['pelvis']][:3, 3].copy()
for cid, e in am.items():
    n = e['n']; dt = e['dt']
    A = [ankles(cid, i) for i in range(n)]
    fy = np.array([[a[0]['l'][1], a[0]['r'][1]] for a in A]); by = np.array([[a[1]['l'][1], a[1]['r'][1]] for a in A])
    pel = np.array([a[2] for a in A])
    r = dict(minAnkleY=float(fy.min()), minBallY=float(by.min()), maxAnkleY=float(fy.max()), pelvisY=[float(pel[:, 1].min()), float(pel[:, 1].max())])
    # loop seam: pose difference first vs last (max joint distance)
    W0 = P.pose(cid, 0); W1 = P.pose(cid, n - 1)
    r['seam'] = float(max(np.linalg.norm(W0[i][:3, 3] - W1[i][:3, 3]) for i in range(len(sk))))
    # stance-foot slide for in-place locomotion (foot nearly on ground)
    if e.get('loop') and e['sub'] in ('caminhada', 'caminhada_combate', 'movimento_tras', 'movimento_lateral', 'corrida', 'corrida_combate', 'corrida_rapida'):
        v = []
        for k in range(1, n):
            for si, s in enumerate('lr'):
                if min(A[k][1][s][1], A[k - 1][1][s][1]) < 0.07 + by.min():   # ball near ground
                    d = (A[k][0][s] - A[k - 1][0][s]) * np.array([1, 0, 1]) / dt
                    v.append(d)
        v = np.array(v)
        if len(v):
            m = -v.mean(0)   # in-place clip: stance foot moves opposite to travel
            r['travelVel'] = [float(m[0]), float(m[2])]; r['travelSpeed'] = float(np.linalg.norm(m))
            r['slideRes'] = float(np.linalg.norm(v - v.mean(0), axis=1).mean())
    res[cid] = r
ground = float(np.median([res[c]['minAnkleY'] for c in ('idle', 'idle_combat', 'walk_combat_f', 'run_combat')]))
out = dict(clips=res, groundAnkleY=ground)
json.dump(out, open('src/data/qa.json', 'w'), indent=1)
print('ankle height median(min) %.3f' % ground)
for c, r in res.items():
    flag = ''
    if r['minBallY'] < -0.03: flag += ' PENETRA'
    if 'travelSpeed' in r: flag += f" speed={r['travelSpeed']:.2f} vec={np.round(r['travelVel'],2)} slideRes={r['slideRes']:.2f}"
    print(f"{c:14s} ankleY[{r['minAnkleY']:.2f},{r['maxAnkleY']:.2f}] ballMin={r['minBallY']:.2f} seam={r['seam']:.3f}{flag}")
