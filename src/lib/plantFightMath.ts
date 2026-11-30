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
