// Мини-загрузчик GLB (2.6.0): не требует three/addons, нужен только сам three.
// Умеет ровно то, что есть в двух моделях игры: узлы с TRS, меши с одним примитивом (позиции, нормали, UV, кости и веса, индексы),
// скелеты, материалы с цветной текстурой (JPEG внутри GLB) и анимации (поворот и смещение, линейная интерполяция).
import * as THREE from 'three';

const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const CTOR = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
function readAcc(j, bin, idx) { // копия данных аксессора (копия нужна, чтобы не требовать выравнивания в буфере)
  const a = j.accessors[idx], v = j.bufferViews[a.bufferView], C = CTOR[a.componentType];
  const off = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0);
  return new C(bin.buffer.slice(off, off + a.count * NCOMP[a.type] * C.BYTES_PER_ELEMENT));
}
const loadImg = blob => new Promise((ok, no) => {
  const url = URL.createObjectURL(blob), im = new Image();
  im.onload = () => { URL.revokeObjectURL(url); ok(im); };
  im.onerror = () => no(new Error('GLB: не удалось декодировать текстуру'));
  im.src = url;
});

export async function parseGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('GLB: неверный заголовок');
  let off = 12, j = null, bin = null;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), start = off + 8;
    if (type === 0x4E4F534A) j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, start, len)));
    else if (type === 0x004E4942) bin = new Uint8Array(buf, start, len);
    off = start + len;
  }
  if (!j || !bin) throw new Error('GLB: нет данных');
  // текстуры: картинка лежит прямо в бинарном блоке
  const images = await Promise.all((j.images || []).map(im => { const v = j.bufferViews[im.bufferView], o = bin.byteOffset + (v.byteOffset || 0); return loadImg(new Blob([bin.buffer.slice(o, o + v.byteLength)], { type: im.mimeType || 'image/jpeg' })); }));
  const textures = (j.textures || []).map(t => { const tx = new THREE.Texture(images[t.source]); tx.flipY = false; tx.colorSpace = THREE.SRGBColorSpace; tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.anisotropy = 4; tx.needsUpdate = true; return tx; });
  const materials = (j.materials || []).map(m => {
    const pm = m.pbrMetallicRoughness || {};
    return new THREE.MeshStandardMaterial({ name: m.name || '', map: pm.baseColorTexture ? textures[pm.baseColorTexture.index] : null, roughness: pm.roughnessFactor ?? 1, metalness: pm.metallicFactor ?? 0, side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide });
  });
  const geoms = (j.meshes || []).map(m => {
    const p = m.primitives[0], at = p.attributes, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(readAcc(j, bin, at.POSITION), 3));
    if (at.NORMAL !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(readAcc(j, bin, at.NORMAL), 3));
    if (at.TEXCOORD_0 !== undefined) g.setAttribute('uv', new THREE.BufferAttribute(readAcc(j, bin, at.TEXCOORD_0), 2));
    if (at.JOINTS_0 !== undefined) g.setAttribute('skinIndex', new THREE.BufferAttribute(readAcc(j, bin, at.JOINTS_0), 4));
    if (at.WEIGHTS_0 !== undefined) g.setAttribute('skinWeight', new THREE.BufferAttribute(readAcc(j, bin, at.WEIGHTS_0), 4));
    if (p.indices !== undefined) g.setIndex(new THREE.BufferAttribute(readAcc(j, bin, p.indices), 1));
    g.computeBoundingSphere();
    return { g, mat: materials[p.material ?? 0] };
  });
  const joints = new Set(); (j.skins || []).forEach(s => s.joints.forEach(x => joints.add(x)));
  const nodes = j.nodes.map((n, i) => {
    let o;
    if (n.mesh !== undefined) { const m = geoms[n.mesh]; o = n.skin !== undefined ? new THREE.SkinnedMesh(m.g, m.mat) : new THREE.Mesh(m.g, m.mat); }
    else o = joints.has(i) ? new THREE.Bone() : new THREE.Object3D();
    o.name = THREE.PropertyBinding.sanitizeNodeName(n.name || 'node' + i);       // как в GLTFLoader: двоеточия и точки из имён убираются
    if (n.matrix) new THREE.Matrix4().fromArray(n.matrix).decompose(o.position, o.quaternion, o.scale);
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  j.nodes.forEach((n, i) => (n.children || []).forEach(c => nodes[i].add(nodes[c])));
  const scene = new THREE.Group();
  j.scenes[j.scene || 0].nodes.forEach(i => scene.add(nodes[i]));
  scene.updateMatrixWorld(true);
  j.nodes.forEach((n, i) => {
    if (n.skin === undefined) return;
    const sk = j.skins[n.skin], ib = readAcc(j, bin, sk.inverseBindMatrices), bones = sk.joints.map(x => nodes[x]);
    nodes[i].bind(new THREE.Skeleton(bones, bones.map((_, k) => new THREE.Matrix4().fromArray(ib, k * 16))), nodes[i].matrixWorld);
  });
  const animations = (j.animations || []).map(a => new THREE.AnimationClip(a.name || 'clip', -1, a.channels.map(c => {
    const s = a.samplers[c.sampler], times = readAcc(j, bin, s.input), vals = readAcc(j, bin, s.output), p = c.target.path, nm = nodes[c.target.node].name;
    return p === 'rotation' ? new THREE.QuaternionKeyframeTrack(nm + '.quaternion', times, vals) : new THREE.VectorKeyframeTrack(nm + (p === 'translation' ? '.position' : '.scale'), times, vals);
  })));
  return { scene, animations };
}

// Копия модели со скелетом (для нескольких игроков): кости копии должны ссылаться на кости копии, а не оригинала
export function cloneSkinned(source) {
  const toSrc = new Map(), toClone = new Map(), clone = source.clone();
  (function walk(a, b) { toSrc.set(b, a); toClone.set(a, b); for (let i = 0; i < a.children.length; i++) walk(a.children[i], b.children[i]); })(source, clone);
  clone.traverse(node => {
    if (!node.isSkinnedMesh) return;
    const src = toSrc.get(node);
    node.skeleton = src.skeleton.clone();
    node.bindMatrix.copy(src.bindMatrix);
    node.skeleton.bones = src.skeleton.bones.map(b => toClone.get(b));
    node.bind(node.skeleton, node.bindMatrix);
  });
  return clone;
}
