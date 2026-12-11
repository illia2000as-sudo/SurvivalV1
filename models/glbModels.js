// Модели из GLB (2.5.0): джип-пикап и выживший со скелетом и анимациями.
//  - джип: колёса отделены от кузова (крутятся и поворачиваются), на крыше фары-прожекторы, которые загораются с фарами игры;
//  - выживший: клипы Idle и Walk (из одного исходного клипа), бег = ходьба в темпе бега, оружие и руки ведёт обратная кинематика по настоящим костям.
// Если модели не загрузились, main.js работает на прежних процедурных моделях.
import * as THREE from 'three';
import { parseGLB, cloneSkinned } from './glbLite.js';   // свой мини-загрузчик: three/addons не нужен
import { JEEP_B64, SURVIVOR_B64 } from './glb_data.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion;
const b64ToBuf = s => { const bin = atob(s), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a.buffer; };
const parse = b64 => parseGLB(b64ToBuf(b64));
const markShared = root => root.traverse(o => { // шаблон общий для всех копий: не освобождаем его при удалении одной копии
  if (o.geometry) o.geometry.userData.shared = true;
  if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.userData.shared = true; if (m.map) m.map.anisotropy = 4; });
});

export async function loadGlbModels() {
  const out = { jeep: null, survivor: null };
  try { const g = await parse(JEEP_B64); markShared(g.scene); out.jeep = { scene: g.scene }; }
  catch (err) { console.warn('Модель джипа не загрузилась, остаётся процедурная:', err); }
  try { const g = await parse(SURVIVOR_B64); markShared(g.scene); out.survivor = { scene: g.scene, clips: g.animations }; }
  catch (err) { console.warn('Модель выжившего не загрузилась, остаётся процедурная:', err); }
  return out;
}

// ---------------- Кости: вспомогательные повороты ----------------
const _q1 = new Q4(), _q2 = new Q4(), _q3 = new Q4();
function rotateBoneWorld(bone, axisW, angle) { // повернуть кость на угол вокруг оси в мировых координатах (ось от ориентации кости не зависит)
  bone.getWorldQuaternion(_q1);
  _q1.premultiply(_q2.setFromAxisAngle(axisW, angle));
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(_q1));
}
function rotateBoneToward(bone, fromDir, toDir) { // повернуть кость минимальным поворотом так, чтобы направление fromDir стало toDir
  _q2.setFromUnitVectors(fromDir, toDir);
  bone.getWorldQuaternion(_q1).premultiply(_q2);
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(_q1));
}
const wpos = (o, v) => v.setFromMatrixPosition(o.matrixWorld);
const _S = new V3(), _E = new V3(), _H = new V3(), _u = new V3(), _n = new V3(), _a = new V3(), _E2 = new V3(), _T2 = new V3(), _w = new V3(), _d0 = new V3();
// Обратная кинематика руки: плечо (arm) и предплечье (fore) тянут кисть (hand) к точке T, локоть смотрит в сторону pole. Всё в мировых координатах.
function ikArm(arm, fore, hand, T, pole) {
  arm.updateWorldMatrix(true, true);
  wpos(arm, _S); wpos(fore, _E); wpos(hand, _H);
  const L1 = _S.distanceTo(_E), L2 = _E.distanceTo(_H);
  _u.copy(T).sub(_S); let d = _u.length(); if (d < 1e-4) return; _u.divideScalar(d);
  d = Math.min(L1 + L2 - 0.004, Math.max(Math.abs(L1 - L2) + 0.02, d));              // дотянуться можно только в пределах длины руки
  const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _n.copy(pole).addScaledVector(_u, -pole.dot(_u)); if (_n.lengthSq() < 1e-6) _n.set(0, -1, 0).addScaledVector(_u, _u.y); _n.normalize();
  _a.copy(_u).multiplyScalar(cosA).addScaledVector(_n, sinA);                          // куда смотрит плечо
  _E2.copy(_S).addScaledVector(_a, L1); _T2.copy(_S).addScaledVector(_u, d);
  _w.copy(_T2).sub(_E2).normalize();                                                    // куда смотрит предплечье
  rotateBoneToward(arm, _d0.copy(_E).sub(_S).normalize(), _a);
  arm.updateMatrixWorld(true);
  wpos(fore, _E); wpos(hand, _H);
  rotateBoneToward(fore, _d0.copy(_H).sub(_E).normalize(), _w);
  fore.updateMatrixWorld(true);
}

// ---------------- Выживший ----------------
const TINT = [0xffffff, 0xd9e6ff, 0xffe3c8, 0xdcffd6, 0xf1d9ff, 0xfff2b8];
const boneKey = n => { n = n.replace(/_\d+$/, ''); return /^s[A-Z]/.test(n) ? n.slice(1) : n; };   // 's:Hips_01' после загрузки 'sHips_01' -> 'Hips'
export const SURVIVOR_SCALE = 0.97;
export function createSurvivor(S, idx) {
  const root = cloneSkinned(S.scene), bones = {};
  root.scale.setScalar(SURVIVOR_SCALE);
  root.traverse(o => {
    if (o.isBone) bones[boneKey(o.name)] = o;
    if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.material = o.material.clone(); o.material.color.setHex(TINT[idx % TINT.length]); o.material.userData.shared = false; }
  });
  const need = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg', 'LeftFoot', 'RightFoot', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];
  for (const k of need) if (!bones[k]) throw new Error('В скелете выжившего нет кости ' + k);
  const mixer = new THREE.AnimationMixer(root);
  const clip = n => S.clips.find(c => c.name === n);
  const walkC = clip('Walk'), idleC = clip('Idle');
  const actions = { idle: mixer.clipAction(idleC), walk: mixer.clipAction(walkC), run: mixer.clipAction(walkC.clone()) };
  for (const k in actions) { actions[k].play(); actions[k].timeScale = 0; actions[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }  // время задаём сами: темп шагов берём у аватара
  const rest = { fore: bones.LeftForeArm.position.y, hand: bones.LeftHand.position.y };
  return { root, bones, mixer, actions, rest, idleT: Math.random() * idleC.duration, durs: { idle: idleC.duration, walk: walkC.duration } };
}
const AX = new V3(1, 0, 0), AY = new V3(0, 1, 0);
const _ax = new V3(), _ay = new V3(), _rq = new Q4();
function modelAxes(gm) { gm.root.getWorldQuaternion(_rq); _ax.copy(AX).applyQuaternion(_rq); _ay.copy(AY).applyQuaternion(_rq); }
function stretchArms(gm) { // руки модели коротковаты для оружия: плечо и предплечье длиннее (только смещением костей, без масштаба)
  const b = gm.bones;
  for (const s of ['Left', 'Right']) { b[s + 'ForeArm'].position.y = gm.rest.fore * 1.7; b[s + 'Hand'].position.y = gm.rest.hand * 1.35; }
}
function poseSeat(gm) { // сидит: бёдра вперёд, голени вниз, стопы ровно (углы подобраны по скелету модели: в покое бёдра чуть наклонены)
  modelAxes(gm); const b = gm.bones;
  for (const s of ['Left', 'Right']) {
    rotateBoneWorld(b[s + 'UpLeg'], _ax, -Math.PI / 2 * 0.97); b[s + 'UpLeg'].updateMatrixWorld(true);
    rotateBoneWorld(b[s + 'Leg'], _ax, Math.PI / 2 * 0.57); b[s + 'Leg'].updateMatrixWorld(true);
    rotateBoneWorld(b[s + 'Foot'], _ax, 0.63); b[s + 'Foot'].updateMatrixWorld(true);
  }
}
// st: { G (идёт 0..1), R (бежит 0..1), phase (радианы шага), dead, seated, lean:{x,y}, pitch, head:{x,y}, ik:{R:{t,p}, L:{t,p}} }
export function updateSurvivor(gm, dt, st) {
  const A = gm.actions, still = st.dead || st.seated;
  const wi = still ? 1 : 1 - st.G, ww = still ? 0 : st.G * (1 - st.R), wr = still ? 0 : st.G * st.R;
  A.idle.setEffectiveWeight(wi); A.walk.setEffectiveWeight(ww); A.run.setEffectiveWeight(wr);
  if (!still) gm.idleT += dt;
  A.idle.time = gm.idleT % gm.durs.idle;
  const cyc = ((st.phase / (Math.PI * 2)) % 1 + 1) % 1;                                    // доля шага от 0 до 1
  A.walk.time = A.run.time = cyc * gm.durs.walk;
  gm.mixer.update(0);
  stretchArms(gm);
  gm.root.updateMatrixWorld(true);
  const b = gm.bones;
  if (!st.dead) {
    modelAxes(gm);
    // корпус: наклон вперёд на бегу, вздрагивание при попадании, поворот при шаге, подъём-опускание ствола по взгляду
    const lx = (st.lean.x - 0.03) * 1.1 - (st.pitch || 0) * 0.3, ly = st.lean.y;
    for (const k of ['Spine', 'Spine1', 'Spine2']) { rotateBoneWorld(b[k], _ax, lx / 3); rotateBoneWorld(b[k], _ay, ly / 3); b[k].updateMatrixWorld(true); }
    rotateBoneWorld(b.Neck, _ax, st.head.x * 0.5); rotateBoneWorld(b.Neck, _ay, st.head.y * 0.5); b.Neck.updateMatrixWorld(true);
    rotateBoneWorld(b.Head, _ax, st.head.x * 0.5); rotateBoneWorld(b.Head, _ay, st.head.y * 0.5); b.Head.updateMatrixWorld(true);
    if (st.seated) poseSeat(gm);
    gm.root.updateMatrixWorld(true);
    if (st.ik.R) ikArm(b.RightArm, b.RightForeArm, b.RightHand, st.ik.R.t, st.ik.R.p);
    if (st.ik.L) ikArm(b.LeftArm, b.LeftForeArm, b.LeftHand, st.ik.L.t, st.ik.L.p);
  }
}

// ---------------- Хват: ладонь на оружии, пальцы согнуты ----------------
// В скелете у кисти +Y идёт вдоль пальцев, +Z смотрит из ладони.
const _hx = new V3(), _hy = new V3(), _hz = new V3(), _hm = new THREE.Matrix4(), _hq = new Q4(), _cq = new Q4();
function curlFingers(gm, side, k) {
  const key = side + 'Hand';
  gm.fingers = gm.fingers || {};
  if (!gm.fingers[key]) gm.fingers[key] = gm.bones[key].children.flatMap(f => { const list = []; f.traverse(o => { if (o.isBone) list.push({ o, rest: o.quaternion.clone(), thumb: /Thumb/.test(f.name) }); }); return list; });
  for (const f of gm.fingers[key]) f.o.quaternion.copy(f.rest).multiply(_cq.setFromAxisAngle(AX, k * (f.thumb ? 0.3 : 0.85)));
}
export function relaxHand(gm, side) { curlFingers(gm, side, 0.2); }
// palm: точка на оружии, f: куда смотрят пальцы, n: куда смотрит ладонь (всё в мировых координатах). Возвращает, где ладонь оказалась.
export function gripHand(gm, side, palm, f, n, pole) {
  const b = gm.bones, hand = b[side + 'Hand'];
  _hy.copy(f).normalize(); _hz.copy(n).addScaledVector(_hy, -n.dot(_hy)).normalize(); _hx.crossVectors(_hy, _hz);
  const off = _hy.clone().multiplyScalar(0.085).addScaledVector(_hz, 0.035);
  ikArm(b[side + 'Arm'], b[side + 'ForeArm'], hand, palm.clone().sub(off), pole);
  _hq.setFromRotationMatrix(_hm.makeBasis(_hx, _hy, _hz));
  hand.quaternion.copy(hand.parent.getWorldQuaternion(_cq).invert().multiply(_hq));
  curlFingers(gm, side, 1);
  hand.updateMatrixWorld(true);
  return new V3().setFromMatrixPosition(hand.matrixWorld).add(off);
}

// Водитель джипа (виден в виде сзади): сидит, руки на руле. Строится один раз; координаты в системе кузова джипа.
function createSeatedDriver(S) {
  const gm = createSurvivor(S, 1), holder = new THREE.Group();
  holder.add(gm.root); gm.root.position.y = -0.24;                                      // таз (на высоте 0,92 над ногами) оказывается на сиденье, 0,68 м от пола
  holder.updateMatrixWorld(true);
  // модель смотрит в +Z, поэтому руль перед ней в +Z; потом вся группа разворачивается лицом к носу джипа (-Z)
  const tgtR = holder.localToWorld(new V3(-0.17, 1.12, 0.67)), tgtL = holder.localToWorld(new V3(0.17, 1.12, 0.67));
  updateSurvivor(gm, 0, { G: 0, R: 0, phase: 0, dead: false, seated: true, lean: { x: 0.2, y: 0 }, pitch: 0, head: { x: -0.1, y: 0 }, ik: { R: { t: tgtR, p: new V3(-0.6, -1, -0.3) }, L: { t: tgtL, p: new V3(0.6, -1, -0.3) } } });
  holder.traverse(o => { if (o.isSkinnedMesh) o.skeleton.update(); });
  return holder;
}

// ---------------- Джип ----------------
export function makeJeepRig(J, S) {
  const root = new THREE.Group(), tilt = new THREE.Group(); root.add(tilt);
  const src = J.scene.clone(true); tilt.add(src);
  src.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const take = n => { const o = src.getObjectByName(n); if (!o) throw new Error('В модели джипа нет узла ' + n); return o; };
  const fl = take('wheel_fl'), fr = take('wheel_fr'), rl = take('wheel_rl'), rr = take('wheel_rr');
  const mkSteer = w => { const g = new THREE.Group(); g.position.copy(w.position); w.position.set(0, 0, 0); src.remove(w); g.add(w); tilt.add(g); return g; };
  const steerL = mkSteer(fl), steerR = mkSteer(fr);
  // фары: прожекторы на крыше светятся вместе с фарами игры (свой материал у каждой машины, чтобы не светились все сразу)
  let lampMesh = null; take('Lamps').traverse(o => { if (o.isMesh && !lampMesh) lampMesh = o; });
  const lens = lampMesh.material.clone(); lens.userData.shared = false;
  lens.emissive = new THREE.Color(0xfff0b0); lens.emissiveMap = lens.map; lens.emissiveIntensity = 0; lampMesh.material = lens;
  const tail = new THREE.MeshStandardMaterial({ color: 0x7a0d0d, emissive: 0xff1a1a, emissiveIntensity: 0.3, roughness: 0.4 });
  [-1, 1].forEach(s => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.06), tail); b.position.set(s * 0.78, 0.98, 2.44); tilt.add(b); });
  const steerWheel = new THREE.Group(); steerWheel.position.set(0.4, 1.1, -0.62); tilt.add(steerWheel);   // руль в модели цельный, поэтому он не крутится
  const exhaustPos = new THREE.Object3D(); exhaustPos.position.set(0.6, 0.4, 2.3); tilt.add(exhaustPos);
  const eye = new THREE.Object3D(); eye.position.set(0.42, 1.36, 0.05); tilt.add(eye);                    // водитель справа, как в модели
  const driver = new THREE.Group(); driver.position.set(0.42, 0, 0.05); driver.rotation.y = Math.PI; tilt.add(driver);   // таз на сиденье, лицом к носу
  if (S) { try { driver.add(createSeatedDriver(S)); } catch (err) { console.warn('Водитель не собрался:', err); } }
  driver.visible = false;
  return { root, tilt, steerL, steerR, steerWheel, spins: [fl, fr, rl, rr], lenses: [lampMesh], exhaustPos, eye, driver, M: { lens, tail } };
}
