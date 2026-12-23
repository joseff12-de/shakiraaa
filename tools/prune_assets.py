"""Keep only the assets the shipped tracks use. python3 tools/prune_assets.py [--apply]"""
import json, glob, os, sys, shutil
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); A = os.path.join(root, 'public/assets')
tracks = [json.load(open(p)) for p in glob.glob(os.path.join(root, 'src/data/tracks/*.json'))]
props = {p['asset'] for t in tracks for k in ('props', 'dynamics') for p in t[k]}
envs = {os.path.basename(t['lights']['env']['file']) for t in tracks}
src = ''.join(open(p, encoding='utf8').read() for p in glob.glob(os.path.join(root, 'src/**/*.ts'), recursive=True) + glob.glob(os.path.join(root, 'src/**/*.css'), recursive=True))
surf = {t['table']['surface'] for t in tracks}
drop = [p for p in glob.glob(A + '/props/*.glb') if os.path.basename(p)[:-4] not in props and os.path.basename(p)[:-4] not in src]
drop += [p for p in glob.glob(A + '/env/*.hdr') if os.path.basename(p) not in envs and os.path.basename(p)[:-4] not in src]
drop += [p for p in glob.glob(A + '/surfaces/*') if os.path.basename(p) not in surf and os.path.basename(p) not in src]
print('drop', len(drop), 'keep props', len(props))
if '--apply' in sys.argv:
    for p in drop: shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
    m = json.load(open(A + '/props/manifest.json')); m = {k: v for k, v in m.items() if os.path.exists(f'{A}/props/{v["file"]}')}
    json.dump(m, open(A + '/props/manifest.json', 'w'), separators=(',', ':'))
