// Места карты (2.17.0): маяк, порты, ферма, аэропорт, микрорайон, города, жилой район, военная база, вышка и дороги.
// Каждое место - один слитый меш (цвет в вершинах), поэтому всё это почти не нагружает видеокарту. Стены домов непроходимые, внутрь зайти нельзя.
// Все положения и случайности считаются из координат (h01), Math.random не нужен: у всех игроков комнаты мир одинаковый.
import { PLACES, ROADS } from './mapdata.js';

export function buildMap(G) {
  const { THREE, scene, colliders, blockers, terrainY, clearTrees, spawnItem, spawnZombie, textPlane, buildOutpost, h01 } = G;
  const C = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _nm = new THREE.Matrix3(), _v = new THREE.Vector3();
  const geos = new Map();
  const geo = (key, make) => { let g = geos.get(key); if (!g) { g = make(); geos.set(key, g); } return g; };
  const BOX = () => geo('box', () => new THREE.BoxGeometry(1, 1, 1));
  const CYL = (rt, rb, seg) => geo(`c${rt}_${rb}_${seg}`, () => new THREE.CylinderGeometry(rt, rb, 1, seg));
  const PYR = () => geo('pyr', () => { const g = new THREE.ConeGeometry(0.7071, 1, 4, 1); g.rotateY(Math.PI / 4); return g; });
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05 }); mat.userData.shared = true;
  const roadMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); roadMat.userData.shared = true;

  // Сборщик: складывает коробки и цилиндры в один буфер. y везде - низ предмета.
  function batch(material = mat) {
    const pos = [], nor = [], col = [], idx = []; let n = 0;
    const put = (g, color, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0, quat = null) => {
      _m.compose(_p.set(x, y + sy / 2, z), quat || _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz)); _nm.getNormalMatrix(_m);
      const P = g.attributes.position, N = g.attributes.normal; C.set(color);
      for (let i = 0; i < P.count; i++) {
        _v.fromBufferAttribute(P, i).applyMatrix4(_m); pos.push(_v.x, _v.y, _v.z);
        _v.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize(); nor.push(_v.x, _v.y, _v.z);
        col.push(C.r, C.g, C.b);
      }
      const I = g.index; for (let i = 0; i < I.count; i++) idx.push(I.getX(i) + n); n += P.count;
    };
    const b = {
      box: (w, h, d, color, x, y, z, ry = 0) => put(BOX(), color, x, y, z, w, h, d, ry),
      cyl: (r, h, color, x, y, z, seg = 12, rx = 0, rz = 0) => put(CYL(1, 1, seg), color, x, y, z, r, h, r, 0, rx, rz),
      taper: (rt, rb, h, color, x, y, z, seg = 16) => put(CYL(rt, rb, seg), color, x, y, z, 1, h, 1),
      pyr: (w, d, h, color, x, y, z) => put(PYR(), color, x, y, z, w, h, d),
      beam: (x1, y1, z1, x2, y2, z2, t, color) => { // брус между двумя точками
        _v.set(x2 - x1, y2 - y1, z2 - z1); const L = _v.length(); _q.setFromUnitVectors(UP, _v.normalize());
        const qq = _q.clone(); put(BOX(), color, (x1 + x2) / 2, (y1 + y2) / 2 - L / 2, (z1 + z2) / 2, t, L, t, 0, 0, 0, qq);
      },
      quad: (a, bb, c, d, color) => { // плоский четырёхугольник, нормаль вверх
        C.set(color); for (const v of [a, bb, c, d]) { pos.push(v[0], v[1], v[2]); nor.push(0, 1, 0); col.push(C.r, C.g, C.b); }
        idx.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4;
      },
      done: (solid = true) => {
        if (!pos.length) return null;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.setIndex(idx); g.computeBoundingSphere();
        const m = new THREE.Mesh(g, material); m.castShadow = material === mat; m.receiveShadow = true; scene.add(m);
        if (solid) blockers.push(m);
        return m;
      },
    };
    return b;
  }
  const solid = (x, z, w, d, top = 4) => colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top });
  const pick = (arr, a, b, c) => arr[Math.floor(h01(Math.round(a), Math.round(b), c) * arr.length) % arr.length];
  const loot = (cx, cz, spread, list) => list.forEach((t, i) => spawnItem(t, cx + (h01(i, cx, 11) - 0.5) * spread, cz + (h01(i, cz, 13) - 0.5) * spread));
  const zombies = (cx, cz, spread, n, type) => { for (let i = 0; i < n; i++) spawnZombie(cx + (h01(i, cx, 21) - 0.5) * spread, cz + (h01(i, cz, 23) - 0.5) * spread, type); };
  const sign = (name, x, z, ry) => { // табличка на столбе
    const b = batch(); b.box(0.2, 3.4, 0.2, 0x4a4a4a, x, 0, z); b.done(false);
    textPlane(name, 6, 1.4, '#1f2a22', '#f2f2e8', x, 3.5, z + 0.12, ry);
  };
  const live = []; // что надо обновлять каждый кадр

  // Окна: тёмная полоса на каждый этаж вдоль фасада. dir 0: фасад вдоль X (смотрит на ±Z), 1: вдоль Z
  const windows = (b, cx, cz, w, d, floors, fh, color = 0x2b3f5c) => {
    for (let f = 0; f < floors; f++) {
      const y = f * fh + fh * 0.4;
      for (const s of [-1, 1]) { b.box(w - 2, fh * 0.38, 0.12, color, cx, y, cz + s * (d / 2 + 0.03)); b.box(0.12, fh * 0.38, d - 2, color, cx + s * (w / 2 + 0.03), y, cz); }
    }
  };

  // ---------- Маяк на островке ----------
  (function lighthouse() {
    const { x, z } = PLACES.lighthouse, b = batch();
    b.cyl(30, 0.3, 0xc9bf9a, x, 0, z, 24);                                                       // площадка островка
    for (let i = 0; i < 7; i++) b.taper(4.2 - (i + 1) * 0.23, 4.2 - i * 0.23, 4, i % 2 ? 0xe8e4da : 0xb8382c, x, i * 4, z);   // башня в полоску
    b.cyl(3.7, 0.5, 0x3a3d40, x, 28, z, 16); b.cyl(2.4, 3.6, 0xd9c36a, x, 28.5, z, 12);        // галерея и лампа
    b.cyl(2.9, 2.0, 0x3a1f1c, x, 32.1, z, 12); b.cyl(0.4, 1.4, 0x3a3d40, x, 34.1, z, 6);        // крыша
    b.box(9, 4, 7, 0xe8e4da, x + 14, 0, z + 6); b.pyr(10.5, 8.5, 2.6, 0x7a2f26, x + 14, 4, z + 6); b.box(1.2, 2.2, 0.15, 0x4a3320, x + 14, 0, z + 9.55);
    b.box(7, 0.3, 36, 0x7a5c34, x - 12, 0.3, z + 12);                                            // причал в сторону моря
    for (let i = 0; i < 5; i++) b.cyl(0.25, 3.6, 0x4a3a28, x - 14.5, -3.2, z + 0 + i * 7, 6);
    b.done(); solid(x, z, 8.4, 8.4, 40); solid(x + 14, z + 6, 9, 7, 4);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const bg = new THREE.ConeGeometry(18, 150, 16, 1, true); bg.translate(0, -75, 0); bg.rotateZ(Math.PI / 2);   // луч вдоль +X, остриё в лампе
    const beam = new THREE.Mesh(bg, beamMat); beam.position.set(x, 30.6, z); scene.add(beam);
    const lamp = new THREE.PointLight(0xffe9b0, 0, 190, 1.2); lamp.position.set(x, 30.6, z); scene.add(lamp);
    let t = 0, k = 0;
    live.push((dt, night) => { t += dt; k += ((night ? 1 : 0) - k) * Math.min(1, 2 * dt); beam.rotation.y = t * 0.7; beamMat.opacity = 0.2 * k; lamp.intensity = 70 * k * (0.85 + 0.15 * Math.sin(t * 9)); });
    zombies(x, z, 8, 2); loot(x + 8, z + 2, 6, ['food', 'water', 'medkit']);
    sign(PLACES.lighthouse.name, x - 6, z + 20, 0);
  })();

  // ---------- Порт: (cx, cz) - центр площадки, причал уходит к воде вдоль Z или X (dir = +1/-1 - в какую сторону вода) ----------
  function port(cx, cz, along, dir, name, seed) {
    clearTrees(cx, cz, 50, 50);
    const b = batch(), W = 5, L = 64, cols = [0xb5452f, 0x2f6aa8, 0x3f8a4f, 0xc9a227, 0x777b80, 0x8a3a6a];
    const ax = (f, s) => along === 'z' ? cx + s : cx + f * dir, az = (f, s) => along === 'z' ? cz + f * dir : cz + s;           // f - к воде, s - вбок
    const pb = (fl, sl, h, color, f, s, y = 0) => along === 'z' ? b.box(sl, h, fl, color, ax(f, s), y, az(f, s)) : b.box(fl, h, sl, color, ax(f, s), y, az(f, s));
    const ps = (fl, sl, f, s, top) => solid(ax(f, s), az(f, s), along === 'z' ? sl : fl, along === 'z' ? fl : sl, top);
    pb(56, 70, 0.06, 0x6a6862, 0, 0);                                                           // бетон
    pb(L, W, 0.4, 0x7a5c34, 28 + L / 2, 0, 0);                                                  // настил причала
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) { const f = 32 + i * 7, q = s * (W / 2 - 0.2); b.cyl(0.22, 4, 0x4a3a28, ax(f, q), -3.5, az(f, q), 6); if (i % 2 === 0) b.cyl(0.25, 0.5, 0x222222, ax(f, q), 0.4, az(f, q), 8); }
    for (let i = 0; i < 12; i++) { // контейнеры, часть в два яруса
      const f = -6 - (i % 4) * 7.5, s = -20 + Math.floor(i / 4) * 5, lvl = i % 3 === 2 ? 2 : 1, col = pick(cols, cx, i, seed);
      for (let l = 0; l < lvl; l++) pb(6, 2.5, 2.6, col, f, s, l * 2.6); ps(6, 2.5, f, s, lvl * 2.6);
    }
    pb(22, 13, 8, 0x6b7a85, -18, 22); pb(22.6, 13.6, 0.4, 0x3a3d40, -18, 22, 8); ps(22, 13, -18, 22, 8);                              // склад
    for (const f of [8, 14]) for (const s of [-12, -6]) pb(0.9, 0.9, 13, 0xd9a21b, f, s);                                          // кран: ноги
    pb(10, 9, 1.2, 0xd9a21b, 11, -9, 13); pb(26, 1, 1, 0xd9a21b, 24, -9, 12.6); ps(8, 7, 11, -9, 13);                               // кран: балка и стрела к воде
    b.done(); sign(name, ax(-26, -30), az(-26, -30), 0);
    G.spawnBoat(ax(60, 9), az(60, 9), along === 'z' ? (dir < 0 ? 0 : Math.PI) : (dir < 0 ? Math.PI / 2 : -Math.PI / 2), 60);   // лодка у причала, нос по направлению причала
    loot(ax(-10, 12), az(-10, 12), 22, ['fuel', 'food', 'water', 'fuel', 'medkit']); zombies(cx, cz, 34, 5);
  }
  { const p = PLACES.northPort; port(p.x, p.z + 27, 'z', -1, p.name, 1); }

  // ---------- Ферма ----------
  (function farm() {
    const { x, z } = PLACES.farm; clearTrees(x, z, 100, 100);
    const b = batch();
    for (let r = 0; r < 14; r++) b.box(36, 0.45, 1.1, r % 2 ? 0x5f8a3a : 0x7a9a3a, x - 52, 0, z - 70 + r * 2.4);   // грядки первого поля
    for (let r = 0; r < 12; r++) { b.box(34, 0.5, 1.2, r % 2 ? 0xc9aa3a : 0xb8993a, x + 52, 0, z - 62 + r * 2.4); }
    b.box(30, 0.08, 20, 0x7a6a4a, x - 2, 0, z + 46);                                                 // двор
    b.box(22, 10, 14, 0xa83a2c, x - 12, 0, z + 38); b.pyr(24, 16, 7, 0x3a2a24, x - 12, 10, z + 38); b.box(5, 6, 0.2, 0xeeeeee, x - 12, 0, z + 45.1);   // амбар
    solid(x - 12, z + 38, 22, 14, 10);
    b.cyl(3.2, 15, 0x9aa0a4, x + 10, 0, z + 34, 16); b.taper(0.1, 3.4, 3, 0x6a6e72, x + 10, 15, z + 34); solid(x + 10, z + 34, 6.4, 6.4, 18);   // силос
    b.box(10, 4.5, 8, 0xd8cfae, x + 24, 0, z + 40); b.pyr(11.5, 9.5, 3.4, 0x7a3a2a, x + 24, 4.5, z + 40); b.box(1.2, 2.2, 0.15, 0x4a3320, x + 24, 0, z + 44.05); solid(x + 24, z + 40, 10, 8, 4.5);   // дом
    for (let i = 0; i < 6; i++) b.cyl(1.6, 2.2, 0xc9a84a, x - 36 + (i % 3) * 4.2, 0, z + 28 + Math.floor(i / 3) * 4.2, 10);                         // стога
    b.box(2.4, 1.5, 4, 0x2f7a3a, x + 2, 0.9, z + 28); b.box(1.8, 1.6, 1.6, 0x2f7a3a, x + 2, 2.1, z + 27); for (const [dx, dz, r] of [[-1.4, 1.3, 0.9], [1.4, 1.3, 0.9], [-1.2, -1.3, 0.6], [1.2, -1.3, 0.6]]) b.cyl(r, 0.5, 0x1a1a1a, x + 2 + dx, r - 0.45, z + 28 + dz, 10, 0, Math.PI / 2);   // трактор
    solid(x + 2, z + 28, 3, 5, 2);
    for (let i = -34; i <= 34; i += 3) { b.box(0.2, 1.2, 0.2, 0x7a5c34, x + i, 0, z + 56); b.box(0.2, 1.2, 0.2, 0x7a5c34, x + i, 0, z + 28 - 30); }   // заборы
    b.box(70, 0.12, 0.1, 0x7a5c34, x, 0.9, z + 56); b.box(70, 0.12, 0.1, 0x7a5c34, x, 0.9, z - 2);
    b.done(); sign(PLACES.farm.name, x - 40, z + 62, 0);
    loot(x + 4, z + 40, 30, ['food', 'food', 'water', 'water', 'fuel', 'medkit']); zombies(x, z + 30, 50, 4);
  })();

  // ---------- Аэропорт ----------
  (function airport() {
    const p = PLACES.airport, x = p.x, z0 = p.a[1], z1 = p.b[1], zc = (z0 + z1) / 2; clearTrees(x, zc, 70, 140);
    const b = batch();
    b.box(30, 0.08, z1 - z0, 0x2b2c2e, x, 0, zc);                                                // полоса
    for (let zz = z0 + 6; zz < z1 - 6; zz += 14) b.box(0.9, 0.02, 7, 0xe8e8e0, x, 0.085, zz);
    for (const s of [-1, 1]) { b.box(0.4, 0.02, z1 - z0 - 4, 0xe8e8e0, x + s * 14, 0.085, zc); for (let zz = z0 + 4; zz < z1; zz += 20) b.box(0.5, 0.5, 0.5, 0xffcc33, x + s * 15.5, 0, zz); }
    for (const zz of [z0 + 2.5, z1 - 2.5]) for (let i = -5; i <= 5; i++) b.box(1.2, 0.02, 4, 0xe8e8e0, x + i * 2.5, 0.085, zz);
    b.box(40, 0.08, 14, 0x4a4b4d, x + 33, 0, zc + 40); b.box(46, 0.08, 32, 0x4a4b4d, x + 40, 0, zc);   // рулёжка и перрон
    b.box(14, 9, 42, 0xc9c5b8, x + 56, 0, zc); b.box(14.8, 1, 42.8, 0x3a3d40, x + 56, 9, zc); windows(b, x + 56, zc, 14, 42, 2, 4.2, 0x35506a); solid(x + 56, zc, 14, 42, 10);   // терминал
    b.box(6, 17, 6, 0xd8d4c8, x + 50, 0, zc + 40); b.box(8.5, 3.2, 8.5, 0x4a6a8a, x + 50, 17, zc + 40); b.box(9.4, 0.6, 9.4, 0x3a3d40, x + 50, 20.2, zc + 40); solid(x + 50, zc + 40, 6, 6, 21);   // вышка
    for (const dz of [-36, 36]) { b.box(14, 10, 28, 0x8a9096, x - 44, 0, zc + dz); b.box(14.6, 0.8, 28.6, 0x4a4d50, x - 44, 10, zc + dz); b.box(0.3, 8, 18, 0x6a7076, x - 36.9, 0, zc + dz); solid(x - 44, zc + dz, 14, 28, 10); }   // ангары
    const plane = (px, pz, col) => { // лёгкий самолёт носом к +Z
      b.cyl(1.1, 9, col, px, 1.4, pz, 10, Math.PI / 2, 0); b.box(12, 0.28, 2.4, col, px, 2.1, pz + 1); b.box(0.3, 2.8, 1.8, col, px, 2.2, pz - 4); b.box(4, 0.2, 1.2, col, px, 3.4, pz - 4);
      b.box(1.8, 0.9, 2.4, 0x35506a, px, 2.5, pz + 2); for (const s of [-1, 1]) b.cyl(0.45, 0.2, 0x1a1a1a, px + s * 1.6, 0.4, pz + 1.6, 8, 0, Math.PI / 2);
      solid(px, pz, 12, 9, 3.5);
    };
    plane(x + 40, zc - 8, 0xe8e8e8); plane(x + 40, zc + 12, 0xb8382c); plane(x - 20, z1 - 16, 0xe8e8e8);
    b.box(0.12, 6, 0.12, 0xcccccc, x + 20, 0, z0 + 10); b.box(0.12, 6, 0.12, 0xcccccc, x + 20, 0, z0 + 10); b.box(0.12, 0.7, 2.6, 0xff6a1a, x + 20, 5, z0 + 11.2);   // ветроуказатель
    b.done(); sign(PLACES.airport.name, x + 24, z0 - 4, 0);
    loot(x + 48, zc, 26, ['fuel', 'food', 'water', 'medkit', 'fuel']); zombies(x + 40, zc, 70, 6);
  })();

  // ---------- Микрорайон: панельные девятиэтажки ----------
  (function micro() {
    const { x, z } = PLACES.micro, b = batch(); clearTrees(x, z, 75, 75);
    b.box(100, 0.06, 100, 0x6a6a66, x, 0, z);
    for (const [dx, dz, w, d] of [[-12, -30, 36, 12], [-12, 30, 36, 12], [30, 0, 12, 36]]) {
      const bx = x + dx, bz = z + dz;
      b.box(w, 27, d, 0xbab5a8, bx, 0, bz); b.box(w + 0.8, 0.8, d + 0.8, 0x4a4d50, bx, 27, bz);
      windows(b, bx, bz, w, d, 9, 3, 0x2b3f5c);
      for (let i = 0; i < 3; i++) b.box(2.4, 3, 0.3, 0x35383c, bx - w / 3 + i * (w / 3), 0, bz + d / 2 + 0.1);
      solid(bx, bz, w, d, 28);
    }
    for (let i = 0; i < 6; i++) b.box(4.2, 1.5, 1.9, pick([0x8a3a2a, 0x2f4f7a, 0xc8c8c0, 0x3a3a3a], i, x, 5), x - 40 + i * 5.5, 0.1, z + 3 + (i % 2) * 4);    // машины во дворе
    b.cyl(1.2, 2.4, 0x7a5c34, x - 8, 0, z + 2, 8); b.box(2.2, 0.15, 6, 0x6a8a3a, x - 8, 1.1, z + 2);
    b.done(); sign(PLACES.micro.name, x - 54, z - 4, 0);
    loot(x - 10, z, 50, ['food', 'water', 'food', 'medkit', 'water', 'fuel']); zombies(x, z, 80, 7);
  })();

  // ---------- Города: улицы, кварталы по 3-6 этажей ----------
  function town(place, seed) {
    const { x, z, r } = place, b = batch(); clearTrees(x, z, r + 8, r + 8);
    b.box(r * 2, 0.07, r * 2, 0x36383b, x, 0, z);                                                  // асфальт
    for (let i = -r + 10; i < r - 10; i += 14) { b.box(0.4, 0.02, 6, 0xd8c84a, x + i, 0.075, z); b.box(6, 0.02, 0.4, 0xd8c84a, x, 0.075, z + i); }
    const cell = 30, pal = [0xc9b79a, 0xb8aa8c, 0xa7b4bc, 0xc7a58a, 0xd0c9b5, 0x9fa9a0];
    for (let i = -2; i <= 1; i++) for (let j = -2; j <= 1; j++) {
      const cx = x + i * cell + cell / 2, cz = z + j * cell + cell / 2;
      if (Math.hypot(cx - x, cz - z) > r - 6) continue;
      const w = 16 + Math.floor(h01(i, j, seed) * 5), d = 13 + Math.floor(h01(j, i, seed + 1) * 4), fl = 3 + Math.floor(h01(i + 7, j + 3, seed + 2) * 4), fh = 3.2, hh = fl * fh;
      const col = pick(pal, i + 9, j + 5, seed);
      b.box(w + 3, 0.18, d + 3, 0x8a8a86, cx, 0, cz);                                              // тротуар
      b.box(w, hh, d, col, cx, 0.18, cz); b.box(w + 0.6, 0.6, d + 0.6, 0x4a4d50, cx, 0.18 + hh, cz);
      windows(b, cx, cz, w, d, fl, fh, 0x2f425a); b.box(2.4, 2.8, 0.25, 0x35383c, cx, 0.18, cz + d / 2 + 0.12);
      if (h01(i, j, seed + 5) > 0.5) b.box(w * 0.6, 1.2, 0.3, pick([0xb8382c, 0x2f6aa8, 0x3f8a4f], i, j, seed), cx, 3.2, cz + d / 2 + 0.2);   // козырёк магазина
      solid(cx, cz, w, d, hh + 1);
    }
    for (let i = 0; i < 8; i++) { const lx = x + (h01(i, seed, 31) - 0.5) * (r * 1.7), lz = z + (h01(i, seed, 33) - 0.5) * (r * 1.7); b.box(4.2, 1.5, 1.9, pick([0x8a3a2a, 0x2f4f7a, 0xc8c8c0, 0x3a3a3a, 0x6a7a3a], i, seed, 7), lx, 0.1, lz, h01(i, seed, 35) * 3); }   // брошенные машины
    b.done(); sign(place.name, x - r + 4, z + r + 4, 0);
    loot(x, z, r * 1.4, ['food', 'water', 'food', 'medkit', 'water', 'fuel', 'food']); zombies(x, z, r * 1.5, 8);
  }
  town(PLACES.townNW, 41); town(PLACES.townSW, 77);

  // ---------- Жилой район: частные дома ----------
  (function suburb() {
    const { x, z, r } = PLACES.suburb, b = batch(); clearTrees(x, z, r + 8, r + 8);
    b.box(r * 2, 0.06, 8, 0x3a3b3d, x, 0, z); b.box(8, 0.06, r * 2, 0x3a3b3d, x, 0, z);
    const wall = [0xe0d4b0, 0xc9b79a, 0xb9c6c9, 0xd9a98a, 0xe8e2d0], roof = [0x7a3a2a, 0x4a4a52, 0x6a3a22];
    for (const i of [-2, -1, 1, 2]) for (const j of [-2, -1, 1, 2]) {
      const hx = x + i * 26 - Math.sign(i) * 13, hz = z + j * 26 - Math.sign(j) * 13, w = 9 + Math.floor(h01(i, j, 3) * 3), d = 7 + Math.floor(h01(j, i, 4) * 2), dz = j < 0 ? d / 2 + 0.05 : -d / 2 - 0.05;
      b.box(w, 4, d, pick(wall, i + 3, j + 3, 8), hx, 0, hz); b.pyr(w + 1.6, d + 1.6, 3.2, pick(roof, i + 5, j + 5, 9), hx, 4, hz);
      b.box(1.1, 2.1, 0.15, 0x4a3320, hx, 0, hz - dz); b.box(w - 2, 1.2, 0.12, 0x35506a, hx, 1.6, hz + d / 2 + 0.04);
      b.box(4, 2.6, 3.2, 0x8a8a84, hx + w / 2 + 3, 0, hz + 1); solid(hx, hz, w, d, 4); solid(hx + w / 2 + 3, hz + 1, 4, 3.2, 2.6);
      for (let k = -9; k <= 9; k += 3) b.box(0.15, 1.0, 0.15, 0x8a6a42, hx + k, 0, hz + (j < 0 ? 1 : -1) * (d / 2 + 6));
    }
    b.done(); sign(PLACES.suburb.name, x - r + 4, z + 10, 0);
    loot(x, z, r * 1.2, ['food', 'water', 'medkit', 'food', 'fuel']); zombies(x, z, r * 1.4, 6);
  })();

  // ---------- Остров: порт, военная база, вышка ----------
  { const p = PLACES.seaPort; port(p.x + 30, p.z, 'x', -1, p.name, 5); }
  (function base() {
    const { x, z } = PLACES.base; clearTrees(x, z, 100, 80);
    const b = batch();
    b.box(150, 0.06, 110, 0x6a6a62, x, 0, z);                                                    // бетон базы
    for (let i = -75; i <= 75; i += 3) for (const s of [-55, 55]) b.box(0.25, 2.6, 0.25, 0x5a5f64, x + i, 0, z + s);
    for (let i = -55; i <= 55; i += 3) for (const s of [-75, 75]) b.box(0.25, 2.6, 0.25, 0x5a5f64, x + s, 0, z + i);
    b.box(150, 0.5, 0.1, 0x3a3d40, x, 2, z - 55); b.box(150, 0.5, 0.1, 0x3a3d40, x, 2, z + 55); b.box(0.1, 0.5, 110, 0x3a3d40, x - 75, 2, z); b.box(0.1, 0.5, 110, 0x3a3d40, x + 75, 2, z);
    for (const [dx, dz] of [[-75, -55], [75, -55], [-75, 55], [75, 55]]) { // угловые вышки
      for (const [sx, sz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) b.box(0.3, 9, 0.3, 0x4a4a42, x + dx + sx, 0, z + dz + sz);
      b.box(4.4, 2.2, 4.4, 0x55603a, x + dx, 9, z + dz); b.pyr(5.4, 5.4, 1.8, 0x3f4a2c, x + dx, 11.2, z + dz); solid(x + dx, z + dz, 4, 4, 11);
    }
    for (const [dx, dz] of [[-25, -35], [0, -35], [25, -35]]) { b.box(22, 6, 8, 0x55603a, x + dx, 0, z + dz); b.pyr(24, 10, 2.4, 0x3f4a2c, x + dx, 6, z + dz); b.box(1.2, 2.2, 0.15, 0x2a2a22, x + dx, 0, z + dz + 4.05); solid(x + dx, z + dz, 22, 8, 6); }   // казармы
    b.box(30, 14, 40, 0x6a7064, x + 38, 0, z - 10); b.box(31, 1, 41, 0x3a3d40, x + 38, 14, z - 10); b.box(0.3, 11, 20, 0x2a2e28, x + 22.9, 0, z - 10); solid(x + 38, z - 10, 30, 40, 14);   // ангар
    for (let i = 0; i < 3; i++) { b.cyl(4, 6, 0x8a8f86, x - 55 + i * 10, 0, z + 28, 14); solid(x - 55 + i * 10, z + 28, 8, 8, 6); }    // баки с топливом
    b.cyl(13, 0.12, 0x4a4d50, x - 5, 0, z + 20, 28); b.box(1.4, 0.04, 11, 0xe8e8e0, x - 9, 0.13, z + 20); b.box(1.4, 0.04, 11, 0xe8e8e0, x - 1, 0.13, z + 20); b.box(8, 0.04, 1.4, 0xe8e8e0, x - 5, 0.13, z + 20);   // вертолётная площадка
    b.done();
    sign(PLACES.base.name, x - 82, z, Math.PI / 2);
    buildOutpost(x - 52, z - 12); buildOutpost(x + 44, z + 34);
    loot(x, z, 90, ['fuel', 'medkit', 'food', 'medkit', 'water', 'fuel']); zombies(x, z, 120, 8, 'soldier'); zombies(x, z, 100, 3, 'brute');
  })();
  (function tower() {
    const { x, z } = PLACES.tower, b = batch(); clearTrees(x, z, 20, 20);
    const H = 44, half = (y) => 5 - (y / H) * 3.8, red = 0xb8382c, white = 0xe8e4da;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.beam(x + sx * 5, 0, z + sz * 5, x + sx * 1.2, H, z + sz * 1.2, 0.42, red);
    for (let lv = 0; lv < 5; lv++) {
      const y0 = lv * 8.8, y1 = y0 + 8.8, h0 = half(y0), h1 = half(y1), col = lv % 2 ? white : red;
      for (const s of [-1, 1]) { b.beam(x - h0, y0, z + s * h0, x + h1, y1, z + s * h1, 0.2, col); b.beam(x + h0, y0, z + s * h0, x - h1, y1, z + s * h1, 0.2, col); b.beam(x + s * h0, y0, z - h0, x + s * h1, y1, z + h1, 0.2, col); b.beam(x + s * h0, y0, z + h0, x + s * h1, y1, z - h1, 0.2, col); }
      b.box(h1 * 2, 0.3, 0.3, col, x, y1, z - h1); b.box(h1 * 2, 0.3, 0.3, col, x, y1, z + h1); b.box(0.3, 0.3, h1 * 2, col, x - h1, y1, z); b.box(0.3, 0.3, h1 * 2, col, x + h1, y1, z);
    }
    b.box(3.4, 0.4, 3.4, 0x3a3d40, x, H, z); b.cyl(1.4, 2.2, 0xd8d4c8, x + 2.6, H - 5, z, 10); b.cyl(0.3, 5, 0xcccccc, x, H, z, 6); b.cyl(1.5, 0.15, 0xe8e8e0, x - 2.2, H - 8, z - 2.2, 14, Math.PI / 2, 0);
    for (let i = -8; i <= 8; i += 2) { b.box(0.2, 1.8, 0.2, 0x4a4a42, x + i, 0, z - 9); b.box(0.2, 1.8, 0.2, 0x4a4a42, x + i, 0, z + 9); b.box(0.2, 1.8, 0.2, 0x4a4a42, x - 9, 0, z + i); b.box(0.2, 1.8, 0.2, 0x4a4a42, x + 9, 0, z + i); }
    b.box(3.4, 2.4, 3, 0x6a7064, x + 8, 0, z - 8);
    b.done(); solid(x, z, 11, 11, H); solid(x + 8, z - 8, 3.4, 3, 2.4);
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshBasicMaterial({ color: 0xff2200 })); bl.position.set(x, H + 4.2, z); scene.add(bl);
    let t = 0; live.push(dt => { t += dt; bl.visible = (t % 1.6) < 0.8; });
    sign(PLACES.tower.name, x - 14, z + 14, 0);
    loot(x + 8, z - 5, 6, ['fuel', 'medkit']); zombies(x, z, 18, 2);
  })();

  // ---------- Дороги: лента асфальта по высоте земли, разметка и обочины ----------
  (function roads() {
    const b = batch(roadMat), y = (x, z) => terrainY(x, z) + 0.05;
    for (const road of ROADS) {
      const pts = []; // точки через 4 м
      for (let i = 0; i < road.length - 1; i++) { const [ax, az] = road[i], [bx, bz] = road[i + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 4)); for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); }
      pts.push(road[road.length - 1]);
      for (let i = 0; i < pts.length; i += 2) clearTrees(pts[i][0], pts[i][1], 7, 7);   // на дороге деревьев нет
      const side = (i, w) => { const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, [px, pz] = pts[i]; return [[px + nx * w, y(px + nx * w, pz + nz * w), pz + nz * w], [px - nx * w, y(px - nx * w, pz - nz * w), pz - nz * w]]; };
      for (let i = 0; i < pts.length - 1; i++) {
        const o0 = side(i, 5.2), o1 = side(i + 1, 5.2), r0 = side(i, 4), r1 = side(i + 1, 4);
        b.quad(o0[0], o1[0], o1[1], o0[1], 0x6a665a);                                            // обочина
        b.quad(r0[0], r1[0], r1[1], r0[1], 0x3a3b3d);                                            // полотно
        if (i % 3 === 0) { const c0 = side(i, 0.15), c1 = side(i + 1, 0.15); for (const q of [c0, c1]) for (const v of q) v[1] += 0.02; b.quad(c0[0], c1[0], c1[1], c0[1], 0xd8c84a); }   // осевая прерывистая
      }
    }
    b.done(false);
  })();

  return {
    update(dt) { const h = G.hour(), night = h < 6.2 || h >= 18.5; for (const f of live) f(dt, night); },
  };
}
