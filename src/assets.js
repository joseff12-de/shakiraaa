import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
export const A = { heroes: {}, sk: {}, props: {} };
export async function loadAll(onProgress) {
  const gl = new GLTFLoader(), tl = new THREE.TextureLoader(); let done = 0;
  const names = ['knight', 'mage', 'rogue', 'barbarian', 'hero-anims', 'sk-minion', 'sk-rogue', 'sk-warrior', 'sk-mage', 'sk-anims', 'sk-weapons', 'props'];
  const total = names.length + 2, tick = x => { onProgress(++done / total); return x; };
  const [ga, gb, ...g] = await Promise.all([tl.loadAsync('tex/ground_c.jpg').then(tick), tl.loadAsync('tex/ground_n.jpg').then(tick),
    ...names.map(n => gl.loadAsync(`models/${n}.glb`).then(tick))]);
  for (const t of [ga, gb]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; } ga.colorSpace = THREE.SRGBColorSpace;
  A.groundC = ga; A.groundN = gb;
  names.forEach((n, i) => { if (i < 4) A.heroes[n] = g[i]; else if (n.startsWith('sk-') && !/anims|weapons/.test(n)) A.sk[n.slice(3)] = g[i]; });
  A.heroAnims = g[4].animations; A.skAnims = g[9].animations;
  A.skWeapons = {}; g[10].scene.children.forEach(c => A.skWeapons[c.name] = c);
  const ps = g[11].scene; ps.updateMatrixWorld(true);
  for (const c of ps.children) { const parts = []; let map; const inv = new THREE.Matrix4().makeTranslation(-c.position.x, -c.position.y, -c.position.z);
    c.traverse(o => { if (o.isMesh) { const q = o.geometry.index ? o.geometry.clone() : o.geometry.clone(); q.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); parts.push(q); map = o.material.map; } });
    if (parts.length) A.props[c.name] = { geo: parts.length > 1 ? mergeGeometries(parts) : parts[0], map }; }
}
