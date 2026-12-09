# models

Модели предметов, оружия и транспорта, вынесенные из `main.js` (1.13.0).

* `weapons.js` - `createWeaponModels({ THREE, zBoxes, mulberry })` возвращает `createRifle(opts)` (охотничья винтовка: `root`, подвижные `bolt` и `leftHand`, `muzzle`) и `createMachete(opts)` (мачете: `root`). `opts.hands === false` убирает руки, `opts.world === true` строит винтовку для аватара и ящика (ствол в +Z, начало в центре рукояти); без `world` внутренняя группа повёрнута на 180° и ствол смотрит в -Z, как у остального оружия в руках. Затвор открывается поворотом `bolt.rotation.z` (отрицательный угол) и сдвигом `bolt.position.z` назад (-Z).

* `items.js` - `createItemModels({ THREE, zBoxes, mulberry, mulCol, m4, m4mul })` возвращает:
  * `item(type, seed)` - модель предмета на земле (`food`, `water`, `medkit`, `fuel`), вариант выбирается по `seed` (0..1);
  * `ammo()` - ящик с патронами (центр модели в середине, как у прежнего куба);
  * `held(type)` - один предмет для руки (низ в y = 0);
  * `VARIANTS` - сколько вариантов у каждого типа.
* Детали собираются через `zBoxes` (цвета вершин) в три меша: матовый, металлический и прозрачный. Шаблоны строятся один раз и клонируются, материалы и геометрии помечены `userData.shared`.
* В модулях нет `Math.random`: случайность идёт от `mulberry(seed)` и от числа `seed`, чтобы порядок случайных чисел при создании мира не менялся.
* Оси: вверх +Y, лицо предмета смотрит в +Z.


## glbModels.js и glb_data.js (2.5.0)

* `glb_data.js` хранит две модели в base64 (`JEEP_B64`, `SURVIVOR_B64`). Заменить модель можно, подставив новый base64 (скелет выжившего должен иметь кости с именами Hips, Spine, Spine1, Spine2, Neck, Head, Left/Right UpLeg, Leg, Foot, Arm, ForeArm, Hand и клипы Idle и Walk; у джипа должны быть узлы Lamps, wheel_fl, wheel_fr, wheel_rl, wheel_rr, нос в -Z).
* `glbLite.js`: свой загрузчик GLB (`parseGLB`, `cloneSkinned`), без `three/addons`. Поддерживает только то, что есть в двух моделях (один примитив на меш, скелеты, JPEG-текстуры внутри GLB, линейные анимации). Для других моделей может понадобиться штатный GLTFLoader.
* `loadGlbModels()` вызывается в `main.js` через динамический import и top-level await и возвращает `{ jeep, survivor }` (поле `null`, если модель не загрузилась).
* `makeJeepRig()` возвращает ту же «оснастку», что процедурный `createJeepProc()` в `main.js` (root, tilt, steerL/steerR, spins, M.lens/M.tail, eye, driver, exhaustPos).
* `createSurvivor()` и `updateSurvivor()` ведут скелет: клипы по весам ходьбы и бега, наклон корпуса, голова, сидячая поза, IK рук. Цели рук приходят из `main.js` (`updateGlbAvatar`) от невидимого каркаса аватара.
