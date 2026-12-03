import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { basicAttackDefinitions, plantFightControlMap, plantFightRoster } from '../src/lib/plantFightData';
import { getBasicStrikeBox, getFighterHurtboxes, getForwardStrikeBox, getGroundJabStepIn, getRoundOutcome, getStrikeContact, isGroundedFighter, overlapsForwardHitbox, reserveDamageWithinCap, resolveBodyCollision, separateLanding } from '../src/lib/plantFightMath';

const fightArtDirectory = join(process.cwd(), 'public', 'fight-art');
const guidePlants = JSON.parse(readFileSync(join(process.cwd(), 'src', 'data', 'plants.json'), 'utf8')) as Array<{ slug: string; status: string; order: number }>;
const publishedGuideSlugs = guidePlants.filter(({ status }) => status === 'published').map(({ slug }) => slug);
const fightSlugs = plantFightRoster.map(({ slug }) => slug);
assert.equal(new Set(fightSlugs).size, fightSlugs.length, 'every plant-guide slug may appear only once in the fight roster');
assert.deepEqual([...fightSlugs].sort(), [...publishedGuideSlugs].sort(), 'the complete fight roster must map every published plant-guide slug exactly once');

for (const fighter of plantFightRoster) {
  const spritePath = join(fightArtDirectory, fighter.spriteSheet.file);
  const provenancePath = `${spritePath}.json`;
  assert.ok(existsSync(spritePath), `${fighter.name} sprite sheet must exist in public/fight-art`);
  assert.ok(existsSync(provenancePath), `${fighter.name} sprite sheet must keep its provenance manifest`);
  const webp = readFileSync(spritePath);
  assert.equal(webp.toString('ascii', 0, 4), 'RIFF', `${fighter.name} sprite sheet must use the WebP container`);
  assert.equal(webp.toString('ascii', 8, 12), 'WEBP', `${fighter.name} sprite sheet must identify itself as WebP`);
  const metadata = await sharp(spritePath).metadata();
  assert.equal(metadata.format, 'webp', `${fighter.name} sprite sheet must decode as WebP`);
  assert.ok((metadata.width ?? 0) > 0 && (metadata.height ?? 0) > 0, `${fighter.name} sprite sheet must have nonzero dimensions`);
  const { data: decodedPixels } = await sharp(spritePath).raw().toBuffer({ resolveWithObject: true });
  assert.ok(decodedPixels.length > 0, `${fighter.name} sprite sheet must fully decode`);
  const provenance = JSON.parse(readFileSync(provenancePath, 'utf8')) as {
    generator?: string;
    prompt?: string;
    sourceFile?: string;
    conversion?: { format?: string; quality?: number; alphaQuality?: number };
  };
  assert.ok(provenance.generator && provenance.prompt, `${fighter.name} sprite provenance must include its generator and prompt`);
  assert.ok(provenance.sourceFile && existsSync(join(process.cwd(), provenance.sourceFile)), `${fighter.name} original art must remain archived`);
  assert.deepEqual(provenance.conversion && {
    format: provenance.conversion.format,
    quality: provenance.conversion.quality,
    alphaQuality: provenance.conversion.alphaQuality,
  }, { format: 'WebP', quality: 95, alphaQuality: 100 }, `${fighter.name} optimized art must record its conversion settings`);
}
assert.ok(existsSync(join(fightArtDirectory, 'arena-pixel.webp')), 'the coastal arena background must be present in public/fight-art');
const arenaProvenancePath = join(fightArtDirectory, 'arena-pixel.webp.json');
assert.ok(existsSync(arenaProvenancePath), 'the coastal arena background must keep its provenance manifest');
const arenaProvenance = JSON.parse(readFileSync(arenaProvenancePath, 'utf8')) as { generator?: string; prompt?: string; sourceFile?: string };
assert.ok(arenaProvenance.generator && arenaProvenance.prompt, 'the coastal arena provenance must keep its generator and prompt');
assert.ok(arenaProvenance.sourceFile && existsSync(join(process.cwd(), arenaProvenance.sourceFile)), 'the coastal arena original must remain archived');

const gap = 80;

assert.deepEqual(resolveBodyCollision({ p1: 100, p2: 200 }, { p1: 160, p2: 200 }, gap), { p1: 120, p2: 200 }, 'P1 contact must not move a stationary P2');
assert.deepEqual(resolveBodyCollision({ p1: 300, p2: 100 }, { p1: 300, p2: 260 }, gap), { p1: 300, p2: 220 }, 'P2 contact must not move a stationary P1');
assert.deepEqual(resolveBodyCollision({ p1: 100, p2: 300 }, { p1: 260, p2: 140 }, gap), { p1: 160, p2: 240 }, 'simultaneous approach must preserve the collider gap');
assert.deepEqual(resolveBodyCollision({ p1: 100, p2: 200 }, { p1: 50, p2: 250 }, gap), { p1: 50, p2: 250 }, 'movement away from contact must remain unrestricted');
assert.deepEqual(resolveBodyCollision({ p1: 100, p2: 180 }, { p1: 107, p2: 185 }, gap), { p1: 105, p2: 185 }, 'a faster pursuer must not freeze the player moving away');
assert.deepEqual(resolveBodyCollision({ p1: 180, p2: 100 }, { p1: 173, p2: 95 }, gap), { p1: 175, p2: 95 }, 'the forward player must also escape when moving left');
assert.deepEqual(separateLanding({ p1: 300, p2: 310 }, 'p2', gap, 58, 700, true), { p1: 300, p2: 380 }, 'landing overlap only displaces the jumper');
assert.deepEqual(separateLanding({ p1: 695, p2: 690 }, 'p1', gap, 58, 700, true), { p1: 610, p2: 690 }, 'a corner landing returns the jumper to the available side');

const groundedP1 = { x: 0, y: 0, facing: 1 as const };
for (const [facing, targetFacing] of [[1, -1], [-1, 1]] as const) {
  const attacker = { x: 400, y: 40, facing, fighter: plantFightRoster.find(fighter => fighter.id === 'rhizophora')! };
  const defender = { facing: targetFacing, fighter: plantFightRoster.find(fighter => fighter.id === 'pongamia')! };
  const strike = getBasicStrikeBox(attacker, 1, 200);
  const contactAt = (distance: number, lift: number) => getStrikeContact(strike,
    getFighterHurtboxes({ ...defender, x: attacker.x + facing * distance, y: attacker.y + lift }, 200), facing);
  // At this sprite size the root extends 92 px and the defender's torso projects 32 px.
  assert.deepEqual(contactAt(124, 0), { x: attacker.x + facing * 92, y: 148 }, 'the root tip can graze the facing edge');
  assert.equal(contactAt(124.01, 0), undefined, 'a fractional gap between tip and torso is a miss');
  assert.equal(contactAt(124, 110)?.y, 158, 'the lower edge of an airborne body can graze the top of the strike');
  assert.equal(contactAt(124, 110.01), undefined, 'a fighter who clears the strike evades it');
  assert.equal(contactAt(-124, 0), undefined, 'the strike has no reach behind its owner');
}

const leafFighter = plantFightRoster.find(fighter => fighter.id === 'hibiscus')!;
const leafFinisher = getBasicStrikeBox({ ...groundedP1, x: 371.123, fighter: leafFighter }, 3, 285);
const leafContact = (x: number) => getStrikeContact(leafFinisher, getFighterHurtboxes({ x, y: 0, facing: -1, fighter: leafFighter, action: 'attack' }, 285), 1);
assert.ok(leafContact(563.74175), 'coincident fractional edges still touch after mirroring the head');
assert.equal(leafContact(563.75175), undefined, 'a real 0.01 px gap is still a miss');

const fistFighter = plantFightRoster.find(fighter => fighter.id === 'casuarina')!;
for (const [facing, targetFacing] of [[1, -1], [-1, 1]] as const) {
  const target = { x: facing * 195, y: 0, facing: targetFacing, fighter: fistFighter };
  const afterStep = { x: facing * leafFighter.basicAttacks[1].stepIn, y: 0, facing, fighter: leafFighter };
  const jab = getBasicStrikeBox(afterStep, 1, 285);
  assert.ok(getStrikeContact(jab, getFighterHurtboxes(target, 285), facing), 'the leaf meets the extended fist at the pictured gap');
  assert.equal(getStrikeContact({ ...jab, bottom: 160 }, getFighterHurtboxes(target, 285), facing), undefined, 'the space above the extended fist is clear');
  assert.equal(getStrikeContact(jab, getFighterHurtboxes({ ...target, x: facing * 220 }, 285), facing), undefined, 'a step back takes the fist out of range');
}

for (const attacker of plantFightRoster) {
  for (const defender of plantFightRoster) {
    const stride = getGroundJabStepIn(attacker, 285, defender, 285);
    for (const [facing, targetFacing] of [[1, -1], [-1, 1]] as const) {
      const jab = getBasicStrikeBox({ x: 400 + facing * stride, y: 0, facing, fighter: attacker }, 1, 285);
      for (const distance of [195.633, 198]) {
        const target = { x: 400 + facing * distance, y: 0, facing: targetFacing, fighter: defender };
        assert.ok(getStrikeContact(jab, getFighterHurtboxes(target, 285), facing),
          `${attacker.name}'s standing jab must reach ${defender.name} from ${distance} facing ${facing}`);
      }
    }
  }
}

// Even the lowest standing fighter must be reachable at ground body contact.
for (const attacker of plantFightRoster) {
  for (const step of [1, 2, 3] as const) {
    const strike = getBasicStrikeBox({ ...groundedP1, fighter: attacker }, step, 285);
    for (const target of plantFightRoster) {
      const hurt = getFighterHurtboxes({ x: gap, y: 0, facing: -1, fighter: target }, 285);
      assert.ok(getStrikeContact(strike, hurt, 1), `${attacker.name} step ${step} must reach a standing ${target.name} at point blank`);
    }
  }
}

assert.deepEqual(Object.values(basicAttackDefinitions).map(({ startupMs }) => Math.ceil(startupMs * 60 / 1000)), [5, 7, 10], 'first damaging frame of each basic attack at 60 Hz');
assert.deepEqual(Object.values(basicAttackDefinitions).map(({ damage }) => damage), [4, 5, 7], 'basic damage must remain at the demo values');
assert.equal(getRoundOutcome(0, 0), 'draw', 'same-frame KOs must replay the round');
assert.equal(getRoundOutcome(50, 50), 'draw', 'equal health on timeout must replay the round');
assert.equal(getRoundOutcome(0, 1), 'p2');
assert.equal(getRoundOutcome(81, 80), 'p1');

assert.equal(reserveDamageWithinCap(5, 0, 8), 5, 'the first Casuarina cone may deal its full damage');
assert.equal(reserveDamageWithinCap(5, 5, 8), 3, 'the second cone must respect the shared volley damage cap');
assert.equal(reserveDamageWithinCap(5, 8, 8), 0, 'a volley cannot exceed its total damage cap');
assert.equal(plantFightRoster.find(({ id }) => id === 'hibiscus')?.secondary?.id, 'heart-boomerang');
assert.equal(plantFightRoster.find(({ id }) => id === 'casuarina')?.secondary?.id, 'cone-volley');
assert.equal(reserveDamageWithinCap(4, 0, 9), 4, 'the first Pittosporum seed may deal its full damage');
assert.equal(reserveDamageWithinCap(4, 4, 9), 4, 'the second seed may also deal its full damage');
assert.equal(reserveDamageWithinCap(4, 8, 9), 1, 'the third seed is limited by the shared 9 point cap');
assert.equal(reserveDamageWithinCap(4, 9, 9), 0, 'a seed volley cannot exceed its total damage cap');

for (const fighter of plantFightRoster) {
  assert.ok(fighter.slug && fighter.sourceUrls.length > 0, `${fighter.name} must include a guide slug and evidence sources`);
  assert.equal(fighter.spriteSheet.columns, 4);
  assert.equal(fighter.spriteSheet.rows, 4);
  assert.equal(fighter.spriteSheet.footAnchor, 'bottom-center');
  assert.equal(fighter.basicMoveNames.length, 3);
  assert.equal(fighter.basicAttacks, basicAttackDefinitions);
  assert.ok(fighter.secondary.name && fighter.special.name);
  assert.ok(fighter.playstyle.trim().length > 0, `${fighter.name} must explain its fight style in character select`);
}

assert.equal(plantFightControlMap.length, 8, 'keyboard, touch, and help legends must share all eight combat actions');
const fightKeyCodes = plantFightControlMap.flatMap(({ p1, p2 }) => [...p1, ...p2].map(({ code }) => code));
assert.equal(new Set(fightKeyCodes).size, fightKeyCodes.length, 'each keyboard key must map to only one action');
assert.deepEqual(plantFightControlMap.find(({ action }) => action === 'attack')?.p2.map(({ code }) => code), ['Digit1', 'Numpad1'], 'P2 attack must work from both number row and numpad');
assert.deepEqual(plantFightControlMap.find(({ action }) => action === 'secondary')?.p2.map(({ code }) => code), ['Digit2', 'Numpad2'], 'P2 secondary must work from both number row and numpad');
assert.deepEqual(plantFightControlMap.find(({ action }) => action === 'special')?.p2.map(({ code }) => code), ['Digit4', 'Numpad4'], 'P2 special must work from both number row and numpad');

const rootSweep = plantFightRoster.find(({ id }) => id === 'lumnitzera')!.secondary;
assert.equal(rootSweep.id, 'root-sweep');
assert.equal(rootSweep.damage, 8);
const sweep = getForwardStrikeBox(groundedP1, 36, rootSweep.reach, rootSweep.melee!.centerHeight, rootSweep.verticalReach!);
const sweptTarget = plantFightRoster.find(fighter => fighter.id === 'pongamia')!;
const sweepContact = (x: number, y: number) => getStrikeContact(sweep, getFighterHurtboxes({ x, y, facing: -1, fighter: sweptTarget }, 200), 1);
assert.deepEqual(sweepContact(180, 28), { x: 148, y: 36 }, 'the outermost root grazes the lifted foot');
assert.equal(sweepContact(180, 28.01), undefined, 'lifting above the root clears it');
assert.equal(sweepContact(180.01, 28), undefined, 'stepping beyond the root clears it');
assert.equal(overlapsForwardHitbox(groundedP1, { x: -40, y: 0, facing: 1 }, 36, 110), false, 'a dash special cannot hit behind the attacker');
assert.equal(isGroundedFighter(0, 0), true, 'root snare can bind a grounded fighter');
assert.equal(isGroundedFighter(0, 565), false, 'root snare must not bind a fighter starting a jump');
assert.equal(isGroundedFighter(1.01, 0), false, 'root snare requires feet on the ground');

const redSeedVolley = plantFightRoster.find(({ id }) => id === 'pittosporum')!.special.volley;
assert.deepEqual(redSeedVolley && { shots: redSeedVolley.shots, damageCap: redSeedVolley.damageCap }, { shots: 3, damageCap: 9 });

const pongamia = plantFightRoster.find(({ id }) => id === 'pongamia')!;
assert.equal(pongamia.slug, 'pongamia-pinnata');
assert.equal(pongamia.secondary.id, 'drift-pod');
assert.equal(pongamia.secondary.projectile?.motion, 'arc', 'Pongamia secondary should travel in a visible arc');
assert.equal(pongamia.special.type, 'pod-slide');
assert.equal(pongamia.special.projectile?.motion, 'arc-slide', 'Pongamia special should transition from arc to ground slide');

const dactyloctenium = plantFightRoster.find(({ id }) => id === 'dactyloctenium')!;
assert.equal(dactyloctenium.secondary.id, 'grass-claw');
assert.ok((dactyloctenium.secondary.verticalReach ?? Infinity) <= 30, 'the low claw sweep should be jumpable');
assert.equal(dactyloctenium.special.type, 'sand-whirl');
assert.equal(dactyloctenium.special.projectile?.motion, 'ground');

const crinum = plantFightRoster.find(({ id }) => id === 'crinum')!;
assert.equal(crinum.secondary.id, 'leaf-whip');
assert.ok((crinum.secondary.recoveryMs ?? 0) >= 850, 'Crinum whip should leave a readable recovery window');
assert.equal(crinum.special.type, 'petal-ring');
assert.ok((crinum.special.radius ?? 0) >= 190, 'Crinum special should cover nearby pressure');

const longBranch = plantFightRoster.find(({ id }) => id === 'casuarina-long-branch')!;
assert.equal(longBranch.slug, 'casuarina-long-branch');
assert.equal(longBranch.scientificName, 'Casuarina sp.', 'the map point must not claim an unverified species');
assert.equal(longBranch.secondary.id, 'drooping-whip');
assert.ok(longBranch.secondary.reach > crinum.secondary.reach, 'the long-branch whip should out-range the Crinum leaf whip');
assert.equal(longBranch.special.type, 'branch-gale');
assert.ok((longBranch.special.strikeAtMs ?? 0) > (crinum.special.strikeAtMs ?? 0), 'the larger branch arc should telegraph a slower wind-up');

const leucaena = plantFightRoster.find(({ id }) => id === 'leucaena')!;
assert.equal(leucaena.slug, 'leucaena-leucocephala');
assert.equal(leucaena.secondary.id, 'leucaena-flurry');
assert.deepEqual(leucaena.secondary.multiHit && { hits: leucaena.secondary.multiHit.hits, damageCap: leucaena.secondary.multiHit.damageCap }, { hits: 3, damageCap: 8 }, 'Leucaena rapid pokes must use a bounded three-hit string');
assert.equal(leucaena.special.type, 'growth-snare');
assert.ok((leucaena.special.bindDurationMs ?? 0) >= 1000, 'Leucaena growth snare must have a clear release window');

const rhizophora = plantFightRoster.find(({ id }) => id === 'rhizophora')!;
assert.equal(rhizophora.slug, 'rhizophora-stylosa');
assert.equal(rhizophora.secondary.id, 'prop-root-sweep');
assert.ok((rhizophora.secondary.recoveryMs ?? 0) >= 900, 'the heavy buttress sweep must leave a punishable recovery');
assert.equal(rhizophora.special.type, 'root-wall');
assert.ok((rhizophora.special.barrierDurationMs ?? 0) >= 1400, 'the buttress wall must persist long enough to intercept projectiles');

const heliotropium = plantFightRoster.find(({ id }) => id === 'heliotropium')!;
assert.equal(heliotropium.slug, 'heliotropium-foertherianum');
assert.equal(heliotropium.secondary.id, 'silver-gust');
assert.equal(heliotropium.secondary.projectile?.motion, 'gust');
assert.ok(heliotropium.secondary.reach < 400, 'the silver leaf gust must remain short range');
assert.equal(heliotropium.special.type, 'leaf-reflect');
assert.equal(heliotropium.special.energyCost, 40);

const avicennia = plantFightRoster.find(({ id }) => id === 'avicennia')!;
assert.equal(avicennia.slug, 'avicennia-marina');
assert.equal(avicennia.secondary.id, 'breathing-root');
assert.equal(avicennia.secondary.verticalReach, 40, 'the pencil-root jab should be jumpable');
assert.equal(avicennia.special.type, 'root-array');
assert.deepEqual(avicennia.special.rootArray && { hits: avicennia.special.rootArray.hits, damageCap: avicennia.special.rootArray.damageCap }, { hits: 3, damageCap: 9 }, 'the sequential root array must expose three warned strikes and a total damage cap');

const terminalia = plantFightRoster.find(({ id }) => id === 'terminalia')!;
assert.equal(terminalia.slug, 'terminalia-catappa');
assert.equal(terminalia.secondary.id, 'fiber-fruit');
assert.equal(terminalia.secondary.projectile?.motion, 'arc', 'the fibrous fruit should follow a high fixed arc');
assert.equal(terminalia.special.type, 'leaf-vortex');
assert.ok((terminalia.special.radius ?? 0) >= 190, 'the umbrella-leaf vortex should cover close pressure and nearby projectiles');

const thespesia = plantFightRoster.find(({ id }) => id === 'thespesia')!;
assert.equal(thespesia.slug, 'thespesia-populnea');
assert.equal(thespesia.secondary.id, 'petal-fan');
assert.deepEqual(thespesia.secondary.multiHit && { hits: thespesia.secondary.multiHit.hits, damageCap: thespesia.secondary.multiHit.damageCap }, { hits: 3, damageCap: 8 }, 'the petal fan should cap its three-hit total');
assert.equal(thespesia.special.type, 'flower-bloom');
assert.ok((thespesia.special.strikeAtMs ?? 0) >= 450, 'the yellow-to-red flower warning should be readable');

const melaleuca = plantFightRoster.find(({ id }) => id === 'melaleuca')!;
assert.equal(melaleuca.slug, 'melaleuca-leucadendra');
assert.equal(melaleuca.secondary.id, 'pollen-cloud');
assert.ok((melaleuca.secondary.zoneDurationMs ?? 0) >= 1200, 'the pollen cloud should linger long enough to control approach');
assert.equal(melaleuca.special.type, 'bark-armor');
assert.equal(melaleuca.special.armorLayers, 3);
assert.ok((melaleuca.special.armorDurationMs ?? 0) >= 3000, 'the three bark layers should be readable during a short defensive window');
assert.equal(plantFightRoster.length, 15, 'M4C should complete the 15-role roster');

console.log('植物招式設定檢查成功：低位根掃可被跳過、纏根只抓地面、紅籽三連射共用 9 點傷害上限。');

console.log('M4A 角色設定檢查成功：水黃皮拋物線莢果、龍爪茅低掃／砂旋、文殊蘭葉鞭／風環、長枝木麻黃遠距蓄力鞭。');

console.log('M4B 角色設定檢查成功：銀合歡三連刺／束縛、紅海欖根壁、白水木反射與短程風刃、海茄冬三簇預告根陣。');

console.log('M4C 角色設定檢查成功：欖仁纖果高拋／落葉風、截萼黃槿轉色花爆、白千層花粉區／三層護甲。');

console.log('M6 角色資產檢查成功：15 個導覽 slug 對應完整、動畫 WebP 與素材來源清單齊全，海岸舞台也有來源紀錄。');

console.log('戰鬥判定回歸檢查成功：碰撞、攻擊範圍、跳躍閃避、攻擊時序與平手規則。');
