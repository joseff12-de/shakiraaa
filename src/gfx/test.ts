/** Standalone look-dev page: gfx-test.html?track=workbench&cam=x,y,z,tx,ty,tz&fov=35&q=high&car=heirloom&at=<s along the road>&focus=x,y,z */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PropManifest, Quality, TrackDef, TrackId } from '../types';
import { createPath } from '../sim/path';
import { Stage } from './stage';

const w = window as unknown as { __ready?: boolean; __error?: string; __stage?: Stage; __shot?: (cam: number[], fov: number, focus?: number[]) => void };
const P = new URLSearchParams(location.search), nums = (k: string) => P.get(k)?.split(',').map(Number);
async function run() {
  const id = (P.get('track') ?? 'workbench') as TrackId, mods = import.meta.glob('../data/tracks/*.json', { eager: true, import: 'default' }) as Record<string, TrackDef>;
  const def = structuredClone(mods[`../data/tracks/${id}.json`]); if (P.has('nobake')) def.id = 'nobake' as TrackId;
  const manifest = (await (await fetch('./assets/props/manifest.json')).json()) as PropManifest;
  const stage = new Stage(document.querySelector('canvas')!, (P.get('q') ?? 'high') as Quality); w.__stage = stage;
  await stage.loadTrack(def, manifest);
  const path = createPath(def), s0 = Number(P.get('at') ?? 3), colors = ['#b3201c', '#1f5f8b', '#d8a21b', '#2f6b45'], ids = (P.get('car') ?? 'heirloom').split(',');
  const focus = new THREE.Vector3();
  for (let i = 0; i < Number(P.get('n') ?? 4); i++) {
    const a = path.at(s0 + i * 1.25), o = (i % 2 ? 0.36 : -0.3) * (i ? 1 : 0.4), x = a.x + a.tz * o, z = a.z - a.tx * o;
    try {
      const g = await new GLTFLoader().loadAsync(`./assets/cars/${ids[i % ids.length]}.glb`); g.scene.traverse((n) => { const m = n as THREE.Mesh; if (!m.isMesh) return; const mt = stage.makeDynamicMaterial(m.material as THREE.Material) as THREE.MeshStandardMaterial; if (mt.name === 'paint') mt.color.set(colors[i]); m.material = mt; m.castShadow = true; });
      g.scene.position.set(x, 0, z); g.scene.rotation.y = Math.atan2(a.tx, a.tz) + (i % 2 ? 0.12 : -0.06); stage.dynamicRoot.add(g.scene);
    } catch (e) { console.warn('car', e); }
    if (!i) focus.set(x, 0.12, z);
  }
  w.__shot = (cam, fov, fc) => {
    const c = stage.camera; let k = cam; if (!k.length) { const a = path.at(s0 - 1.75), b = path.at(s0 + 1.2); k = [a.x, 0.72, a.z, b.x, 0.12, b.z]; }
    c.position.set(k[0], k[1], k[2]); c.lookAt(k[3], k[4], k[5]); c.fov = fov; c.updateProjectionMatrix(); stage.setFocus(fc?.length ? new THREE.Vector3(...fc) : focus, 1); stage.render(1 / 30);
  };
  w.__shot(nums('cam') ?? [], Number(P.get('fov') ?? 42), nums('focus')); console.log('calls', stage.renderer.info.render.calls, 'tris', stage.renderer.info.render.triangles);
  w.__ready = true;
}
run().catch((e) => { w.__error = String((e as Error).stack ?? e); console.error(e); });
