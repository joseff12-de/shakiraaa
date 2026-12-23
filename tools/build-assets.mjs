// Собирает исходные CC0-паки (KayKit) в компактные GLB для игры.
// node build-assets.mjs <папка с паками> <папка вывода>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, resample, textureCompress, mergeDocuments, unpartition } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'fs'; import path from 'path';
const [src, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const find = (pack, sub) => { const a = path.join(src, pack, 'addons'); return path.join(a, fs.readdirSync(a)[0], sub); };
const ADV = find('KayKit-Character-Pack-Adventures-1.0', ''), SK = find('KayKit-Character-Pack-Skeletons-1.0', ''),
  HW = find('KayKit-Halloween-Bits-1.0', 'Assets/gltf'), DG = find('KayKit-Dungeon-Remastered-1.0', 'Assets/gltf');
fs.mkdirSync(out, { recursive: true });
const finish = async (doc, name, tex = 1024) => {
  await doc.transform(prune(), dedup(), resample(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [tex, tex], quality: 92 }), unpartition());
  await io.write(path.join(out, name), doc); console.log(name, (fs.statSync(path.join(out, name)).size / 1024 | 0) + 'KB');
};
const dropAnims = (doc, keep = []) => doc.getRoot().listAnimations().forEach(a => { if (!keep.includes(a.getName())) { a.listChannels().forEach(c => c.dispose()); a.listSamplers().forEach(s => s.dispose()); a.dispose(); } });
const HEROES = {
  knight: ['Knight', ['1H_Sword_Offhand', 'Badge_Shield', 'Rectangle_Shield', 'Round_Shield', 'Spike_Shield', '2H_Sword']],
  barbarian: ['Barbarian', ['1H_Axe_Offhand', 'Barbarian_Round_Shield', '1H_Axe', 'Mug']],
  mage: ['Mage', ['Spellbook', 'Spellbook_open', '1H_Wand']],
  rogue: ['Rogue_Hooded', ['Knife_Offhand', '2H_Crossbow', 'Knife', 'Throwable']],
};
for (const [n, [file, drop]] of Object.entries(HEROES)) {
  const doc = await io.read(path.join(ADV, 'Characters/gltf', file + '.glb')); dropAnims(doc);
  doc.getRoot().listNodes().forEach(x => drop.includes(x.getName()) && x.dispose()); await finish(doc, n + '.glb');
}
{ const doc = await io.read(path.join(ADV, 'Characters/gltf/Knight.glb'));
  dropAnims(doc, ['Idle', 'Running_A', 'Walking_A', 'Blocking', '1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Slice_Horizontal', '1H_Melee_Attack_Chop', '2H_Melee_Attack_Spin', 'Spellcast_Shoot', '1H_Ranged_Shoot', '1H_Ranged_Aiming', 'Dodge_Forward', 'Death_A', 'Cheer', 'Hit_A', 'Interact', 'Spellcast_Raise']);
  doc.getRoot().listNodes().forEach(x => x.getMesh() && x.dispose()); await finish(doc, 'hero-anims.glb'); }
for (const n of ['Minion', 'Rogue', 'Warrior', 'Mage']) {
  const doc = await io.read(path.join(SK, `Characters/gltf/Skeleton_${n}.glb`)); dropAnims(doc); await finish(doc, `sk-${n.toLowerCase()}.glb`); }
{ const doc = await io.read(path.join(SK, 'Characters/gltf/Skeleton_Minion.glb'));
  dropAnims(doc, ['Idle_Combat', 'Spawn_Ground_Skeletons', 'Walking_D_Skeletons', 'Walking_B', 'Running_C', 'Running_A', '1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal', '2H_Melee_Attack_Chop', '1H_Melee_Attack_Jump_Chop', '2H_Melee_Attack_Spinning', 'Unarmed_Melee_Attack_Punch_A', 'Spellcast_Shoot', 'Spellcast_Summon', 'Death_A', 'Death_B', 'Death_C_Skeletons', 'Hit_A', 'Taunt_Longer', 'Taunt', 'Skeletons_Awaken_Floor']);
  doc.getRoot().listNodes().forEach(x => x.getMesh() && x.dispose()); await finish(doc, 'sk-anims.glb'); }
const bundle = async (list, name) => { let doc;
  for (const [f, n] of list) { const d = await io.read(f); d.getRoot().listScenes()[0].listChildren().forEach(c => c.setName(n)); if (!doc) doc = d; else mergeDocuments(doc, d); }
  const root = doc.getRoot(), main = root.listScenes()[0]; root.listScenes().slice(1).forEach(s => { s.listChildren().forEach(c => main.addChild(c)); s.dispose(); });
  root.setDefaultScene(main); await finish(doc, name); };
await bundle(fs.readdirSync(HW).filter(f => f.endsWith('.gltf') && !/^floor/.test(f)).map(f => [path.join(HW, f), f.slice(0, -5)])
  .concat([[path.join(DG, 'chest_gold.glb'), 'chest_gold'], [path.join(DG, 'coin.gltf.glb'), 'coin'], [path.join(DG, 'column.gltf.glb'), 'column'], [path.join(DG, 'pillar_decorated.gltf.glb'), 'pillar_decorated'], [path.join(DG, 'rubble_large.gltf.glb'), 'rubble_large'], [path.join(DG, 'rubble_half.gltf.glb'), 'rubble_half']]), 'props.glb');
const SG = path.join(SK, 'Assets/gltf'); await bundle(['Skeleton_Axe', 'Skeleton_Blade', 'Skeleton_Staff', 'Skeleton_Shield_Large_A', 'Skeleton_Shield_Small_B'].map(n => [path.join(SG, n + '.gltf'), n]), 'sk-weapons.glb');
