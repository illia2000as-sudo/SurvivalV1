// Карта мира (2.17.0), по наброску игрока: центральный город остаётся в середине, вокруг него районы, дороги, два моря с островами.
// Здесь только числа и формулы (без three), чтобы рельеф считался до создания земли. Север сверху (-Z), восток справа (+X).
export const WATER = -0.45;                 // уровень воды (как WATER_Y в main.js)
const FLAT = 330;                           // ровная зона города (как FLAT_HALF)
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// Места (x, z, радиус ровной площадки). Расставлены по наброску: сверху маяк и гора, слева города и аэропорт, справа ферма, внизу справа остров с базой.
export const PLACES = {
  lighthouse: { x: 5, z: -531, name: 'Маяк' },
  northPort: { x: -60, z: -402, r: 52, name: 'Порт' },
  mountain: { x: -330, z: -540, name: 'Гора' },
  townNW: { x: -420, z: -390, r: 78, name: 'Город' },
  suburb: { x: -480, z: -215, r: 66, name: 'Жилой район' },
  airport: { x: -520, z: -20, r: 58, a: [-520, -115], b: [-520, 95], name: 'Аэропорт' },
  micro: { x: -400, z: 118, r: 62, name: 'Микрорайон' },
  townSW: { x: -500, z: 195, r: 72, name: 'Город' },
  farm: { x: 430, z: -120, r: 95, name: 'Ферма' },
  seaPort: { x: 362, z: 448, name: 'Порт' },
  base: { x: 548, z: 495, name: 'Военная база' },
  tower: { x: 415, z: 552, name: 'Вышка' },
};
// Дороги (ширина 8 м). Начинаются у границы ровной зоны, где город уже заасфальтирован.
export const ROADS = [
  [[-332, 0], [-430, 8], [-520, -20]],                                          // к аэропорту
  [[-430, 8], [-415, 60], [-400, 118], [-455, 165], [-500, 195]],               // микрорайон и южный город
  [[-332, -60], [-395, -130], [-480, -215], [-445, -300], [-420, -390]],        // жилой район и северный город
  [[0, -332], [-25, -380], [-60, -402]],                                        // порт на севере
  [[332, 0], [395, -55], [430, -120]],                                          // ферма
];
// Площадки и дороги как «капсулы»: ровный участок высотой 0 и плавный спуск к рельефу вокруг.
const CAPS = [];
for (const k of ['northPort', 'townNW', 'suburb', 'micro', 'townSW', 'farm']) { const p = PLACES[k]; CAPS.push({ ax: p.x, az: p.z, bx: p.x, bz: p.z, r: p.r, f: 34 }); }
{ const p = PLACES.airport; CAPS.push({ ax: p.a[0], az: p.a[1], bx: p.b[0], bz: p.b[1], r: p.r, f: 40 }); }
for (const road of ROADS) for (let i = 0; i < road.length - 1; i++) CAPS.push({ ax: road[i][0], az: road[i][1], bx: road[i + 1][0], bz: road[i + 1][1], r: 5.5, f: 26 });
for (const c of CAPS) { const m = c.r + c.f; c.x0 = Math.min(c.ax, c.bx) - m; c.x1 = Math.max(c.ax, c.bx) + m; c.z0 = Math.min(c.az, c.bz) - m; c.z1 = Math.max(c.az, c.bz) + m; }
function capDist(c, x, z) {
  const vx = c.bx - c.ax, vz = c.bz - c.az, l2 = vx * vx + vz * vz;
  const t = l2 ? Math.min(1, Math.max(0, ((x - c.ax) * vx + (z - c.az) * vz) / l2)) : 0;
  return Math.hypot(x - c.ax - vx * t, z - c.az - vz * t);
}
// Моря: северное (с островком маяка) и юго-восточное (с островом базы). Эллипсы с неровным берегом.
export const SEAS = [{ x: 30, z: -570, rx: 330, rz: 160 }, { x: 500, z: 470, rx: 235, rz: 215 }];
const ISLETS = [{ x: 5, z: -531, rx: 50, rz: 46 }, { x: 505, z: 470, rx: 165, rz: 145 }];
export const SEA_FLOOR = WATER - 3.2, ISLAND_H = 0;
// Прямоугольники, которые закрывает вода (сетка воды), и где искать море
export const SEA_RECTS = [{ x0: -330, x1: 390, z0: -720, z1: -400 }, { x0: 250, x1: 720, z0: 240, z1: 700 }];
const ell = (e, x, z, nz) => Math.hypot((x - e.x) / e.rx, (z - e.z) / e.rz) / (1 + 0.11 * (2 * nz(x / 40, z / 40) - 1));

// Высота с учётом карты. h - рельеф мира без карты, nz - гладкий шум 0..1 из main.js
export function mapHeight(x, z, h, nz) {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge <= FLAT) return h;
  const dm = Math.hypot(x - PLACES.mountain.x, z - PLACES.mountain.z);
  if (dm < 130) h += 62 * (1 - ss(0, 130, dm)) * (0.75 + 0.5 * nz(x / 60, z / 60));            // гора
  for (const c of CAPS) {
    if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;
    const m = 1 - ss(c.r, c.r + c.f, capDist(c, x, z)); if (m > 0) h = lerp(h, 0, m);
  }
  let s = 0;
  for (let i = 0; i < SEAS.length; i++) s = Math.max(s, 1 - ss(0.9, 1.05, ell(SEAS[i], x, z, nz)));
  s *= ss(FLAT, FLAT + 40, edge);
  if (s > 0) h = lerp(h, SEA_FLOOR, s);
  for (const e of ISLETS) { const k = 1 - ss(0.8, 1.0, ell(e, x, z, nz)); if (k > 0) h = lerp(h, ISLAND_H, k); }
  return h;
}
const inRect = (r, x, z) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
export const nearSea = (x, z) => inRect(SEA_RECTS[0], x, z) || inRect(SEA_RECTS[1], x, z);
// Нельзя ли копать озеро здесь: рядом площадки, дороги и моря
export function blocksLake(x, z, reach) {
  for (const c of CAPS) if (x > c.x0 - reach && x < c.x1 + reach && z > c.z0 - reach && z < c.z1 + reach && capDist(c, x, z) < c.r + c.f + reach) return true;
  return SEA_RECTS.some(r => x > r.x0 - reach - 30 && x < r.x1 + reach + 30 && z > r.z0 - reach - 30 && z < r.z1 + reach + 30) || Math.hypot(x - PLACES.mountain.x, z - PLACES.mountain.z) < 140 + reach;
}
