import { basicStrikePoints, fighterHurtProfiles, type HurtRegion, type PlantFighter } from './plantFightData';

export type FightPlayerId = 'p1' | 'p2';

export interface FightPositionPair {
  p1: number;
  p2: number;
}

export interface HitboxActor {
  x: number;
  y: number;
  facing: -1 | 1;
}

export interface FightBox {
  left: number;
  bottom: number;
  width: number;
  height: number;
}

type SpriteFighter = HitboxActor & { fighter: PlantFighter; action?: string };

export function getForwardStrikeBox(actor: HitboxActor, start: number, width: number, centerHeight: number, height: number): FightBox {
  return {
    left: actor.x + (actor.facing === 1 ? start : -start - width),
    bottom: actor.y + centerHeight - height / 2,
    width, height,
  };
}

export function getBasicStrikeBox(actor: SpriteFighter, step: 1 | 2 | 3, spriteHeight: number): FightBox {
  const unit = spriteHeight * actor.fighter.spriteSheet.scale / 100;
  const [forward, height] = basicStrikePoints[actor.fighter.id][step - 1];
  const move = actor.fighter.basicAttacks[step];
  const reach = forward * unit + move.advance;
  return getForwardStrikeBox(actor, 0, reach, height * unit, move.halfHeight * 2);
}

export function getFighterHurtboxes(actor: SpriteFighter, spriteHeight: number): [FightBox, FightBox, ...FightBox[]] {
  const unit = spriteHeight * actor.fighter.spriteSheet.scale / 100;
  const { body, head, leadHand } = fighterHurtProfiles[actor.fighter.id];
  function worldBox([back, front, bottom, top]: HurtRegion): FightBox {
    return {
      left: actor.x - (actor.facing === 1 ? back : front) * unit,
      width: (back + front) * unit,
      bottom: actor.y + bottom * unit,
      height: (top - bottom) * unit,
    };
  }
  const boxes: [FightBox, FightBox, ...FightBox[]] = [worldBox(body), worldBox(head)];
  const action = actor.action ?? 'idle';
  if (leadHand && actor.y === 0 && (action === 'idle' || action === 'guard' || action === 'charge' || action === 'hit')) {
    const [front, bottom, top] = leadHand;
    boxes.push(getForwardStrikeBox(actor, body[1] * unit, (front - body[1]) * unit, (bottom + top) * unit / 2, (top - bottom) * unit));
  }
  return boxes;
}

/** A standing jab should reach across this close stance, measured between the fighters' foot anchors. */
const closeStanceDistance = 198;

export function getGroundJabStepIn(attacker: PlantFighter, attackerHeight: number, defender: PlantFighter, defenderHeight: number): number {
  const jab = getBasicStrikeBox({ fighter: attacker, x: 0, y: 0, facing: 1 }, 1, attackerHeight);
  const hurtboxes = getFighterHurtboxes({ fighter: defender, x: closeStanceDistance, y: 0, facing: -1 }, defenderHeight);
  let nearestGap = Infinity;
  for (const box of hurtboxes) {
    if (box.bottom <= jab.bottom + jab.height && jab.bottom <= box.bottom + box.height) {
      nearestGap = Math.min(nearestGap, box.left - (jab.left + jab.width));
    }
  }
  const baseStep = attacker.basicAttacks[1].stepIn;
  return Number.isFinite(nearestGap) ? Math.max(baseStep, nearestGap) : baseStep;
}

/** First surface touched along the strike, at the height closest to its centerline. */
export function getStrikeContact(strike: FightBox, hurtboxes: FightBox[], direction: -1 | 1) {
  const centerY = strike.bottom + strike.height / 2;
  // Mirroring fractional atlas coordinates can round two coincident edges apart.
  const epsilon = 1e-7;
  let nearest: { x: number; y: number } | undefined;
  for (const hurt of hurtboxes) {
    const left = Math.max(strike.left, hurt.left);
    const right = Math.min(strike.left + strike.width, hurt.left + hurt.width);
    const bottom = Math.max(strike.bottom, hurt.bottom);
    const top = Math.min(strike.bottom + strike.height, hurt.bottom + hurt.height);
    if (left > right + epsilon || bottom > top + epsilon) continue;
    const x = direction === 1 ? left : right;
    const y = Math.max(bottom, Math.min(top, centerY));
    if (!nearest || Math.abs(y - centerY) < Math.abs(nearest.y - centerY)
      || (y === nearest.y && direction * (x - nearest.x) < 0)) nearest = { x, y };
  }
  return nearest;
}

export function isGroundedFighter(y: number, verticalSpeed: number): boolean {
  return y <= 1 && Math.abs(verticalSpeed) < 1;
}

/** Return a non-pushing body-contact result from both players' proposed moves. */
export function resolveBodyCollision(previous: FightPositionPair, proposed: FightPositionPair, minimumGap: number): FightPositionPair {
  const leftId: FightPlayerId = previous.p1 <= previous.p2 ? 'p1' : 'p2';
  const rightId: FightPlayerId = leftId === 'p1' ? 'p2' : 'p1';
  let leftX = proposed[leftId];
  let rightX = proposed[rightId];
  const previousLeftX = previous[leftId];
  const previousRightX = previous[rightId];

  if (rightX - leftX < minimumGap) {
    const leftAdvance = Math.max(0, leftX - previousLeftX);
    const rightAdvance = Math.max(0, previousRightX - rightX);
    const totalAdvance = leftAdvance + rightAdvance;
    if (totalAdvance > 0) {
      const correction = Math.min(1, (minimumGap - (rightX - leftX)) / totalAdvance);
      leftX -= leftAdvance * correction;
      rightX += rightAdvance * correction;
    }
  }

  return leftId === 'p1' ? { p1: leftX, p2: rightX } : { p1: rightX, p2: leftX };
}

export function separateLanding(
  positions: FightPositionPair, upper: FightPlayerId, minimumGap: number,
  minX: number, maxX: number, preferRight: boolean,
): FightPositionPair {
  const lower = upper === 'p1' ? 'p2' : 'p1';
  const anchor = positions[lower];
  if (Math.abs(positions[upper] - anchor) >= minimumGap) return positions;
  const left = anchor - minimumGap;
  const right = anchor + minimumGap;
  const landingX = preferRight && right <= maxX || left < minX ? right : left;
  return { ...positions, [upper]: landingX };
}

export function overlapsForwardHitbox(attacker: HitboxActor, target: HitboxActor, reach: number, verticalReach: number, halfWidth = 36) {
  const forwardDistance = (target.x - attacker.x) * attacker.facing;
  const gapBetweenBodies = forwardDistance - halfWidth * 2;
  return forwardDistance > 0 && gapBetweenBodies <= reach && Math.abs(target.y - attacker.y) <= verticalReach;
}

export function getRoundOutcome(p1Health: number, p2Health: number): FightPlayerId | 'draw' {
  if (p1Health === p2Health) return 'draw';
  return p1Health > p2Health ? 'p1' : 'p2';
}

/** Reserve only the remaining part of a multi-projectile move's total damage cap. */
export function reserveDamageWithinCap(requested: number, alreadyReserved: number, damageCap: number): number {
  return Math.max(0, Math.min(requested, damageCap - alreadyReserved));
}
