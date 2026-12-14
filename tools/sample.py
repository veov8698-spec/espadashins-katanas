import numpy as np, sys, os
sys.path.insert(0, os.path.dirname(__file__))
import ueanim
from rig import *
def track_at(keys, f, kind):
    if not keys: return None
    fr = [k[0] for k in keys]
    if f <= fr[0]: return np.array(keys[0][1])
    if f >= fr[-1]: return np.array(keys[-1][1])
    import bisect
    i = bisect.bisect_right(fr, f) - 1
    a, b = keys[i], keys[i+1]; t = (f - a[0]) / (b[0] - a[0])
    if kind == 'q': return qslerp(np.array(a[1]), np.array(b[1]), t)
    return np.array(a[1]) * (1 - t) + np.array(b[1]) * t
def pose_at(anim, f):
    rot = {}; pos = {}
    for t in anim['tracks']:
        q = track_at(t['rot'], f, 'q'); p = track_at(t['pos'], f, 'v')
        if q is not None: rot[t['bone']] = qnorm(q)
        if p is not None: pos[t['bone']] = p
    return rot, pos
