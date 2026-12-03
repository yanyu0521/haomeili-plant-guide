export type FighterSpecialType = 'shield' | 'dash' | 'snare' | 'seed' | 'pod-slide' | 'sand-whirl' | 'petal-ring' | 'branch-gale' | 'growth-snare' | 'root-wall' | 'leaf-reflect' | 'root-array' | 'leaf-vortex' | 'flower-bloom' | 'bark-armor';

export type PlantFightPlayer = 'p1' | 'p2';
export type PlantFightInputAction = 'left' | 'right' | 'jump' | 'guard' | 'attack' | 'secondary' | 'special' | 'charge';

// Standard Gamepad indices identify physical positions, independently of the printed button symbols.
export const padButton = {
  south: 0, east: 1, west: 2, north: 3, leftShoulder: 4, rightShoulder: 5,
  select: 8, start: 9, up: 12, down: 13, left: 14, right: 15,
} as const;

export interface FightKeyLabel { code: string; label: string }
export interface FightControlAction {
  action: PlantFightInputAction;
  label: string;
  p1: FightKeyLabel[];
  p2: FightKeyLabel[];
  gamepad: number[];
  touchLabel: string;
  touchName: string;
}

// Input and on-screen legends share these bindings.
export const plantFightControlMap: FightControlAction[] = [
  { action: 'left', label: '左移', p1: [{ code: 'KeyA', label: 'A' }], p2: [{ code: 'ArrowLeft', label: '←' }], gamepad: [padButton.left], touchLabel: '←', touchName: '向左' },
  { action: 'right', label: '右移', p1: [{ code: 'KeyD', label: 'D' }], p2: [{ code: 'ArrowRight', label: '→' }], gamepad: [padButton.right], touchLabel: '→', touchName: '向右' },
  { action: 'jump', label: '跳躍', p1: [{ code: 'KeyW', label: 'W' }], p2: [{ code: 'ArrowUp', label: '↑' }], gamepad: [padButton.up, padButton.south], touchLabel: '跳', touchName: '跳躍' },
  { action: 'guard', label: '防守', p1: [{ code: 'KeyS', label: 'S' }], p2: [{ code: 'ArrowDown', label: '↓' }], gamepad: [padButton.down, padButton.leftShoulder], touchLabel: '防', touchName: '防守' },
  { action: 'attack', label: '連段', p1: [{ code: 'KeyF', label: 'F' }], p2: [{ code: 'Digit1', label: '1' }, { code: 'Numpad1', label: '小鍵盤 1' }], gamepad: [padButton.west], touchLabel: '連', touchName: '連段攻擊' },
  { action: 'secondary', label: '副攻', p1: [{ code: 'KeyG', label: 'G' }], p2: [{ code: 'Digit2', label: '2' }, { code: 'Numpad2', label: '小鍵盤 2' }], gamepad: [padButton.north], touchLabel: '副', touchName: '副攻' },
  { action: 'charge', label: '蓄氣', p1: [{ code: 'KeyR', label: 'R' }], p2: [{ code: 'Digit3', label: '3' }, { code: 'Numpad3', label: '小鍵盤 3' }], gamepad: [padButton.rightShoulder], touchLabel: '氣', touchName: '蓄積氣勢' },
  { action: 'special', label: '必殺', p1: [{ code: 'KeyH', label: 'H' }], p2: [{ code: 'Digit4', label: '4' }, { code: 'Numpad4', label: '小鍵盤 4' }], gamepad: [padButton.east], touchLabel: '必', touchName: '植物必殺技' },
];

export interface ProjectileAttackDefinition {
  motion: 'arc' | 'arc-slide' | 'ground' | 'gust';
  damage: number;
  speed: number;
  reach: number;
  launchHeight: number;
  verticalSpeed?: number;
  gravity?: number;
  knockback?: number;
}

export interface SpriteSheetDefinition {
  file: string;
  columns: 4;
  rows: 4;
  footAnchor: 'bottom-center';
  sourceFacing: 'left' | 'right';
  scale: number;
}

export interface BasicAttackDefinition {
  startupMs: number;
  activeMs: number;
  recoveryMs: number;
  hitStunMs: number;
  stepIn: number;
  advance: number;
  halfHeight: number;
  damage: number;
  knockback: number;
}

export interface SecondaryAttackDefinition {
  id: 'heart-boomerang' | 'cone-volley' | 'root-sweep' | 'branch-thrust' | 'drift-pod' | 'grass-claw' | 'leaf-whip' | 'drooping-whip' | 'leucaena-flurry' | 'prop-root-sweep' | 'silver-gust' | 'breathing-root' | 'fiber-fruit' | 'petal-fan' | 'pollen-cloud';
  name: string;
  cooldownMs: number;
  damage: number;
  reach: number;
  damageCap?: number;
  verticalReach?: number;
  melee?: { centerHeight: number; effect: string };
  strikeAtMs?: number;
  recoveryMs?: number;
  knockback?: number;
  projectile?: ProjectileAttackDefinition;
  multiHit?: { hits: number; intervalMs: number; damagePerHit: number; damageCap: number; finalKnockback: number };
  zoneDurationMs?: number;
  slowDurationMs?: number;
  zoneRadius?: number;
}

export interface RootArrayDefinition {
  hits: number;
  intervalMs: number;
  damagePerRoot: number;
  damageCap: number;
  spacing: number;
  verticalReach: number;
  slowMs: number;
}

export interface SpecialVolleyDefinition {
  shots: number;
  intervalMs: number;
  damagePerShot: number;
  damageCap: number;
  reach: number;
  speed: number;
}

export interface SpecialAttackDefinition {
  name: string;
  type: FighterSpecialType;
  energyCost: number;
  cooldownMs: number;
  volley?: SpecialVolleyDefinition;
  projectile?: ProjectileAttackDefinition;
  damage?: number;
  reach?: number;
  radius?: number;
  verticalReach?: number;
  knockback?: number;
  strikeAtMs?: number;
  durationMs?: number;
  bindDurationMs?: number;
  barrierDurationMs?: number;
  rootArray?: RootArrayDefinition;
  armorLayers?: number;
  armorDurationMs?: number;
}

export interface PlantFighter {
  id: keyof typeof basicStrikePoints;
  slug: string;
  name: string;
  scientificName: string;
  role: string;
  playstyle: string;
  sourceUrls: string[];
  spriteSheet: SpriteSheetDefinition;
  basicAttacks: Record<1 | 2 | 3, BasicAttackDefinition>;
  basicMoveNames: [string, string, string];
  special: SpecialAttackDefinition;
  secondary: SecondaryAttackDefinition;
  fact: string;
  speed: number;
}

// At 60 Hz the first active frames are 5, 7 and 10 respectively.
export const basicAttackDefinitions: Record<1 | 2 | 3, BasicAttackDefinition> = {
  1: { startupMs: 80, activeMs: 50, recoveryMs: 130, hitStunMs: 200, stepIn: 52, advance: 0, halfHeight: 10, damage: 4, knockback: 95 },
  2: { startupMs: 110, activeMs: 65, recoveryMs: 165, hitStunMs: 260, stepIn: 26, advance: 4, halfHeight: 14, damage: 5, knockback: 125 },
  3: { startupMs: 160, activeMs: 80, recoveryMs: 265, hitStunMs: 240, stepIn: 30, advance: 12, halfHeight: 16, damage: 7, knockback: 260 },
};

// Contact points for the three attack cells in atlas row 3, as percentages
// of a cell, measured forward from its center and upward from its baseline.
type StrikePoint = readonly [forward: number, height: number];
export const basicStrikePoints = {
  hibiscus: [[28, 47], [38, 58], [46, 61]],
  casuarina: [[34, 76], [46, 60], [29, 44]],
  lumnitzera: [[32, 58], [44, 68], [48, 39]],
  pittosporum: [[40, 62], [42, 52], [47, 60]],
  pongamia: [[46, 69], [46, 71], [44, 20]],
  dactyloctenium: [[36, 20], [38, 31], [48, 52]],
  crinum: [[22, 72], [47, 64], [47, 39]],
  'casuarina-long-branch': [[40, 40], [46, 69], [45, 51]],
  leucaena: [[41, 55], [45, 71], [46, 67]],
  rhizophora: [[46, 54], [47, 53], [47, 25]],
  heliotropium: [[39, 63], [45, 69], [42, 55]],
  avicennia: [[40, 55], [31, 54], [35, 27]],
  terminalia: [[45, 65], [43, 26], [45, 59]],
  thespesia: [[45, 64], [47, 61], [47, 44]],
  melaleuca: [[45, 72], [44, 64], [46, 63]],
} satisfies Record<string, readonly [StrikePoint, StrikePoint, StrikePoint]>;

// Neutral body silhouettes in cell percentages, relative to the foot anchor.
// Back and front are distances along the facing axis. Decorative leaves are outside the core.
export type HurtRegion = readonly [back: number, front: number, bottom: number, top: number];
interface FighterHurtProfile {
  body: HurtRegion;
  head: HurtRegion;
  leadHand?: readonly [front: number, bottom: number, top: number];
}
export const fighterHurtProfiles: Record<keyof typeof basicStrikePoints, FighterHurtProfile> = {
  hibiscus:                { body: [17, 17, 3, 62], head: [7, 19, 62, 85], leadHand: [34, 44, 58] },
  casuarina:               { body: [16, 16, 3, 62], head: [8, 18, 62, 85], leadHand: [28, 44, 52] },
  lumnitzera:              { body: [25, 25, 6, 58], head: [9, 23, 58, 83] },
  pittosporum:             { body: [17, 17, 3, 62], head: [8, 20, 62, 85] },
  pongamia:                { body: [15, 16, 4, 65], head: [8, 15, 65, 86] },
  dactyloctenium:          { body: [18, 18, 6, 48], head: [8, 20, 48, 77] },
  crinum:                  { body: [13, 16, 4, 61], head: [5, 16, 61, 81] },
  'casuarina-long-branch': { body: [12, 13, 5, 64], head: [4, 16, 64, 89] },
  leucaena:                { body: [14, 15, 5, 60], head: [7, 15, 60, 82] },
  rhizophora:              { body: [24, 24, 6, 54], head: [9, 17, 54, 78] },
  heliotropium:            { body: [14, 17, 4, 63], head: [6, 17, 63, 85] },
  avicennia:               { body: [17, 18, 4, 57], head: [7, 17, 57, 77] },
  terminalia:              { body: [16, 16, 6, 59], head: [8, 15, 59, 80] },
  thespesia:               { body: [16, 17, 4, 62], head: [6, 16, 62, 82] },
  melaleuca:               { body: [15, 18, 4, 62], head: [6, 16, 62, 83] },
};

export const plantFightRoster: PlantFighter[] = [
  {
    id: 'hibiscus', slug: 'hibiscus-tiliaceus', name: '黃槿', scientificName: 'Hibiscus tiliaceus', role: '守護型', playstyle: '心葉回旋牽制對手，心葉風盾適合在近身交手時守住節奏。',
    sourceUrls: [
      'https://nativetree.forest.gov.tw/Tree/Info/bb5215fe23c840dab82e470de9bbcc7d',
      'https://hctbg.tfri.gov.tw/view.php?id=136&theme=web_structure',
    ],
    spriteSheet: { file: 'hibiscus-sheet-m2.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: .975 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['心葉點擊', '葉盾橫掃', '海風終結'],
    special: { name: '心葉風盾', type: 'shield', energyCost: 40, cooldownMs: 1200 },
    secondary: { id: 'heart-boomerang', name: '心葉回旋', cooldownMs: 2200, damage: 4, reach: 260 },
    fact: '黃槿耐海風與鹽霧，常見於海岸林。心形葉背可見灰白色細毛。',
    speed: 310,
  },
  {
    id: 'casuarina', slug: 'casuarina-equisetifolia', name: '木麻黃', scientificName: 'Casuarina equisetifolia', role: '突擊型', playstyle: '用飛砂突進快速貼近，毬果速射則能補上遠距離壓力。',
    sourceUrls: [
      'https://hctbg.tfri.gov.tw/view.php?font-size=s&id=3378&subtheme=&theme=plants',
      'https://www.wra.gov.tw/NewsRiverNoun_Content.aspx?n=25142&s=2258',
    ],
    spriteSheet: { file: 'casuarina-sheet-m2.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'left', scale: .986 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['節枝快拳', '飛砂肘擊', '毬果重擊'],
    special: { name: '飛砂突進', type: 'dash', energyCost: 40, cooldownMs: 1400 },
    secondary: { id: 'cone-volley', name: '毬果速射', cooldownMs: 1900, damage: 5, damageCap: 8, reach: 520 },
    fact: '木麻黃細枝由節段組成，林帶能減弱海風與飛砂。',
    speed: 330,
  },
  {
    id: 'lumnitzera', slug: 'lumnitzera-racemosa', name: '欖李', scientificName: 'Lumnitzera racemosa', role: '控場型', playstyle: '屈膝根掃只打低位。穩泥纏根可綁住地面對手，正面防守可擋下束縛。',
    sourceUrls: [
      'https://www.forest.gov.tw/file/18669',
      'https://activity.dbnsa.gov.tw/ee/Article.aspx?Lang=1&Arti=05004204',
    ],
    spriteSheet: { file: 'lumnitzera-sheet-m3.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.02 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['潮泥根擊', '屈膝橫掃', '濕地根壓'],
    special: { name: '穩泥纏根', type: 'snare', energyCost: 40, cooldownMs: 1800 },
    secondary: { id: 'root-sweep', name: '屈膝根掃', cooldownMs: 1900, damage: 8, knockback: 150, reach: 112, verticalReach: 28, melee: { centerHeight: 22, effect: 'root-sweep-effect' }, strikeAtMs: 265 },
    fact: '欖李生長於潮間帶，屈膝根能協助呼吸並穩固底泥。',
    speed: 285,
  },
  {
    id: 'pittosporum', slug: 'pittosporum-tobira', name: '海桐花', scientificName: 'Pittosporum tobira', role: '遠距型', playstyle: '木枝突刺掌握中距，紅籽連射可持續逼迫遠處的對手。',
    sourceUrls: [
      'https://www.wra.gov.tw/NewsRiverNoun_Content.aspx?n=25142&s=2299',
      'https://ari.kinmen.gov.tw/cp.aspx?Create=1&n=9EF8EEFFEA78E493',
    ],
    spriteSheet: { file: 'pittosporum-sheet-m3.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'left', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['木枝點刺', '花枝橫擊', '突枝重刺'],
    special: {
      name: '紅籽連射', type: 'seed', energyCost: 40, cooldownMs: 2200,
      volley: { shots: 3, intervalMs: 190, damagePerShot: 4, damageCap: 9, reach: 760, speed: 585 },
    },
    secondary: { id: 'branch-thrust', name: '木枝突刺', cooldownMs: 2100, damage: 8, reach: 185, verticalReach: 62, melee: { centerHeight: 136, effect: 'twig-thrust-effect' }, strikeAtMs: 235 },
    fact: '海桐花成熟果實裂開會露出紅色種子，鳥類取食可協助散布。',
    speed: 305,
  },
  {
    id: 'pongamia', slug: 'pongamia-pinnata', name: '水黃皮', scientificName: 'Pongamia pinnata (L.) Pierre', role: '漂莢型', playstyle: '漂莢以弧線飛行，必殺落地後會滑行一段距離。',
    sourceUrls: [
      'https://www.wra.gov.tw/NewsRiverNoun_Content.aspx?n=25142&s=2263',
      'https://www.ntsec.gov.tw/article/detail.aspx?a=1455',
    ],
    spriteSheet: { file: 'pongamia-sheet-m4a.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['羽葉掃擊', '莢果拳', '落莢重擊'],
    special: {
      name: '漂莢彈', type: 'pod-slide', energyCost: 40, cooldownMs: 2100, durationMs: 880, strikeAtMs: 100,
      projectile: { motion: 'arc-slide', damage: 12, speed: 440, reach: 680, launchHeight: 48, verticalSpeed: 300, gravity: 760, knockback: 110 },
    },
    secondary: {
      id: 'drift-pod', name: '漂莢投擲', cooldownMs: 1950, damage: 7, reach: 560, strikeAtMs: 150,
      projectile: { motion: 'arc', damage: 7, speed: 520, reach: 560, launchHeight: 62, verticalSpeed: 370, gravity: 860, knockback: 70 },
    },
    fact: '水黃皮羽狀複葉成列，成熟的扁平莢果可漂浮並隨水流散布。',
    speed: 325,
  },
  {
    id: 'dactyloctenium', slug: 'dactyloctenium-aegyptium', name: '龍爪茅', scientificName: 'Dactyloctenium aegyptium (L.) Willd.', role: '低地急襲型', playstyle: '低姿態龍爪穗落斬攻擊地面，爪穗砂旋沿地面向前推進。',
    sourceUrls: [
      'https://kmweb.moa.gov.tw/techcd/%E4%BD%9C%E7%89%A9%E7%97%85%E8%9F%B2%E5%AE%B3%E8%88%87%E8%82%A5%E5%9F%B9%E7%AE%A1%E7%90%86%E6%8A%80%E8%A1%93%E8%B3%87%E6%96%99/ebook/fthescd/%E7%A6%BE%E6%9C%AC%E7%A7%91/%E7%A6%BE%E6%9C%AC%E7%A7%91_%E5%9F%83%E5%8F%8A%E6%8C%87%E6%A2%B3%E8%8C%85.htm',
      'https://public.acri.gov.tw/lawnweed/Lw916.htm',
    ],
    spriteSheet: { file: 'dactyloctenium-sheet-m4a.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: .96 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['草葉掃擊', '低踢', '爪穗刺擊'],
    special: {
      name: '爪穗砂旋', type: 'sand-whirl', energyCost: 40, cooldownMs: 1900, durationMs: 820, strikeAtMs: 100,
      projectile: { motion: 'ground', damage: 12, speed: 430, reach: 470, launchHeight: 38, knockback: 150 },
    },
    secondary: {
      id: 'grass-claw', name: '龍爪穗落斬', cooldownMs: 1850, damage: 8, reach: 122, verticalReach: 30, strikeAtMs: 290, recoveryMs: 670, knockback: 155,
      melee: { centerHeight: 22, effect: 'grass-claw-effect' },
    },
    fact: '龍爪茅的數枚指狀穗從莖頂放射伸出，外形像張開的爪。',
    speed: 365,
  },
  {
    id: 'crinum', slug: 'crinum-asiaticum', name: '文殊蘭', scientificName: 'Crinum asiaticum L.', role: '葉鞭型', playstyle: '帶葉鞭擊中較高位置，香花風環則能覆蓋近身範圍。',
    sourceUrls: [
      'https://www.stsp.gov.tw/STSIPA_UPLOAD/AboutUs/1191219280078.pdf',
      'https://kmweb.moa.gov.tw/subject/subject.php?id=37674',
    ],
    spriteSheet: { file: 'crinum-sheet-m4a.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['長葉劈擊', '花莖點刺', '葉片迴旋'],
    special: {
      name: '香花風環', type: 'petal-ring', energyCost: 40, cooldownMs: 2200, durationMs: 580, strikeAtMs: 140,
      damage: 11, radius: 205, verticalReach: 150, knockback: 270,
    },
    secondary: {
      id: 'leaf-whip', name: '帶葉鞭擊', cooldownMs: 2350, damage: 9, reach: 242, verticalReach: 104, strikeAtMs: 310, recoveryMs: 900, knockback: 120,
      melee: { centerHeight: 150, effect: 'leaf-whip-effect' },
    },
    fact: '文殊蘭寬長的帶狀葉叢生，花莖頂端開出細長白色芳香花瓣。',
    speed: 290,
  },
  {
    id: 'casuarina-long-branch', slug: 'casuarina-long-branch', name: '木麻黃（長枝）', scientificName: 'Casuarina sp.', role: '長枝鞭型', playstyle: '垂枝長鞭射程遠、收招慢。長枝風鞭需要蓄力，起手時被打中就會中斷。',
    sourceUrls: [
      'https://hctbg.tfri.gov.tw/view.php?font-size=s&id=3378&subtheme=&theme=plants',
      'https://www.wra.gov.tw/NewsRiverNoun_Content.aspx?n=25142&s=2258',
    ],
    spriteSheet: { file: 'casuarina-long-branch-sheet-m4a.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: .99 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['垂枝抽擊', '節枝點刺', '回掃重擊'],
    special: {
      name: '長枝風鞭', type: 'branch-gale', energyCost: 40, cooldownMs: 2450, durationMs: 900, strikeAtMs: 540,
      damage: 16, reach: 332, verticalReach: 160, knockback: 350,
    },
    secondary: {
      id: 'drooping-whip', name: '垂枝長鞭', cooldownMs: 2500, damage: 10, reach: 286, verticalReach: 110, strikeAtMs: 420, recoveryMs: 960, knockback: 180,
      melee: { centerHeight: 153, effect: 'branch-whip-effect' },
    },
    fact: '這個導覽點位僅確認到木麻黃屬；「長枝」描述地圖上的細長下垂小枝外觀。',
    speed: 300,
  },
  {
    id: 'leucaena', slug: 'leucaena-leucocephala', name: '銀合歡', scientificName: 'Leucaena leucocephala (Lam.) de Wit', role: '羽葉連刺型', playstyle: '羽葉連刺可分拍命中；速生蔓延命中後能暫時纏住近身對手。',
    sourceUrls: [
      'https://www.marine.gov.tw/zh_tw/conservation/biolist/%E9%8A%80%E5%90%88%E6%AD%A1-80228310',
      'https://www.agriculture.taichung.gov.tw/12889/13054/13102/841175/2380915/2414299/post',
    ],
    spriteSheet: { file: 'leucaena-sheet-m4b.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['羽葉拍擊', '球花點刺', '長莢直刺'],
    special: { name: '速生蔓延', type: 'growth-snare', energyCost: 40, cooldownMs: 2400, durationMs: 560, strikeAtMs: 210, damage: 10, reach: 184, verticalReach: 84, knockback: 72, bindDurationMs: 1080 },
    secondary: {
      id: 'leucaena-flurry', name: '羽葉連刺', cooldownMs: 2050, damage: 3, reach: 126, verticalReach: 84, strikeAtMs: 145, recoveryMs: 620,
      melee: { centerHeight: 118, effect: 'leucaena-flurry-effect' },
      multiHit: { hits: 3, intervalMs: 135, damagePerHit: 3, damageCap: 8, finalKnockback: 158 },
    },
    fact: '銀合歡的二回羽狀複葉由細小葉片組成，白色小花聚成球形；在臺灣屬需管理的外來入侵植物。',
    speed: 318,
  },
  {
    id: 'rhizophora', slug: 'rhizophora-stylosa', name: '紅海欖', scientificName: 'Rhizophora stylosa Griff.', role: '支柱根重擊型', playstyle: '支柱根橫掃壓制近身，拱根壁能攔截迎面飛來的攻擊。',
    sourceUrls: [
      'https://activity.dbnsa.gov.tw/ee/Article.aspx?Arti=05004202&Lang=1',
      'https://www.wra.gov.tw/NewsRiverNoun_Content.aspx?n=25142&s=2289',
      'https://www.oca.gov.tw/ch/home.jsp?id=344&parentpath=0%2C295%2C342',
    ],
    spriteSheet: { file: 'rhizophora-sheet-m4b.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['支柱根推', '胎生苗刺', '拱根重擊'],
    special: { name: '拱根壁', type: 'root-wall', energyCost: 40, cooldownMs: 2500, durationMs: 760, strikeAtMs: 270, damage: 9, reach: 150, verticalReach: 160, knockback: 195, barrierDurationMs: 2600 },
    secondary: { id: 'prop-root-sweep', name: '支柱根橫掃', cooldownMs: 2200, damage: 10, reach: 158, verticalReach: 92, melee: { centerHeight: 54, effect: 'prop-root-sweep-effect' }, strikeAtMs: 410, recoveryMs: 930, knockback: 235 },
    fact: '紅海欖的枝幹長出拱形支柱根；胎生苗可在母株上萌發，支柱根也能固定泥灘並形成生物棲地。',
    speed: 275,
  },
  {
    id: 'heliotropium', slug: 'heliotropium-foertherianum', name: '白水木', scientificName: 'Heliotropium foertherianum Diane & Hilger', role: '銀葉反照型', playstyle: '銀葉風刃可從遠處出手，銀葉反照能反彈迎面攻擊。',
    sourceUrls: [
      'https://hctbg.tfri.gov.tw/view.php?font-size=s&id=3771&subtheme=&theme=plants',
      'https://theme.forest.gov.tw/forestplant/info/000055',
    ],
    spriteSheet: { file: 'heliotropium-sheet-m4b.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['銀葉拍擊', '蠍尾花鞭', '葉叢合擊'],
    special: { name: '銀葉反照', type: 'leaf-reflect', energyCost: 40, cooldownMs: 2200, durationMs: 1000 },
    secondary: {
      id: 'silver-gust', name: '銀葉風刃', cooldownMs: 1950, damage: 7, reach: 340, strikeAtMs: 135,
      projectile: { motion: 'gust', damage: 7, speed: 420, reach: 340, launchHeight: 140, knockback: 92 },
    },
    fact: '白水木枝端密生覆有銀白色細毛的葉片，白色小花排列成彎曲的蠍尾狀花序。',
    speed: 308,
  },
  {
    id: 'avicennia', slug: 'avicennia-marina', name: '海茄冬', scientificName: 'Avicennia marina (Forssk.) Vierh.', role: '呼吸根陣型', playstyle: '鉛筆根突刺命中會減速；呼吸根陣在地面分拍突起。',
    sourceUrls: [
      'https://www.taiwan.nps.gov.tw/home/zh-tw/eco-gallery/21653.html',
      'https://www.oca.gov.tw/ch/home.jsp?id=344&parentpath=0%2C295%2C342',
    ],
    spriteSheet: { file: 'avicennia-sheet-m4b.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['灰葉拍擊', '單根突刺', '群根擊地'],
    special: {
      name: '呼吸根陣', type: 'root-array', energyCost: 40, cooldownMs: 2550, durationMs: 1110, strikeAtMs: 280,
      rootArray: { hits: 3, intervalMs: 280, damagePerRoot: 4, damageCap: 9, spacing: 62, verticalReach: 56, slowMs: 690 },
    },
    secondary: { id: 'breathing-root', name: '鉛筆根突刺', cooldownMs: 1950, damage: 7, reach: 160, verticalReach: 40, strikeAtMs: 360, recoveryMs: 720, knockback: 98, slowDurationMs: 1050 },
    fact: '海茄冬的灰綠色葉片成對生長，泥面周圍常有鉛筆狀呼吸根，枝端開橘黃色小花。',
    speed: 292,
  },
  {
    id: 'terminalia', slug: 'terminalia-catappa', name: '欖仁樹', scientificName: 'Terminalia catappa L.', role: '層冠落果型', playstyle: '纖果以高弧線投擲，層傘落葉風可清除周圍飛行物。',
    sourceUrls: [
      'https://www.wra.gov.tw/NewsRiverNoun_Content.aspx?n=25142&s=2345',
      'https://nativetree.forest.gov.tw/Tree/Info/895d8e80b81e468ca81f1016f904a3df',
    ],
    spriteSheet: { file: 'terminalia-sheet-m4c.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['層枝敲擊', '落葉斬', '纖果撞擊'],
    special: { name: '層傘落葉風', type: 'leaf-vortex', energyCost: 40, cooldownMs: 2300, durationMs: 720, strikeAtMs: 160, damage: 10, radius: 210, verticalReach: 150, knockback: 250 },
    secondary: {
      id: 'fiber-fruit', name: '纖果重擲', cooldownMs: 2200, damage: 8, reach: 520, strikeAtMs: 140, recoveryMs: 650,
      projectile: { motion: 'arc', damage: 8, speed: 450, reach: 520, launchHeight: 150, verticalSpeed: 420, gravity: 860, knockback: 92 },
    },
    fact: '欖仁樹的側枝層層水平展開成傘狀樹冠；大葉片落葉前常轉黃、橙或紅，纖維果可隨海水漂散。',
    speed: 296,
  },
  {
    id: 'thespesia', slug: 'thespesia-populnea', name: '截萼黃槿', scientificName: 'Thespesia populnea (L.) Sol. ex Corrêa', role: '轉色花爆型', playstyle: '紅黃花瓣扇擊分成三拍，黃紅花爆有明顯預兆，適合抓落點。',
    sourceUrls: [
      'https://theme.forest.gov.tw/forestplant/info/000018',
      'https://taitung.forest.gov.tw/0001020',
    ],
    spriteSheet: { file: 'thespesia-sheet-m4c.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['尖葉刺擊', '黃花拍擊', '紅花旋斬'],
    special: { name: '黃紅花爆', type: 'flower-bloom', energyCost: 40, cooldownMs: 2500, durationMs: 900, strikeAtMs: 520, damage: 13, reach: 235, verticalReach: 145, knockback: 245 },
    secondary: {
      id: 'petal-fan', name: '紅黃花瓣斬', cooldownMs: 2100, damage: 3, reach: 205, verticalReach: 120, strikeAtMs: 170, recoveryMs: 720, knockback: 26,
      melee: { centerHeight: 124, effect: 'petal-fan-effect' },
      multiHit: { hits: 3, intervalMs: 115, damagePerHit: 3, damageCap: 8, finalKnockback: 148 },
    },
    fact: '截萼黃槿的心形葉片尖端延長成尖尾；黃色花朵會逐漸轉紅，平截的杯狀花萼是辨識線索。',
    speed: 310,
  },
  {
    id: 'melaleuca', slug: 'melaleuca-leucadendra', name: '白千層', scientificName: 'Melaleuca leucadendra (L.) L.', role: '白層護甲型', playstyle: '白層護甲消耗三層減傷；瓶刷花粉雲可延緩進場者。',
    sourceUrls: [
      'https://hctbg.tfri.gov.tw/view.php?id=3623&subtheme=&theme=plants',
      'https://www.forest.gov.tw/0005016',
    ],
    spriteSheet: { file: 'melaleuca-sheet-m4c.webp', columns: 4, rows: 4, footAnchor: 'bottom-center', sourceFacing: 'right', scale: 1.0 },
    basicAttacks: basicAttackDefinitions,
    basicMoveNames: ['花穗點刺', '樹皮護拳', '枝葉回擊'],
    special: { name: '白層護甲', type: 'bark-armor', energyCost: 40, cooldownMs: 3100, durationMs: 760, armorLayers: 3, armorDurationMs: 3400 },
    secondary: { id: 'pollen-cloud', name: '瓶刷花粉散射', cooldownMs: 2300, damage: 5, reach: 250, recoveryMs: 900, zoneDurationMs: 1450, slowDurationMs: 850, zoneRadius: 88, verticalReach: 128 },
    fact: '白千層的灰白樹皮會分層柔軟剝落；狹長葉間密集生長瓶刷狀白花序，可吸引訪花昆蟲。',
    speed: 280,
  },
];
