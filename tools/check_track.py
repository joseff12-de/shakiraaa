#!/usr/bin/env python3
"""Top-down schematic + layout lint for a TrackDef.

  python3 tools/check_track.py <id> [--json path] [--out png] [--no-png]

Writes art/tmp/<id>_plan.png and prints checks (ERR = must fix, WARN = look at it). Exit code 1 if any ERR.
Transforms match the game:  world = pos + qY(rotY) * qEulerXYZ(rot) * scale * v   (rotY is applied AFTER rot).
Footprints come from the real GLB vertices, so lying/tilted props are exact; the solid outline is the part below y=0.7 (what a
car can hit, used for the checks), the faint dashed one is the full silhouette (lamp arms, vase bellies...). `base y` = lowest vertex: should be ~0
(or the top of whatever the prop stands on).
"""
import json, math, os, struct, subprocess, sys
from array import array
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROPS = os.path.join(ROOT, 'public/assets/props')

# ---------- math ----------
def rot_matrix(rot, rotY):
    x, y, z = [math.radians(a) for a in (rot or (0, 0, 0))]
    cx, sx, cy, sy, cz, sz = math.cos(x), math.sin(x), math.cos(y), math.sin(y), math.cos(z), math.sin(z)
    X = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]]; Y = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]; Z = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]
    a = math.radians(rotY or 0); c, s = math.cos(a), math.sin(a)
    Q = [[c, 0, s], [0, 1, 0], [-s, 0, c]]
    mul = lambda A, B: [[sum(A[i][k] * B[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
    return mul(Q, mul(X, mul(Y, Z)))          # three.js Euler 'XYZ' = Rx*Ry*Rz

def hull2d(pts):
    pts = sorted(set((round(x, 4), round(y, 4)) for x, y in pts))
    if len(pts) < 3: return pts
    def half(ps):
        h = []
        for p in ps:
            while len(h) > 1 and (h[-1][0]-h[-2][0])*(p[1]-h[-2][1]) - (h[-1][1]-h[-2][1])*(p[0]-h[-2][0]) <= 0: h.pop()
            h.append(p)
        return h[:-1]
    return half(pts) + half(pts[::-1])

def seg_dist(p, a, b):
    dx, dz = b[0]-a[0], b[1]-a[1]; L = dx*dx+dz*dz
    t = 0 if L == 0 else max(0, min(1, ((p[0]-a[0])*dx+(p[1]-a[1])*dz)/L))
    return math.hypot(p[0]-a[0]-t*dx, p[1]-a[1]-t*dz)

def inside(p, poly):
    r = False
    for i in range(len(poly)):
        a, b = poly[i-1], poly[i]
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]: r = not r
    return r

def poly_pen(A, B):
    """SAT: penetration depth (>0 overlapping, <0 = separation lower bound)."""
    best = 1e9
    for P in (A, B):
        for i in range(len(P)):
            a, b = P[i-1], P[i]; nx, ny = b[1]-a[1], a[0]-b[0]; l = math.hypot(nx, ny)
            if l < 1e-6: continue
            nx /= l; ny /= l
            pa = [p[0]*nx+p[1]*ny for p in A]; pb = [p[0]*nx+p[1]*ny for p in B]
            best = min(best, max(pa)-min(pb), max(pb)-min(pa))
    return best

def catmull(points, n=1200):
    """three.js CatmullRomCurve3(points, closed=true, 'centripetal').getPoint(t), t = i/n."""
    L = len(points); out = []
    def nonuni(x0, x1, x2, x3, d0, d1, d2):
        t1 = ((x1-x0)/d0 - (x2-x0)/(d0+d1) + (x2-x1)/d1) * d1
        t2 = ((x2-x1)/d1 - (x3-x1)/(d1+d2) + (x3-x2)/d2) * d1
        return x1, t1, -3*x1+3*x2-2*t1-t2, 2*x1-2*x2+t1+t2
    for i in range(n):
        p = L*i/n; k = int(p); w = p-k
        P = [points[(k-1) % L], points[k % L], points[(k+1) % L], points[(k+2) % L]]
        d = [((P[j][0]-P[j+1][0])**2+(P[j][1]-P[j+1][1])**2)**0.25 for j in range(3)]
        if d[1] < 1e-4: d[1] = 1.0
        if d[0] < 1e-4: d[0] = d[1]
        if d[2] < 1e-4: d[2] = d[1]
        r = []
        for a in (0, 1):
            c = nonuni(P[0][a], P[1][a], P[2][a], P[3][a], *d); r.append(c[0]+c[1]*w+c[2]*w*w+c[3]*w*w*w)
        out.append(tuple(r))
    return out

def resample(pts, step=0.05):
    P = pts+[pts[0]]; acc = [0.0]
    for a, b in zip(P, P[1:]): acc.append(acc[-1]+math.hypot(b[0]-a[0], b[1]-a[1]))
    L = acc[-1]; n = max(16, round(L/step)); out = []; k = 0
    for i in range(n):
        s = L*i/n
        while acc[k+1] < s: k += 1
        t = (s-acc[k])/((acc[k+1]-acc[k]) or 1); out.append((P[k][0]+(P[k+1][0]-P[k][0])*t, P[k][1]+(P[k+1][1]-P[k][1])*t))
    return out, L

# ---------- glb ----------
_cache = {}
def glb_verts(asset):
    if asset in _cache: return _cache[asset]
    b = open(os.path.join(PROPS, asset+'.glb'), 'rb').read(); jl = struct.unpack_from('<I', b, 12)[0]
    j = json.loads(b[20:20+jl]); base = 20+jl+8; V = []
    def walk(i, M):
        nd = j['nodes'][i]
        if 'matrix' in nd:
            m = nd['matrix']; N = [[m[c*4+r] for c in range(4)] for r in range(4)]
        else:
            x, y, z, w = nd.get('rotation', (0, 0, 0, 1)); s = nd.get('scale', (1, 1, 1)); t = nd.get('translation', (0, 0, 0))
            R = [[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]]
            N = [[R[r][c]*s[c] for c in range(3)]+[t[r]] for r in range(3)]+[[0, 0, 0, 1]]
        W = [[sum(M[r][k]*N[k][c] for k in range(4)) for c in range(4)] for r in range(4)]
        if 'mesh' in nd:
            for p in j['meshes'][nd['mesh']]['primitives']:
                a = j['accessors'][p['attributes']['POSITION']]; bv = j['bufferViews'][a['bufferView']]
                off = base+bv.get('byteOffset', 0)+a.get('byteOffset', 0); st = bv.get('byteStride', 12)
                sk = max(1, a['count']//5000)
                for q in range(0, a['count'], sk):
                    v = struct.unpack_from('<3f', b, off+q*st); V.append(tuple(W[r][0]*v[0]+W[r][1]*v[1]+W[r][2]*v[2]+W[r][3] for r in range(3)))
        for c in nd.get('children', []): walk(c, W)
    I = [[1 if r == c else 0 for c in range(4)] for r in range(4)]
    for r in j['scenes'][j.get('scene', 0)]['nodes']: walk(r, I)
    _cache[asset] = V
    return V

def footprint(p):
    """-> (low hull: what a car can touch, y < 0.7), min y, max y, full hull"""
    R = rot_matrix(p.get('rot'), p.get('rotY')); s = p.get('scale') or 1; o = p['pos']; xz = []; low = []; lo = 1e9; hi = -1e9
    for v in glb_verts(p['asset']):
        w = [sum(R[r][c]*v[c] for c in range(3))*s+o[r] for r in range(3)]
        xz.append((w[0], w[2])); low += [(w[0], w[2])] if w[1] < 0.7 else []; lo = min(lo, w[1]); hi = max(hi, w[1])
    full = hull2d(xz); low = hull2d(low)
    return (low if len(low) > 2 else full), lo, hi, full

def rect(pos, rotY, w, l):
    a = math.radians(rotY); f = (math.sin(a), math.cos(a)); r = (f[1], -f[0])
    return [(pos[0]+r[0]*w/2*i+f[0]*l/2*k, pos[1]+r[1]*w/2*i+f[1]*l/2*k) for i, k in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

# ---------- main ----------
def main():
    av = sys.argv[1:]; opt = {}; pos = []
    while av:
        a = av.pop(0)
        if a in ('--json', '--out'): opt[a] = av.pop(0)
        elif a == '--no-png': opt[a] = 1
        else: pos.append(a)
    tid = pos[0] if pos else 'track'
    path = opt.get('--json') or os.path.join(ROOT, 'src/data/tracks', tid+'.json')
    T = json.load(open(path)); man = json.load(open(os.path.join(PROPS, 'manifest.json')))
    errs = []; warns = []; E = errs.append; W = warns.append
    tw, td = T['table']['w'], T['table']['d']; rw = T['road']['width']; hw = rw/2; pts = [tuple(p) for p in T['road']['points']]
    C, L = resample(catmull(pts)); n = len(C); ds = L/n
    print(f"== {tid}: table {tw}x{td}  road w {rw}  lap {L:.1f} u  (~{L/4.6:.0f}-{L/4.0:.0f} s at 4.0-4.6 u/s avg)")
    if not 85 <= L <= 135: W(f"lap length {L:.1f} u — target 20-28 s means roughly 90-125 u")
    # curvature over a +-0.25u window
    k = max(1, round(0.25/ds)); R = []
    for i in range(n):
        a, b, c = C[i-k], C[i], C[(i+k) % n]
        A = (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]); la = math.hypot(b[0]-a[0], b[1]-a[1]); lb = math.hypot(c[0]-b[0], c[1]-b[1]); lc = math.hypot(c[0]-a[0], c[1]-a[1])
        R.append(1e9 if abs(A) < 1e-9 else la*lb*lc/(2*abs(A)))
    mi = min(range(n), key=lambda i: R[i]); print(f"   min radius {R[mi]:.2f} u at ({C[mi][0]:.1f},{C[mi][1]:.1f}) s={mi*ds:.1f}")
    i = 0
    while i < n:
        if R[i] < 1.1:
            j = i
            while j < n and R[j] < 1.1: j += 1
            m = min(range(i, j), key=lambda q: R[q]); E(f"radius {R[m]:.2f} < 1.1 u at ({C[m][0]:.1f},{C[m][1]:.1f}) s={m*ds:.1f}"); i = j
        else: i += 1
    # edge
    e = min(range(n), key=lambda i: min(tw/2-abs(C[i][0]), td/2-abs(C[i][1]))); ed = min(tw/2-abs(C[e][0]), td/2-abs(C[e][1]))-hw
    print(f"   road edge to table edge: min {ed:.2f} u at ({C[e][0]:.1f},{C[e][1]:.1f})")
    if ed < 0.35: E(f"road only {ed:.2f} u from the table edge at ({C[e][0]:.1f},{C[e][1]:.1f}) (need >= 0.35)")
    # self distance
    st = max(1, round(0.15/ds)); best = (1e9, 0, 0)
    for i in range(0, n, st):
        for j in range(i+st, n, st):
            s = abs(i-j)*ds; s = min(s, L-s)
            d = math.hypot(C[i][0]-C[j][0], C[i][1]-C[j][1])
            if s > max(rw*1.6, d*1.6) and d < best[0]: best = (d, i, j)
    if best[0] < 1e8:
        gap = best[0]-rw; i, j = best[1], best[2]
        print(f"   closest non-adjacent stretches: gap between road edges {gap:.2f} u at ({C[i][0]:.1f},{C[i][1]:.1f}) / ({C[j][0]:.1f},{C[j][1]:.1f})")
        if gap < 0: E(f"road overlaps itself ({gap:.2f} u) at ({C[i][0]:.1f},{C[i][1]:.1f}) — no bridges, stretches must not cross")
        elif gap < 0.2: W(f"road stretches only {gap:.2f} u apart at ({C[i][0]:.1f},{C[i][1]:.1f})")
    # straight before the grid
    g = [R[-q] for q in range(1, round(3.5/ds))]
    if min(g) < 2.5: W(f"grid zone (3.5 u before points[0]) has radius {min(g):.2f} — keep it straight-ish for the start line-up")
    # props
    def road_dist(poly):
        d = 1e9; at = None
        for i in range(0, n, 2):
            c = C[i]
            if inside(c, poly): return -hw, c
            for q in range(len(poly)):
                x = seg_dist(c, poly[q-1], poly[q])
                if x < d: d = x; at = c
        return d-hw, at
    items = []; FULL = {}
    print('   props:')
    for i, p in enumerate(T['props']):
        if p['asset'] not in man: E(f"props[{i}] unknown asset '{p['asset']}'"); continue
        H, lo, hi, full = footprint(p); FULL[i] = full; col = p.get('collider', 'hull') != 'none'; d, at = road_dist(H); items.append((i, p, H, lo, hi, col, d))
        cx = sum(h[0] for h in H)/len(H); cz = sum(h[1] for h in H)/len(H); tag = ''
        ov = max(max(abs(h[0])-tw/2 for h in H), max(abs(h[1])-td/2 for h in H))
        if col and lo < 0.6:
            if d < 0: E(f"props[{i}] {p['asset']} intrudes {-d:.2f} u into the road near ({at[0]:.1f},{at[1]:.1f})"); tag = ' <-- ON ROAD'
            elif d < 0.12: E(f"props[{i}] {p['asset']} only {d:.2f} u from the road near ({at[0]:.1f},{at[1]:.1f}) (need >= 0.12)"); tag = ' <-- too close'
        elif d < 0 and hi > 0.08 and lo < 0.6: W(f"props[{i}] {p['asset']} (collider none) stands {hi:.2f} u tall on the road — cars will clip through it")
        big = max(max(h[0] for h in full)-min(h[0] for h in full), max(h[1] for h in full)-min(h[1] for h in full), hi-lo)
        if big > 12: W(f"props[{i}] {p['asset']} is {big:.0f} u big — set `scale` (e.g. {4/big*(p.get('scale') or 1):.3f} for a 4 u object)")
        if lo < -0.03 and not (ov > 0): W(f"props[{i}] {p['asset']} sinks into the table: lowest vertex y={lo:.2f} -> raise pos.y by {-lo:.2f}")
        if ov > 0 and -0.05 < lo < 0.6 and ov > 0.35*max(h[0]-g[0] for h in H for g in H): W(f"props[{i}] {p['asset']} hangs {ov:.2f} u over the table edge")
        print(f"     [{i:2}] {p['asset']:<40} c=({cx:6.2f},{cz:6.2f}) y {lo:5.2f}..{hi:5.2f}  road gap {d:5.2f}{'' if col else '  (no collider)'}{tag}")
    for a in range(len(items)):
        for b in range(a+1, len(items)):
            A, B = items[a], items[b]
            if min(A[4], B[4])-max(A[3], B[3]) < 0.03: continue
            low = A[3] < .6 and B[3] < .6; pen = poly_pen(A[2] if low else FULL[A[0]], B[2] if low else FULL[B[0]])
            if pen > 0.02: W(f"props[{A[0]}] {A[1]['asset']} and props[{B[0]}] {B[1]['asset']} footprints overlap by {pen:.2f} u (convex hulls, same height range — fine if intended)")
    for i, p, H, lo, hi, col, d in items:
        if lo > 0.03 and lo < 6:
            sup = [q for q in items if q[0] != i and abs(q[4]-lo) < 0.12 and poly_pen(FULL[i], FULL[q[0]]) > 0]
            if not sup: W(f"props[{i}] {p['asset']} floats: lowest vertex y={lo:.2f} with nothing of that height under it -> lower pos.y by {lo:.2f}?")
    dyn = []
    for i, p in enumerate(T.get('dynamics', [])):
        if p['asset'] not in man: E(f"dynamics[{i}] unknown asset '{p['asset']}'"); continue
        H, lo, hi, _ = footprint(p); dyn.append((p, H))
        if abs(p['pos'][0]) > tw/2 or abs(p['pos'][2]) > td/2: E(f"dynamics[{i}] {p['asset']} is off the table")
        for q in items:
            if q[5] and min(hi, q[4])-max(lo, q[3]) > 0.03 and poly_pen(H, q[2]) > 0.02: W(f"dynamics[{i}] {p['asset']} starts inside props[{q[0]}] {q[1]['asset']} footprint (will pop)")
    def near(x, z):
        i = min(range(n), key=lambda i: (C[i][0]-x)**2+(C[i][1]-z)**2); a, b = C[i-2], C[(i+2) % n]
        return i, math.hypot(C[i][0]-x, C[i][1]-z), math.degrees(math.atan2(b[0]-a[0], b[1]-a[1]))
    adiff = lambda a, b: abs((a-b+180) % 360-180)
    for i, r in enumerate(T.get('ramps', [])):
        q, d, h = near(*r['pos']); s = q*ds; ad = adiff(h, r['rotY']); sl = math.degrees(math.atan2(r['height'], r['length']))
        print(f"   ramp[{i}] s={s:.1f} off-centre {d:.2f} road heading {h:.0f} deg vs rotY {r['rotY']} slope {sl:.0f} deg")
        if ad > 8: E(f"ramp[{i}] rotY {r['rotY']} but the road heads {h:.0f} deg there (off by {ad:.0f})")
        if d+r['width']/2 > hw+0.15: W(f"ramp[{i}] sticks out of the road (off-centre {d:.2f}, width {r['width']})")
        if s-r['length']/2 < 6: E(f"ramp[{i}] starts {s-r['length']/2:.1f} u after the start line (need >= 6)")
        if s+r['length']/2 > L-4.5: E(f"ramp[{i}] is on the starting grid")
        if sl > 16: W(f"ramp[{i}] slope {sl:.0f} deg is steep (keep <= ~14)")
        lk = round(3.5/ds); mr = min(R[(q+x) % n] for x in range(round(r['length']/2/ds), round(r['length']/2/ds)+lk))
        if mr < 3: W(f"ramp[{i}] landing zone (3.5 u after the lip) curves with radius {mr:.1f} — cars will fly off")
        for it in items:
            if it[5] and it[3] < 0.6 and poly_pen(rect(r['pos'], r['rotY'], r['width'], r['length']), it[2]) > 0: W(f"ramp[{i}] touches props[{it[0]}] {it[1]['asset']}")
    for i, b in enumerate(T.get('boosts', [])):
        q, d, h = near(*b['pos']); ad = adiff(h, b['rotY']); print(f"   boost[{i}] s={q*ds:.1f} off-centre {d:.2f} road heading {h:.0f} vs rotY {b['rotY']}")
        if ad > 12: E(f"boost[{i}] rotY {b['rotY']} but the road heads {h:.0f} deg there")
        if d > hw-0.2: E(f"boost[{i}] is {d:.2f} u off the centreline")
    sd = os.path.join(ROOT, 'public/assets/surfaces'); 
    for w, s in (('table.surface', T['table']['surface']),):
        if not os.path.isdir(os.path.join(sd, s)): E(f"{w} '{s}' is not a folder in public/assets/surfaces ({', '.join(sorted(os.listdir(sd)))})")
    ev = T['lights']['env']['file']
    if not os.path.exists(os.path.join(ROOT, 'public/assets/env', ev)): W(f"env file '{ev}' not in public/assets/env")
    kp = T['lights']['key']['pos']
    for m in errs: print('  ERR ', m)
    for m in warns: print('  WARN', m)
    print(f"== {len(errs)} errors, {len(warns)} warnings")
    if '--no-png' not in opt:
        S = 1500/(tw+5); ox = (tw+5)/2; oz = (td+5)/2; X = lambda x: (x+ox)*S; Z = lambda z: (z+oz)*S
        poly = lambda P, st: '<polygon points="'+' '.join(f'{X(x):.1f},{Z(z):.1f}' for x, z in P)+f'" style="{st}"/>'
        txt = lambda x, z, s, c='#222', fs=12, an='middle': f'<text x="{X(x):.1f}" y="{Z(z):.1f}" font-family="DejaVu Sans,sans-serif" font-size="{fs}" fill="{c}" text-anchor="{an}" stroke="#fff" stroke-width="2.5" paint-order="stroke">{s}</text>'
        o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="{(td+5)*S:.0f}"><rect width="100%" height="100%" fill="#3a3a40"/>']
        o.append(poly([(-tw/2, -td/2), (tw/2, -td/2), (tw/2, td/2), (-tw/2, td/2)], 'fill:#d9c3a0;stroke:#6b4d2a;stroke-width:3'))
        for gx in range(-int(tw/2), int(tw/2)+1, 1):
            o.append(f'<line x1="{X(gx)}" x2="{X(gx)}" y1="{Z(-td/2)}" y2="{Z(td/2)}" stroke="#000" stroke-opacity="{.22 if gx % 5 == 0 else .06}"/>')
            if gx % 5 == 0: o.append(txt(gx, -td/2-.25, gx, '#fff', 13))
        for gz in range(-int(td/2), int(td/2)+1, 1):
            o.append(f'<line y1="{Z(gz)}" y2="{Z(gz)}" x1="{X(-tw/2)}" x2="{X(tw/2)}" stroke="#000" stroke-opacity="{.22 if gz % 5 == 0 else .06}"/>')
            if gz % 5 == 0: o.append(txt(-tw/2-.4, gz+.1, gz, '#fff', 13))
        d = 'M'+' L'.join(f'{X(x):.1f},{Z(z):.1f}' for x, z in C)+'Z'
        o.append(f'<path d="{d}" fill="none" stroke="#fff" stroke-width="{(rw+.12)*S:.1f}" stroke-linejoin="round"/><path d="{d}" fill="none" stroke="#8a8f98" stroke-width="{rw*S:.1f}" stroke-linejoin="round"/><path d="{d}" fill="none" stroke="#fff" stroke-dasharray="8 8" stroke-opacity=".6"/>')
        s = 5
        while s < L:
            i = int(s/ds); o.append(txt(C[i][0], C[i][1]+.1, f'{s:.0f}', '#345', 10)); s += 5
        for i in range(0, n, round(2.5/ds)):
            a, b = C[i], C[(i+3) % n]; h = math.atan2(b[0]-a[0], b[1]-a[1]); f = (math.sin(h)*.16, math.cos(h)*.16)
            o.append(poly([(a[0]+f[0], a[1]+f[1]), (a[0]-f[0]+f[1]*.7, a[1]-f[1]-f[0]*.7), (a[0]-f[0]-f[1]*.7, a[1]-f[1]+f[0]*.7)], 'fill:#fff;fill-opacity:.8'))
        for i in range(n):
            if R[i] < 1.1: o.append(f'<circle cx="{X(C[i][0]):.1f}" cy="{Z(C[i][1]):.1f}" r="4" fill="red"/>')
        for i, p in enumerate(pts): o.append(f'<circle cx="{X(p[0]):.1f}" cy="{Z(p[1]):.1f}" r="3.5" fill="#06c"/>'+txt(p[0]+.12, p[1]-.1, f'p{i}', '#06c', 11, 'start'))
        a = C[0]; b = C[2]; h = math.degrees(math.atan2(b[0]-a[0], b[1]-a[1]))
        o.append(poly(rect(a, h, rw, .18), 'fill:#e01b24;stroke:#fff'))
        for q in range(4):
            c = C[-round((0.6+q*.75)/ds)]; o.append(poly(rect((c[0]+(.35 if q % 2 else -.35)*math.cos(math.radians(h)), c[1]-(.35 if q % 2 else -.35)*math.sin(math.radians(h))), h, .3, .62), 'fill:none;stroke:#e01b24;stroke-width:1.5'))
        for r in T.get('ramps', []):
            q = rect(r['pos'], r['rotY'], r['width'], r['length']); o.append(poly(q, 'fill:#f5a623;fill-opacity:.75;stroke:#804f00;stroke-width:2')); o.append(poly([q[3], q[2]], 'stroke:#c00;stroke-width:4')); o.append(txt(*r['pos'], f"ramp h{r['height']}", '#804f00', 11))
        for b in T.get('boosts', []): o.append(poly(rect(b['pos'], b['rotY'], .7, .9), 'fill:#19c37d;fill-opacity:.85;stroke:#065')); o.append(txt(*b['pos'], 'boost', '#065', 11))
        for i, p, H, lo, hi, col, dd in sorted(items, key=lambda q: q[4]):
            o.append(poly(FULL[i], 'fill:#5b7fb8;fill-opacity:.14;stroke:#1d3557;stroke-width:.8;stroke-dasharray:2 3'))
            bad = col and dd < .12 and lo < .6
            o.append(poly(H, f"fill:{'#ff5a5a' if bad else '#5b7fb8' if col else '#b9a6d8'};fill-opacity:.55;stroke:{'#c00' if bad else '#1d3557'};stroke-width:1.6" + ('' if col else ';stroke-dasharray:4 3')))
        for p, H in dyn: o.append(poly(H, 'fill:#7a2fd0;fill-opacity:.7;stroke:#fff;stroke-width:.8'))
        for i, p, H, lo, hi, col, dd in items:
            cx = sum(h[0] for h in H)/len(H); cz = sum(h[1] for h in H)/len(H); o.append(txt(cx, cz+.1, f"{i} {p['asset'].split('__')[-1]}", '#111', 11))
        def light(l, name, c):
            x, y, z = l['pos']; cx = max(-ox+.6, min(ox-.6, x)); cz = max(-oz+.6, min(oz-.6, z)); t = l.get('target') or [0, 0, 0]
            s = f'<circle cx="{X(cx):.1f}" cy="{Z(cz):.1f}" r="11" fill="{l["color"]}" stroke="{c}" stroke-width="3"/>'
            if l['type'] != 'point': s += f'<line x1="{X(cx):.1f}" y1="{Z(cz):.1f}" x2="{X(t[0]):.1f}" y2="{Z(t[2]):.1f}" stroke="{c}" stroke-width="2" stroke-dasharray="10 6"/>'
            return s+txt(cx, cz-.35, f"{name} {l['type']} y{y}{' (off view)' if (cx, cz) != (x, z) else ''}", c, 12)
        o.append(light(T['lights']['key'], 'KEY', '#d33'))
        for i, l in enumerate(T['lights'].get('fills', [])): o.append(light(l, f'fill{i}', '#e80'))
        o.append(txt(-ox+.3, oz-.3, f"{tid}  lap {L:.1f}u  minR {R[mi]:.2f}  {len(errs)} err {len(warns)} warn   (+X right, +Z down; grid 1u)", '#111', 15, 'start')); o.append('</svg>')
        out = opt.get('--out') or os.path.join(ROOT, 'art/tmp', tid+'_plan.png'); os.makedirs(os.path.dirname(out), exist_ok=True)
        subprocess.run(['node', '-e', "const s=require('sharp');let b=[];process.stdin.on('data',d=>b.push(d)).on('end',()=>s(Buffer.concat(b)).png().toFile(process.argv[1]).catch(e=>{console.error(e);process.exit(1)}))", out], input='\n'.join(o).encode(), cwd=ROOT, check=True)
        print('   plan ->', out)
    sys.exit(1 if errs else 0)
if __name__ == '__main__': main()
