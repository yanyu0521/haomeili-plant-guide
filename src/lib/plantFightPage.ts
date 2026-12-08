import { padButton, plantFightControlMap, type PlantFightInputAction, type PlantFightPlayer, type PlantFighter, type ProjectileAttackDefinition, type SecondaryAttackDefinition } from './plantFightData';
import { getBasicStrikeBox, getFighterHurtboxes, getForwardStrikeBox, getGroundJabStepIn, getRoundOutcome, getStrikeContact, isGroundedFighter, overlapsForwardHitbox, reserveDamageWithinCap, resolveBodyCollision, separateLanding, type FightBox } from './plantFightMath';
import { createFightAudio, fightPreferenceKey, readFightPreferences, type FightPreferences } from './plantFightAudio';
import { FightGamepads, padLabel } from './plantFightGamepad';

type PlayerId = PlantFightPlayer;
type InputAction = PlantFightInputAction;
type Phase = 'setup' | 'countdown' | 'running' | 'paused' | 'round-over' | 'match-over';
type AttackPhase = 'none' | 'startup' | 'active' | 'recovery';
type OpponentMode = 'local' | 'cpu';

interface FighterState {
  id: PlayerId;
  fighter: PlantFighter;
  x: number;
  y: number;
  vy: number;
  jumpDurationMs: number;
  health: number;
  energyAboveThreshold: boolean;
  rounds: number;
  facing: -1 | 1;
  action: string;
  jabStepIn: number;
  attackTime: number;
  attackElapsed: number;
  attackPhase: AttackPhase;
  attackResolved: boolean;
  attackHit: boolean;
  comboStep: number;
  comboWindow: number;
  queuedLinks: number;
  pendingAttackPresses: number;
  comboHits: number;
  comboTimer: number;
  stunTime: number;
  recoilTime: number;
  knockback: number;
  energy: number;
  specialTime: number;
  specialCooldown: number;
  specialElapsed: number;
  specialShotsFired: number;
  specialDamageUsed: number;
  specialHits: number;
  specialWhiffReported: boolean;
  shieldTime: number;
  barkArmorLayers: number;
  barkArmorTime: number;
  reflectReady: boolean;
  rootWallTime: number;
  rootWallX: number;
  rootWallDirection: -1 | 1;
  rootArrayPoints: number[];
  aimedStrike?: { x: number; y: number };
  armorEffect?: HTMLElement;
  rootSlowTime: number;
  movementDashTime: number;
  movementDashDirection: -1 | 1;
  lastDirectionTap: Partial<Record<'left' | 'right', number>>;
  dashTime: number;
  dashResolved: boolean;
  snaredTime: number;
  secondaryTime: number;
  secondaryElapsed: number;
  secondaryCooldown: number;
  secondaryShotsFired: number;
  secondaryDamageUsed: number;
  secondaryHits: number;
  secondaryWhiffReported: boolean;
}

type ProjectileKind = 'seed' | 'heart-leaf' | 'cone' | 'arc-pod' | 'sliding-pod' | 'sand-whirl' | 'silver-gust' | 'reflected';

interface Projectile {
  owner: PlayerId;
  x: number;
  y: number;
  direction: -1 | 1;
  element: HTMLSpanElement;
  kind: ProjectileKind;
  speed: number;
  originX: number;
  reach: number;
  travelled: number;
  returning: boolean;
  damage: number;
  damageCap?: number;
  source: 'secondary' | 'special';
  verticalSpeed?: number;
  gravity?: number;
  slideAfterLanding?: boolean;
  landed?: boolean;
  knockback?: number;
  reflected?: boolean;
  hitOutbound: boolean;
  hitReturn: boolean;
}

interface PollenZone {
  owner: PlayerId;
  x: number;
  y: number;
  radius: number;
  verticalReach: number;
  time: number;
  damage: number;
  slowDurationMs: number;
  element: HTMLSpanElement;
  hit: boolean;
}

interface InputBinding { player: PlayerId; action: InputAction }
interface QueuedHit {
  attacker: PlayerId;
  target: PlayerId;
  damage: number;
  knockback: number;
  hitStunMs?: number;
  contact?: { x: number; y: number };
  source: 'basic' | 'special' | 'secondary';
  effect?: 'snare' | 'growth-snare' | 'slow' | 'pollen';
  effectDurationMs?: number;
}

const keyBindings: Record<string, InputBinding> = {};
const padBindings = new Map<number, InputAction>();
for (const entry of plantFightControlMap) {
  for (const button of entry.gamepad) padBindings.set(button, entry.action);
  for (const { code } of entry.p1) keyBindings[code] = { player: 'p1', action: entry.action };
  for (const { code } of entry.p2) keyBindings[code] = { player: 'p2', action: entry.action };
}

const gravity = 1480;
const energyChargeRate = 18;
const fixedStepMs = 1000 / 60;
const fighterCollisionHalfWidth = 36;
const fighterCollisionGap = fighterCollisionHalfWidth * 2 + 8;
const fighterOverpassClearance = 16;
const doubleTapWindowMs = 280;
const movementDashDurationMs = 270;
const movementDashSpeed = 900;

export function initPlantFight() {
  const rootNode = document.querySelector<HTMLElement>('[data-plant-fight]');
  if (!rootNode) return;
  const root: HTMLElement = rootNode;
  if (navigator.maxTouchPoints > 0) root.dataset.touchCapable = 'true';

  const rosterNode = document.getElementById('plant-fight-roster');
  if (!rosterNode) return;
  const roster = JSON.parse(rosterNode.textContent || '[]') as PlantFighter[];
  if (roster.length < 2) return;

  const one = <T extends HTMLElement>(selector: string, scope: ParentNode = root) => {
    const found = scope.querySelector<T>(selector);
    if (!found) throw new Error(`植物格鬥缺少元素：${selector}`);
    return found;
  };
  const setup = one<HTMLElement>('[data-setup]');
  const match = one<HTMLElement>('[data-match]');
  const stage = one<HTMLElement>('[data-stage]');
  const effects = one<HTMLElement>('[data-effects]');
  const overlay = one<HTMLDialogElement>('[data-overlay]');
  const skillGuide = one<HTMLDialogElement>('[data-skill-guide]');
  const callout = one<HTMLElement>('[data-callout]');
  const players: Record<PlayerId, FighterState> = {} as Record<PlayerId, FighterState>;
  const fighterSpriteHeights: Record<PlayerId, number> = { p1: 180, p2: 180 };
  const selected: Record<PlayerId, number> = { p1: 0, p2: 1 };
  const confirmed: Record<PlayerId, boolean> = { p1: false, p2: false };
  let opponentMode: OpponentMode = 'local';
  let activePicker: PlayerId = 'p1';
  const held = new Map<string, Set<string>>();
  const gamepads = new FightGamepads();
  let gamepadInputActive = false;
  let gamepadAvailable = typeof navigator.getGamepads === 'function';
  const pendingPresses = new Set<string>();
  const pendingTaps = new Set<string>();
  const queuedHits: QueuedHit[] = [];
  let frameTaps = new Set<string>();
  const projectiles: Projectile[] = [];
  const projectileSizes = new Map<string, { width: number; height: number }>();
  const pollenZones: PollenZone[] = [];
  const effectLifetimes = new Map<HTMLElement, number>();
  const debugHitboxes = new URLSearchParams(window.location.search).get('debugHitboxes') === '1';
  const secondaryDebugBoxes = new Map<PlayerId, FightBox>();
  const debugLayer = document.createElement('div');
  debugLayer.className = 'fight-debug';
  debugLayer.setAttribute('aria-hidden', 'true');
  const debugNodes = {} as Record<PlayerId, { body: HTMLElement; hurt: HTMLElement; head: HTMLElement; hand: HTMLElement; attack: HTMLElement; label: HTMLElement }>;
  if (debugHitboxes) {
    stage.dataset.debugHitboxes = 'on';
    for (const id of ['p1', 'p2'] as const) {
      const makeBox = (kind: 'body' | 'hurt' | 'attack', label: string) => {
        const box = document.createElement('span');
        box.className = `fight-debug__box fight-debug__box--${kind} fight-debug__box--${id}`;
        const caption = document.createElement('small');
        caption.textContent = label;
        box.append(caption);
        debugLayer.append(box);
        return box;
      };
      const label = document.createElement('span');
      label.className = `fight-debug__label fight-debug__label--${id}`;
      debugLayer.append(label);
      debugNodes[id] = {
        body: makeBox('body', `${id.toUpperCase()} BODY`),
        hurt: makeBox('hurt', `${id.toUpperCase()} HURT`),
        head: makeBox('hurt', `${id.toUpperCase()} HEAD`),
        hand: makeBox('hurt', `${id.toUpperCase()} HAND`),
        attack: makeBox('attack', `${id.toUpperCase()} ATK`),
        label,
      };
    }
    stage.append(debugLayer);
  }
  let phase: Phase = 'setup';
  let pausedPhase: 'countdown' | 'running' = 'countdown';
  let secondsLeft = 60;
  let countdown = 0;
  let hitStopFrames = 0;
  let frameHandle = 0;
  let lastFrame = 0;
  let accumulator = 0;
  let roundNumber = 1;
  let arenaWidth = 0;
  let arenaHeight = 0;
  let knockoutTime = 0;
  let overlayAction: (() => void) | undefined;
  let overlaySecondaryAction: (() => void) | undefined;
  let statusMessage = '';

  let practice = false;
  let practiceGuard = false;
  let cpuDecisionMs = 0;
  let cpuHeldAction: InputAction | undefined;
  let matchLoading = false;
  let loadAttempt = 0;
  let markerTime = 0;
  let landscape = window.innerWidth > window.innerHeight;
  const atlases = new Map<string, { ready: boolean; decoded: Promise<void> }>();
  let storedPreferences = null;
  try { storedPreferences = window.localStorage.getItem(fightPreferenceKey); } catch { /* Storage is optional. */ }
  const preferences = readFightPreferences(storedPreferences, matchMedia('(prefers-reduced-motion: reduce)').matches);
  const audio = createFightAudio(root.dataset.musicUrl!, preferences);
  const { playFeedback } = audio;
  root.dataset.reducedMotion = String(preferences.reducedMotion);
  const mixerLevels = root.querySelectorAll<HTMLInputElement>('[data-mixer-level]');
  const mixerToggles = root.querySelectorAll<HTMLButtonElement>('[data-mixer-toggle]');

  function savePreferences() {
    try { window.localStorage.setItem(fightPreferenceKey, JSON.stringify(preferences)); }
    catch { /* Preferences remain available for this page session. */ }
  }

  function updatePreferenceControls() {
    const motionButton = one<HTMLButtonElement>('[data-motion-toggle]');
    for (const button of mixerToggles) {
      const key = button.dataset.mixerToggle as 'audioMuted' | 'musicMuted';
      button.textContent = `${key === 'audioMuted' ? '音效' : '配樂'} ${preferences[key] ? '靜音' : '開'}`;
      button.setAttribute('aria-pressed', String(!preferences[key]));
    }
    for (const range of mixerLevels) range.value = String(preferences[range.dataset.mixerLevel as MixerLevel]);
    motionButton.textContent = preferences.reducedMotion ? '動態 減少' : '動態 正常';
    motionButton.setAttribute('aria-pressed', String(preferences.reducedMotion));
    motionButton.setAttribute('aria-label', '減少動畫');
  }
  updatePreferenceControls();

  const fighterOf = (player: PlayerId) => roster[selected[player]];
  type MixerLevel = keyof Pick<FightPreferences, 'masterVolume' | 'effectsVolume' | 'musicVolume'>;
  const artUrl = (file: string) => new URL(file, new URL(root.dataset.artBase!, window.location.origin)).href;
  const other = (player: PlayerId): PlayerId => player === 'p1' ? 'p2' : 'p1';
  const isHeld = (player: PlayerId, action: InputAction) => held.has(`${player}-${action}`);
  const isHumanPlayer = (player: PlayerId) => player === 'p1' || (!practice && opponentMode === 'local');
  const playerLabel = (player: PlayerId) => player === 'p2' && opponentMode === 'cpu' && !practice ? '電腦' : player.toUpperCase();
  const picksReady = () => confirmed.p1 && (opponentMode === 'cpu' || confirmed.p2);
  const staticElements = new Map<string, HTMLElement>();
  function element(selector: string) {
    let node = staticElements.get(selector);
    if (!node) {
      node = one<HTMLElement>(selector);
      staticElements.set(selector, node);
    }
    return node;
  }

  function renderPicker(player: PlayerId) {
    const fighter = fighterOf(player);
    const index = selected[player];
    const set = (selector: string, value: string) => { element(`[${selector}="${player}"]`).textContent = value; };
    const art = element(`[data-picker-art="${player}"]`);
    art.dataset.fighterId = fighter.id;
    art.style.setProperty('--fighter-scale', String(fighter.spriteSheet.scale));
    art.style.setProperty('--pick-preview', `url("${artUrl(`previews/${fighter.id}.webp`)}")`);
    art.style.setProperty('--preview-flip', (player === 'p1') === (fighter.spriteSheet.sourceFacing === 'right') ? '1' : '-1');
    set('data-picker-role', fighter.role);
    set('data-picker-name', fighter.name);
    set('data-picker-scientific', fighter.scientificName);
    set('data-picker-skill', fighter.special.name);
    set('data-picker-secondary', fighter.secondary.name);
    set('data-picker-basic', fighter.basicMoveNames.join('・'));
    set('data-picker-style', fighter.playstyle);
    set('data-picker-index', `${String(index + 1).padStart(2, '0')} / ${String(roster.length).padStart(2, '0')}`);
    const typeLabel: Record<PlantFighter['special']['type'], string> = {
      shield: '守', dash: '攻', snare: '控', seed: '射', 'pod-slide': '漂', 'sand-whirl': '旋', 'petal-ring': '花', 'branch-gale': '鞭',
      'growth-snare': '蔓', 'root-wall': '根', 'leaf-reflect': '鏡', 'root-array': '陣', 'leaf-vortex': '葉', 'flower-bloom': '花', 'bark-armor': '甲',
    };
    set('data-picker-type', typeLabel[fighter.special.type]);
    updateRosterCursors();
    updateConfirmationUI();
  }

  function updateRosterCursors() {
    for (const tile of root.querySelectorAll<HTMLButtonElement>('[data-roster-tile]')) {
      const index = Number(tile.dataset.rosterTile);
      const p1Selected = index === selected.p1;
      const p2Selected = index === selected.p2;
      tile.dataset.selectedP1 = String(p1Selected);
      tile.dataset.selectedP2 = String(p2Selected);
      tile.setAttribute('aria-pressed', String(p1Selected || p2Selected));
      tile.querySelector<HTMLElement>('[data-roster-cursor="p1"]')!.hidden = !p1Selected;
      tile.querySelector<HTMLElement>('[data-roster-cursor="p2"]')!.hidden = !p2Selected;
    }
    for (const player of ['p1', 'p2'] as const) {
      one<HTMLButtonElement>(`[data-picker-target="${player}"]`).setAttribute('aria-pressed', String(activePicker === player));
    }
  }

  function updateConfirmationUI() {
    const cpu = opponentMode === 'cpu';
    for (const player of ['p1', 'p2'] as const) {
      const fighter = fighterOf(player);
      const button = one<HTMLButtonElement>(`[data-confirm-pick="${player}"]`);
      button.textContent = confirmed[player] ? `已確認 ${fighter.name}` : `確認 ${fighter.name}`;
      button.setAttribute('aria-pressed', String(confirmed[player]));
      button.hidden = cpu && player === 'p2';
    }
    one<HTMLButtonElement>('[data-start-fight]').disabled = matchLoading || !picksReady();
    one<HTMLButtonElement>('[data-quick-fight]').disabled = matchLoading;
    one<HTMLButtonElement>('[data-practice-start]').disabled = matchLoading;
    const opponent = cpu ? '電腦' : 'P2';
    const opponentStatus = cpu ? '' : confirmed.p2 ? '・已確認' : '・待確認';
    one('[data-selection-status]').textContent = `P1 ${fighterOf('p1').name}・${confirmed.p1 ? '已確認' : '待確認'}　對　${opponent} ${fighterOf('p2').name}${opponentStatus}`;
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-opponent-mode], [data-random-pick]')) button.disabled = matchLoading;
  }

  function setOpponentMode(mode: OpponentMode) {
    if (phase !== 'setup' || matchLoading || opponentMode === mode) return;
    opponentMode = mode;
    confirmed.p2 = false;
    const cpu = mode === 'cpu';
    one('[data-picker-label="p2"]').textContent = cpu ? '電腦對手' : 'PLAYER 2';
    one('[data-roster-description]').textContent = cpu ? '可指定或隨機抽選電腦角色。' : '可選同一位植物。P1、P2 游標可分開移動。';
    for (const label of root.querySelectorAll('[data-opponent-label]')) label.textContent = cpu ? 'CPU' : 'P2';
    for (const control of root.querySelectorAll<HTMLElement>('[data-local-controls]')) control.hidden = cpu;
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-opponent-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.opponentMode === mode));
    }
    one('[data-random-pick="p2"]').textContent = cpu ? '電腦隨機選角' : 'P2 隨機選角';
    updateConfirmationUI();
  }

  function prepareAtlas(fighter: PlantFighter) {
    const cached = atlases.get(fighter.id);
    if (cached) return cached;
    const image = new Image();
    const url = artUrl(fighter.spriteSheet.file);
    image.src = url;
    const asset = { ready: false, decoded: image.decode().then(() => {
      asset.ready = true;
      root.style.setProperty(`--fighter-${fighter.id}`, `url("${url}")`);
    }).catch(error => {
      atlases.delete(fighter.id);
      throw error;
    }) };
    atlases.set(fighter.id, asset);
    return asset;
  }

  function enterMatch(asPractice = false, quick = false) {
    if (phase !== 'setup' || matchLoading || !asPractice && !quick && !picksReady()) return;
    audio.unlock();
    practice = asPractice;
    practiceGuard = false;
    if (!isHumanPlayer('p2') && gamepads.count === 1 && gamepads.forPlayer('p2')) swapGamepadPlayers();
    const panel = element('[data-fight-loading]');
    const assets = [prepareAtlas(fighterOf('p1')), prepareAtlas(fighterOf('p2'))];
    panel.hidden = true;
    if (assets.every(asset => asset.ready)) {
      beginMatch();
      return;
    }
    matchLoading = true;
    const attempt = ++loadAttempt;
    element('[data-setup]').setAttribute('aria-busy', 'true');
    updateConfirmationUI();
    panel.textContent = '正在載入雙方角色…';
    panel.hidden = false;
    Promise.all(assets.map(asset => asset.decoded)).then(() => {
      if (attempt !== loadAttempt) return;
      matchLoading = false;
      setup.removeAttribute('aria-busy');
      panel.hidden = true;
      beginMatch();
    }).catch(() => {
      if (attempt !== loadAttempt) return;
      matchLoading = false;
      setup.removeAttribute('aria-busy');
      updateConfirmationUI();
      panel.textContent = '角色圖集載入失敗，請再按一次開始。';
    });
  }

  renderPicker('p1');
  renderPicker('p2');

  function setStatus(message: string) {
    if (statusMessage === message) return;
    statusMessage = message;
    element('[data-match-status]').textContent = message;
  }

  function setOverlay(kicker: string, title: string, copy: string, primary: string, onPrimary: () => void, secondary?: string, onSecondary?: () => void) {
    element('[data-overlay-kicker]').textContent = kicker;
    element('[data-overlay-title]').textContent = title;
    element('[data-overlay-copy]').textContent = copy;
    const primaryButton = one<HTMLButtonElement>('[data-overlay-primary]');
    primaryButton.textContent = primary;
    overlayAction = onPrimary;
    const secondaryButton = one<HTMLButtonElement>('[data-overlay-secondary]');
    secondaryButton.hidden = !secondary;
    secondaryButton.textContent = secondary || '';
    overlaySecondaryAction = onSecondary;
    element('[data-pause-settings]').hidden = phase !== 'paused';
    one('[data-open-skill-guide]', overlay).hidden = phase !== 'paused';
    overlay.hidden = false;
    if (!overlay.open) overlay.showModal();
    primaryButton.focus({ preventScroll: true });
  }

  function hideOverlay() {
    if (overlay.open) overlay.close();
    overlay.hidden = true;
    overlayAction = undefined;
    overlaySecondaryAction = undefined;
  }

  overlay.addEventListener('cancel', event => {
    event.preventDefault();
    if (phase === 'paused') overlayAction?.();
  });
  overlay.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const buttons = [...overlay.querySelectorAll<HTMLElement>('button:not([hidden]), input')].filter(control => control.getClientRects().length > 0);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    event.preventDefault();
    buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
  });

  function createState(id: PlayerId, fighter: PlantFighter, x: number, rounds = 0): FighterState {
    return {
      id, fighter, x, y: 0, vy: 0, jumpDurationMs: 1000, health: 100, energyAboveThreshold: false, rounds, facing: id === 'p1' ? 1 : -1,
      jabStepIn: fighter.basicAttacks[1].stepIn,
      action: 'idle', attackTime: 0, attackElapsed: 0, attackPhase: 'none', attackResolved: false, attackHit: false, comboStep: 0, comboWindow: 0,
      queuedLinks: 0, pendingAttackPresses: 0, comboHits: 0, comboTimer: 0, stunTime: 0, recoilTime: 0,
      knockback: 0, energy: 20, specialTime: 0, specialCooldown: 0, specialElapsed: 0, specialShotsFired: 0,
      specialDamageUsed: 0, specialHits: 0, specialWhiffReported: false, shieldTime: 0, barkArmorLayers: 0, barkArmorTime: 0, reflectReady: false,
      rootWallTime: 0, rootWallX: 0, rootWallDirection: id === 'p1' ? 1 : -1, rootArrayPoints: [], rootSlowTime: 0,
      movementDashTime: 0, movementDashDirection: id === 'p1' ? 1 : -1, lastDirectionTap: {},
      dashTime: 0, dashResolved: false, snaredTime: 0,
      secondaryTime: 0, secondaryElapsed: 0, secondaryCooldown: 0, secondaryShotsFired: 0, secondaryDamageUsed: 0, secondaryHits: 0, secondaryWhiffReported: false,
    };
  }

  function beginMatch() {
    audio.stopMusic();
    void audio.resumeMusic();
    one<HTMLDetailsElement>('.fight-mixer-menu').open = false;
    setup.hidden = true;
    match.hidden = false;
    match.dataset.practice = String(practice);
    match.dataset.solo = String(!isHumanPlayer('p2'));
    element('[data-practice-tools]').hidden = !practice;
    element('[data-match-heading]').textContent = practice ? '單人練習' : opponentMode === 'cpu' ? '對戰電腦' : '好美里海岸擂台';
    for (const label of match.querySelectorAll('[data-match-opponent-label]')) label.textContent = playerLabel('p2');
    element('[data-round-marks="p2"]').setAttribute('aria-label', `${playerLabel('p2')} 回合勝場`);
    const dummyButton = element('[data-practice-dummy]');
    dummyButton.textContent = practiceGuard ? '假人：防守' : '假人：靜止';
    dummyButton.setAttribute('aria-pressed', String(practiceGuard));
    const width = stage.clientWidth;
    players.p1 = createState('p1', fighterOf('p1'), width * .27);
    players.p2 = createState('p2', fighterOf('p2'), width * .73);
    clearLiveInput();
    queuedHits.length = 0;
    projectiles.splice(0).forEach((projectile) => projectile.element.remove());
    pollenZones.splice(0).forEach((zone) => zone.element.remove());
    element('[data-hud-name="p1"]').textContent = players.p1.fighter.name;
    element('[data-hud-name="p2"]').textContent = players.p2.fighter.name;
    element('[data-hud-skill="p1"]').textContent = players.p1.fighter.special.name;
    element('[data-hud-skill="p2"]').textContent = players.p2.fighter.special.name;
    element('[data-hud-secondary="p1"]').textContent = players.p1.fighter.secondary.name;
    element('[data-hud-secondary="p2"]').textContent = players.p2.fighter.secondary.name;
    stage.setAttribute('aria-label', `${players.p1.fighter.name}與${players.p2.fighter.name}在海岸擂台對戰`);
    element('[data-plant-fact]').textContent = players.p1.fighter.fact;
    phase = 'countdown';
    secondsLeft = 60;
    accumulator = 0;
    fitArena();
    startRound(true);
    alignMatch();
  }

  function startRound(first = false) {
    const width = stage.clientWidth;
    effects.replaceChildren();
    effectLifetimes.clear();
    delete match.dataset.paused;
    delete stage.dataset.hitStop;
    hitStopFrames = 0;
    secondaryDebugBoxes.clear();
    knockoutTime = 0;
    markerTime = 0;
    resetCpuInput(360);
    pendingPresses.clear();
    pendingTaps.clear();
    queuedHits.length = 0;
    projectiles.splice(0).forEach((projectile) => projectile.element.remove());
    pollenZones.splice(0).forEach((zone) => zone.element.remove());
    for (const id of ['p1', 'p2'] as const) {
      const oldWins = first ? 0 : players[id].rounds;
      players[id] = createState(id, fighterOf(id), width * (id === 'p1' ? .27 : .73), oldWins);
      const view = element(`[data-fighter-view="${id}"]`);
      fighterSpriteHeights[id] = view.clientHeight || fighterSpriteHeights[id];
      view.dataset.fighterId = players[id].fighter.id;
      view.dataset.action = 'idle';
      view.dataset.barkArmor = 'inactive';
      const armorLabel = view.querySelector<HTMLElement>('[data-armor-label]');
      if (armorLabel) { armorLabel.hidden = true; armorLabel.textContent = ''; }
      view.style.setProperty('--fighter-scale', String(players[id].fighter.spriteSheet.scale));
      view.dataset.footAnchor = players[id].fighter.spriteSheet.footAnchor;
      view.style.setProperty('--sprite-anchor', view.dataset.footAnchor === 'bottom-center' ? 'center bottom' : 'center center');
      view.style.setProperty('--lift', '0px');
    }
    for (const id of ['p1', 'p2'] as const) {
      const target = other(id);
      players[id].jabStepIn = getGroundJabStepIn(players[id].fighter, fighterSpriteHeights[id], players[target].fighter, fighterSpriteHeights[target]);
    }
    roundNumber = players.p1.rounds + players.p2.rounds + 1;
    secondsLeft = 60;
    countdown = 3250;
    accumulator = 0;
    phase = practice ? 'running' : 'countdown';
    hideOverlay();
    callout.textContent = practice ? '' : '3';
    setStatus(practice ? 'P1 練習：方向移動，連按普攻三次，按住防守，補滿氣勢後出必殺。' : '靠近對手，攻擊連按接三段；命中累積氣勢施放必殺。');
    updateHud();
    drawPlayers();
    startFrameLoop();
  }

  function setHudText(node: HTMLElement, value: string) {
    if (node.textContent !== value) node.textContent = value;
  }

  function updateHud() {
    for (const id of ['p1', 'p2'] as const) {
      const p = players[id];
      if (!p) continue;
      element(`[data-health-fill="${id}"]`).style.width = `${Math.max(0, p.health)}%`;
      setHudText(element(`[data-health-number="${id}"]`), String(p.health));
      const fill = element(`[data-energy-fill="${id}"]`);
      fill.style.width = `${Math.max(0, Math.min(100, p.energy))}%`;
      const hasEnergy = p.energy >= p.fighter.special.energyCost;
      if (hasEnergy && !p.energyAboveThreshold) playFeedback('ready', 1, id === 'p1' ? -.24 : .24);
      p.energyAboveThreshold = hasEnergy;
      const ready = hasEnergy && p.specialCooldown <= 0;
      const energyLabel = p.specialCooldown > 0
        ? `冷卻 ${(p.specialCooldown / 1000).toFixed(1)} 秒`
        : ready ? '必殺可用' : p.action === 'charge' ? `蓄氣 ${Math.floor(p.energy)}%` : `${Math.floor(p.energy)}%`;
      setHudText(element(`[data-energy-value="${id}"]`), energyLabel);
      element(`[data-hud="${id}"]`).classList.toggle('is-special-ready', ready);
      const secondaryState = p.fighter.secondary
        ? p.secondaryCooldown > 0 ? `${(p.secondaryCooldown / 1000).toFixed(1)} 秒` : '就緒'
        : '未開放';
      const secondaryStatus = element(`[data-secondary-status="${id}"]`);
      setHudText(secondaryStatus, secondaryState);
      secondaryStatus.classList.toggle('is-ready', secondaryState === '就緒');
      const marks = element(`[data-round-marks="${id}"]`);
      if (marks.children.length !== 2) {
        marks.replaceChildren(document.createElement('i'), document.createElement('i'));
      }
      Array.from(marks.children).forEach((dot, index) => dot.classList.toggle('is-won', index < p.rounds));
    }
    setHudText(element('[data-timer]'), practice ? '∞' : String(Math.ceil(secondsLeft)));
    setHudText(element('[data-round-label]'), practice ? '練習' : `第 ${['一', '二', '三'][Math.min(roundNumber - 1, 2)]} 回合`);
  }

  function alignMatch() {
    if (!match.hidden) match.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  function fitArena() {
    const viewport = stage.parentElement!;
    if (viewport.clientWidth && stage.clientWidth) {
      arenaWidth = stage.clientWidth;
      arenaHeight = stage.clientHeight;
      const scale = Math.min(viewport.clientWidth / arenaWidth, viewport.clientHeight / arenaHeight);
      stage.style.setProperty('--arena-scale', String(scale));
    }
  }

  function drawPlayers() {
    const showMarkers = markerTime > 0;
    const markers = String(showMarkers);
    if (stage.dataset.showMarkers !== markers) stage.dataset.showMarkers = markers;
    for (const id of ['p1', 'p2'] as const) {
      const p = players[id];
      if (!p) continue;
      const view = element(`[data-fighter-view="${id}"]`);
      const facing = p.facing === 1 ? 'right' : 'left';
      if (view.dataset.facing !== facing) view.dataset.facing = facing;
      const isFacingSourceDirection = (p.facing === 1) === (p.fighter.spriteSheet.sourceFacing === 'right');
      view.style.setProperty('--sprite-flip', isFacingSourceDirection ? '1' : '-1');
      view.style.setProperty('--sprite-direction', String(p.facing));
      view.style.setProperty('--dash-direction', String(p.movementDashTime > 0 ? p.movementDashDirection : p.facing));
      view.style.setProperty('--jump-duration', `${p.jumpDurationMs}ms`);
      if (view.dataset.action !== p.action) view.dataset.action = p.action;
      const step = String(p.comboStep);
      if (view.dataset.comboStep !== step) view.dataset.comboStep = step;
      if (view.dataset.attackPhase !== p.attackPhase) view.dataset.attackPhase = p.attackPhase;
      if (p.action === 'attack' && p.comboStep > 0) {
        const move = p.fighter.basicAttacks[p.comboStep as 1 | 2 | 3];
        const pose = p.attackPhase === 'startup' ? p.attackElapsed / move.startupMs
          : p.attackPhase === 'recovery' ? (p.attackTime / move.recoveryMs) ** 2 : 1;
        view.style.setProperty('--strike-pose', String(pose));
        view.style.setProperty('--strike-shift', `${move.advance}px`);
      }
      if (p.action === 'hit') {
        const remaining = p.recoilTime / 120;
        view.style.setProperty('--recoil-pose', String(4 * remaining * (1 - remaining)));
      }
      const armor = p.barkArmorLayers > 0 ? 'active' : 'inactive';
      if (view.dataset.barkArmor !== armor) view.dataset.barkArmor = armor;
      view.style.translate = `${p.x}px`;
      view.style.setProperty('--lift', `${Math.max(0, p.y)}px`);
      view.style.zIndex = p.y > 10 ? '5' : '2';
      const shadow = view.querySelector<HTMLElement>('.character-shadow');
      if (shadow) {
        shadow.style.transform = `scaleX(${Math.max(.42, 1 - p.y / Math.max(fighterSpriteHeights[id] * 1.7, 1))})`;
        shadow.style.opacity = String(Math.max(.18, 1 - p.y / Math.max(fighterSpriteHeights[id] * 1.25, 1)));
      }
      if (p.armorEffect) {
        if (p.barkArmorLayers > 0) {
          p.armorEffect.style.left = p.x + 'px';
          p.armorEffect.style.bottom = (122 + p.y) + 'px';
        } else {
          p.armorEffect.remove();
          effectLifetimes.delete(p.armorEffect);
          p.armorEffect = undefined;
        }
      }
      const armorLabel = view.querySelector<HTMLElement>('[data-armor-label]');
      if (armorLabel) {
        if (armorLabel.hidden !== (p.barkArmorLayers <= 0)) armorLabel.hidden = p.barkArmorLayers <= 0;
        setHudText(armorLabel, p.barkArmorLayers > 0 ? `白層 ${p.barkArmorLayers}` : '');
      }
    }
    drawDebugHitboxes(arenaHeight);
  }

  function drawDebugHitboxes(stageHeight: number) {
    if (!debugHitboxes) return;
    const floor = stageHeight * .01;
    for (const id of ['p1', 'p2'] as const) {
      const p = players[id];
      const nodes = debugNodes[id];
      if (!p || !nodes) continue;
      const setRect = (node: HTMLElement, { left, bottom, width, height }: FightBox) => {
        node.style.left = `${left}px`;
        node.style.bottom = `${floor + bottom}px`;
        node.style.width = `${width}px`;
        node.style.height = `${height}px`;
      };
      setRect(nodes.body, { left: p.x - fighterCollisionGap / 2, bottom: p.y, width: fighterCollisionGap, height: 12 });
      const [body, head, hand] = getFighterHurtboxes(p, fighterSpriteHeights[id]);
      setRect(nodes.hurt, body);
      setRect(nodes.head, head);
      nodes.hand.hidden = !hand;
      if (hand) setRect(nodes.hand, hand);
      const strike = p.attackPhase === 'active'
        ? getBasicStrikeBox(p, p.comboStep as 1 | 2 | 3, fighterSpriteHeights[id]) : secondaryDebugBoxes.get(id);
      nodes.attack.hidden = !strike;
      if (strike) setRect(nodes.attack, strike);
      nodes.label.textContent = `${id.toUpperCase()} · ${p.action.toUpperCase()}${p.comboStep ? ` ${p.comboStep}` : ''} · ${strike ? 'ACTIVE' : p.attackPhase.toUpperCase()}`;
      nodes.label.style.left = `${p.x - 52}px`;
      nodes.label.style.bottom = `${floor + head.bottom + head.height + 8}px`;
    }
  }

  function effect(className: string, x: number, y: number, duration = 500) {
    const node = document.createElement('span');
    node.className = className;
    node.style.left = `${x}px`;
    node.style.bottom = `${y}px`;
    effects.append(node);
    effectLifetimes.set(node, duration);
    return node;
  }

  function canGuardNormally(target: FighterState) {
    return target.attackTime <= 0 && target.stunTime <= 0 && target.dashTime <= 0
      && target.movementDashTime <= 0 && target.specialTime <= 0 && target.secondaryTime <= 0
      && target.snaredTime <= 0 && !isHeld(target.id, 'charge');
  }

  function wantsGuard(id: PlayerId) {
    return practice && id === 'p2' && practiceGuard || isHeld(id, 'guard') || frameTaps.has(`${id}-guard`);
  }

  function guarded(target: FighterState, attacker: FighterState) {
    const isFacing = target.facing === (attacker.x > target.x ? 1 : -1);
    return isFacing && (target.shieldTime > 0 || canGuardNormally(target) && wantsGuard(target.id));
  }

  function applyDamage(target: FighterState, attacker: FighterState, hit: QueuedHit, blocked: boolean) {
    if (phase !== 'running' || target.health <= 0) return 0;
    const { damage: amount, knockback: force, source } = hit;
    const barkArmored = target.barkArmorLayers > 0;
    const baseReduction = target.shieldTime > 0 ? .16 : blocked ? .32 : 1;
    const reduced = baseReduction * (barkArmored ? .58 : 1);
    if (barkArmored) {
      target.barkArmorLayers = Math.max(0, target.barkArmorLayers - 1);
      effect(target.barkArmorLayers > 0 ? 'bark-armor-hit' : 'bark-armor-break', target.x, 126 + target.y, 420);
    }
    const damage = Math.max(1, Math.round(amount * reduced * 100) / 100);
    target.health = Math.max(0, Math.round(target.health * 100 - Math.round(damage * 100)) / 100);
    attacker.energy = Math.min(100, attacker.energy + (blocked ? 5 : 11));
    target.energy = Math.min(100, target.energy + (blocked ? 8 : 6));
    const heavyThreshold = source === 'basic' ? 7 : 10;
    const weight = amount >= heavyThreshold ? 3 : amount >= 5 ? 2 : 1;
    const stop = blocked ? 1 : weight === 3 ? 5 : weight === 2 ? 3 : 2;
    hitStopFrames = Math.max(hitStopFrames, stop);
    stage.dataset.hitStop = 'true';
    const contactX = hit.contact?.x ?? target.x + Math.sign(attacker.x - target.x) * fighterCollisionHalfWidth * .75;
    const contactY = (hit.contact?.y ?? target.y + fighterSpriteHeights[target.id] * .48) + arenaHeight * .01;
    if (blocked) {
      target.action = 'guard';
      setStatus(`${target.fighter.name} 格擋${source === 'secondary' ? '副攻' : '攻勢'}，受到 ${damage} 點傷害。${barkArmored ? ` 白層護甲剩 ${target.barkArmorLayers} 層。` : ''}`);
      effect('guard-burst', contactX, contactY, 145);
      playFeedback('guard');
    } else {
      target.stunTime = target.snaredTime > 0 ? 540 : (hit.hitStunMs ?? 460);
      target.recoilTime = 120;
      const targetView = element(`[data-fighter-view="${target.id}"]`);
      targetView.style.setProperty('--recoil-x', `${Math.sign(target.x - attacker.x) * (4 + weight * 4)}px`);
      target.action = 'hit';
      target.attackTime = 0;
      target.attackElapsed = 0;
      target.attackPhase = 'none';
      target.queuedLinks = 0;
      target.pendingAttackPresses = 0;
      target.secondaryTime = 0;
      if (target.fighter.special.type === 'branch-gale' && target.specialShotsFired === 0) target.specialTime = 0;
      target.comboWindow = 0;
      target.comboStep = 0;
      target.knockback = (attacker.x > target.x ? -1 : 1) * force;
      setStatus(source === 'secondary'
        ? `${attacker.fighter.name} 的${attacker.fighter.secondary.name}命中！`
        : source === 'special'
          ? `${attacker.fighter.name} 的${attacker.fighter.special.name}命中${target.fighter.name}！`
          : `${target.fighter.name} 受到攻擊！`);
      if (barkArmored) setStatus(`${target.fighter.name} 的白層護甲吸收衝擊，剩餘 ${target.barkArmorLayers} 層！`);
      const burst = effect('hit-burst', contactX, contactY, 160);
      burst.dataset.weight = String(weight);
      if (!preferences.reducedMotion) {
        const chips = effect('impact-chips', contactX, contactY, 145);
        chips.style.setProperty('--scatter', `${Math.sign(target.x - attacker.x) * (15 + 6 * weight)}px`);
      }
      const damagePop = effect('damage-pop', target.x, 178 + target.y, 560);
      damagePop.textContent = `-${damage}`;
      playFeedback('hit', weight);
    }
    return damage;
  }

  function resolveQueuedHits() {
    const hits = queuedHits.splice(0);
    for (const hit of hits) {
      if (phase !== 'running') break;
      const attacker = players[hit.attacker];
      const target = players[hit.target];
      const blocked = guarded(target, attacker);
      if (hit.effect === 'snare' || hit.effect === 'growth-snare') {
        if (!isGroundedFighter(target.y, target.vy)) {
          setStatus(`${attacker.fighter.special.name} 貼地纏根被跳開了！`);
          effect('whiff-ring', target.x, 116 + target.y, 260);
          playFeedback('whiff');
          continue;
        }
        if (!blocked) {
          target.snaredTime = hit.effectDurationMs ?? 980;
          target.movementDashTime = 0;
          if (target.dashTime > 0) {
            target.dashTime = 0;
            target.specialTime = 0;
          }
          effect(hit.effect === 'growth-snare' ? 'growth-snare-effect' : 'root-effect', target.x, 10 + target.y, target.snaredTime);
        }
      }
      const damage = applyDamage(target, attacker, hit, blocked);
      if (damage > 0 && (hit.effect === 'slow' || hit.effect === 'pollen')) {
        target.rootSlowTime = Math.max(target.rootSlowTime, hit.effectDurationMs ?? 690);
      }
      if (damage > 0 && hit.effect === 'slow') {
        const move = hit.source === 'secondary' ? attacker.fighter.secondary : attacker.fighter.special;
        setStatus(`${move.name} 命中，目標移動變慢！`);
      }
      if (damage > 0 && hit.effect === 'pollen') setStatus(`${attacker.fighter.secondary.name} 的花粉雲限制了對手靠近！`);
      if (damage > 0 && !blocked && hit.source === 'basic' && phase === 'running') {
        attacker.attackHit = true;
        attacker.comboHits += 1;
        attacker.comboTimer = target.stunTime;
        const comboPop = effect('combo-pop', attacker.x, 213 + attacker.y, 590);
        comboPop.textContent = `${attacker.comboHits} HIT`;
        setStatus(`${attacker.fighter.name} ${attacker.comboHits} 段連擊！`);
      }
    }
    if (phase !== 'running') return;
    if (players.p1.health <= 0 || players.p2.health <= 0) {
      if (practice) {
        players.p2.health = 100;
        return;
      }
      knockoutTime = 280;
      callout.textContent = 'KO';
      playFeedback('ko');
    }
  }

  function tryBasicHit(attacker: FighterState) {
    const target = players[other(attacker.id)];
    if ((target.x - attacker.x) * attacker.facing <= 0) return false;
    const step = attacker.comboStep as 1 | 2 | 3;
    const attack = attacker.fighter.basicAttacks[step];
    const strike = getBasicStrikeBox(attacker, step, fighterSpriteHeights[attacker.id]);
    const contact = getStrikeContact(strike, getFighterHurtboxes(target, fighterSpriteHeights[target.id]), attacker.facing);
    if (!contact) return false;
    queuedHits.push({
      attacker: attacker.id, target: target.id, damage: attack.damage, knockback: attack.knockback,
      hitStunMs: attack.hitStunMs, source: 'basic', contact,
    });
    return true;
  }

  function launchAttack(p: FighterState, step: number, queuedLinks: number) {
    p.comboStep = step;
    p.comboWindow = 0;
    p.queuedLinks = Math.min(3 - step, queuedLinks);
    const attack = p.fighter.basicAttacks[step as 1 | 2 | 3];
    p.attackElapsed = 0;
    p.attackTime = attack.startupMs + attack.activeMs + attack.recoveryMs;
    p.attackPhase = 'startup';
    p.attackResolved = false;
    p.attackHit = false;
    p.action = 'attack';
  }

  function startAttack(id: PlayerId, presses: number) {
    if (phase !== 'running') return;
    const p = players[id];
    if (!p || isHeld(id, 'charge') || wantsGuard(id)) return;
    const lockedMs = Math.max(p.stunTime, p.dashTime, p.movementDashTime, p.specialTime, p.secondaryTime, p.snaredTime);
    if (lockedMs > 0) {
      // A jab pressed in the final five frames starts on the first legal step.
      if (lockedMs <= 5 * fixedStepMs) p.pendingAttackPresses = presses;
      return;
    }
    if (p.attackTime > 0) {
      p.queuedLinks = Math.min(3 - p.comboStep, p.queuedLinks + presses);
      return;
    }
    if (p.comboWindow <= 0) p.comboStep = 0;
    launchAttack(p, Math.min(3, p.comboStep + 1), presses - 1);
  }

  function spawnSecondaryProjectile(owner: FighterState, definition: SecondaryAttackDefinition, kind: 'heart-leaf' | 'cone') {
    const node = document.createElement('span');
    node.className = kind === 'heart-leaf' ? 'heart-leaf-projectile' : 'cone-projectile';
    effects.append(node);
    const x = owner.x + owner.facing * 54;
    projectiles.push({
      owner: owner.id, x, y: kind === 'heart-leaf' ? 162 + owner.y : 128 + owner.y,
      originX: x, direction: owner.facing, element: node, kind,
      speed: kind === 'heart-leaf' ? 560 : 720, reach: definition.reach,
      travelled: 0, returning: false, damage: definition.damage, source: 'secondary', hitOutbound: false, hitReturn: false,
    });
  }

  function spawnSeedProjectile(owner: FighterState) {
    const volley = owner.fighter.special.volley;
    if (!volley) return;
    const node = document.createElement('span');
    node.className = 'seed-projectile';
    effects.append(node);
    const x = owner.x + owner.facing * 55;
    projectiles.push({
      owner: owner.id, x, y: 128 + owner.y, originX: x, direction: owner.facing, element: node,
      kind: 'seed', speed: volley.speed, reach: volley.reach, travelled: 0, returning: false,
      damage: volley.damagePerShot, damageCap: volley.damageCap, source: 'special', hitOutbound: false, hitReturn: false,
    });
  }

  function spawnSignatureProjectile(owner: FighterState, definition: ProjectileAttackDefinition, source: 'secondary' | 'special') {
    const kind: ProjectileKind = definition.motion === 'gust' ? 'silver-gust' : definition.motion === 'ground' ? 'sand-whirl' : 'arc-pod';
    const node = document.createElement('span');
    node.className = owner.fighter.id === 'terminalia' ? 'fiber-fruit-projectile'
      : kind === 'sand-whirl' ? 'sand-whirl-projectile' : kind === 'silver-gust' ? 'silver-gust-projectile' : 'arc-pod-projectile';
    effects.append(node);
    const x = owner.x + owner.facing * 56;
    projectiles.push({
      owner: owner.id, x, y: definition.launchHeight + (definition.motion === 'ground' ? 0 : owner.y), originX: x, direction: owner.facing, element: node,
      kind, speed: definition.speed, reach: definition.reach, travelled: 0, returning: false,
      damage: definition.damage, source, verticalSpeed: definition.verticalSpeed, gravity: definition.gravity,
      slideAfterLanding: definition.motion === 'arc-slide', landed: definition.motion === 'ground' || definition.motion === 'gust', knockback: definition.knockback,
      hitOutbound: false, hitReturn: false,
    });
  }

  function aimStrikeX(attacker: FighterState, reach: number) {
    const target = players[other(attacker.id)];
    const distance = Math.min(reach + fighterCollisionHalfWidth, Math.abs(target.x - attacker.x));
    return attacker.x + attacker.facing * distance;
  }

  function resolveMeleeSecondary(attacker: FighterState, definition: SecondaryAttackDefinition, strikeIndex = 0) {
    const target = players[other(attacker.id)];
    const verticalReach = definition.verticalReach ?? 72;
    const hurtboxes = getFighterHurtboxes(target, fighterSpriteHeights[target.id]);
    const rootPoint = definition.id === 'breathing-root' ? attacker.aimedStrike : undefined;
    let contact: QueuedHit['contact'];
    if (rootPoint) {
      effect('breathing-root-effect', rootPoint.x, 22 + rootPoint.y, 320);
      const root = { left: rootPoint.x - 8, width: 16, bottom: rootPoint.y, height: 62 };
      if (debugHitboxes) secondaryDebugBoxes.set(attacker.id, root);
      if (Math.abs(target.y - rootPoint.y) <= verticalReach) {
        contact = getStrikeContact(root, hurtboxes, attacker.facing);
      }
    } else if (definition.melee) {
      const strike = getForwardStrikeBox(attacker, fighterCollisionHalfWidth, definition.reach, definition.melee.centerHeight, verticalReach);
      if (debugHitboxes) secondaryDebugBoxes.set(attacker.id, strike);
      const trail = effect(definition.melee.effect, strike.left + strike.width / 2,
        arenaHeight * .01 + strike.bottom + strike.height / 2, Math.min(190, definition.multiHit?.intervalMs ?? 190));
      trail.dataset.meleeSwing = '';
      trail.dataset.facing = attacker.facing === 1 ? 'right' : 'left';
      trail.style.width = `${strike.width}px`;
      trail.style.height = `${strike.height}px`;
      if ((target.x - attacker.x) * attacker.facing > 0) contact = getStrikeContact(strike, hurtboxes, attacker.facing);
    }
    if (!contact) {
      if (strikeIndex === 0) {
        attacker.secondaryWhiffReported = true;
        setStatus(target.y > (rootPoint?.y ?? attacker.y) + verticalReach ? `${definition.name} 被跳躍躲過了！` : `${definition.name} 揮空了！`);
        playFeedback('whiff');
      }
      return;
    }
    const multiHit = definition.multiHit;
    const hitDamage = multiHit
      ? reserveDamageWithinCap(multiHit.damagePerHit, attacker.secondaryDamageUsed, multiHit.damageCap)
      : definition.damage;
    if (multiHit) attacker.secondaryDamageUsed += hitDamage;
    const finalStrike = !multiHit || strikeIndex >= multiHit.hits - 1;
    attacker.secondaryHits += 1;
    if (hitDamage > 0) queuedHits.push({
      attacker: attacker.id, target: target.id, damage: hitDamage, contact,
      knockback: multiHit ? (finalStrike ? multiHit.finalKnockback : definition.knockback ?? 24) : definition.knockback ?? 95,
      source: 'secondary', effect: definition.slowDurationMs ? 'slow' : undefined, effectDurationMs: definition.slowDurationMs,
    });
  }

  function spawnPollenCloud(owner: FighterState, definition: SecondaryAttackDefinition) {
    const radius = definition.zoneRadius ?? 88;
    const x = Math.max(radius, Math.min(arenaWidth - radius, owner.x + owner.facing * (definition.reach * .62)));
    const duration = definition.zoneDurationMs ?? 1400;
    const cloud = effect('pollen-cloud-effect', x, 54 + owner.y, duration);
    effectLifetimes.delete(cloud);
    cloud.dataset.facing = owner.facing === 1 ? 'right' : 'left';
    pollenZones.push({
      owner: owner.id, x, y: owner.y, radius, verticalReach: definition.verticalReach ?? 128,
      time: duration, damage: definition.damage, slowDurationMs: definition.slowDurationMs ?? 820,
      element: cloud, hit: false,
    });
  }

  function updatePollenZones(deltaMs: number) {
    for (let index = pollenZones.length - 1; index >= 0; index--) {
      const zone = pollenZones[index];
      zone.time = Math.max(0, zone.time - deltaMs);
      if (zone.time <= .001) {
        zone.element.remove();
        pollenZones.splice(index, 1);
        continue;
      }
      const target = players[other(zone.owner)];
      const inCloud = Math.abs(target.x - zone.x) <= zone.radius + fighterCollisionHalfWidth
        && Math.abs(target.y - zone.y) <= zone.verticalReach;
      if (!zone.hit && inCloud) {
        zone.hit = true;
        queuedHits.push({
          attacker: zone.owner, target: target.id, damage: zone.damage, knockback: 46,
          source: 'secondary', effect: 'pollen', effectDurationMs: zone.slowDurationMs,
        });
      }
    }
  }

  function startSecondary(id: PlayerId) {
    if (phase !== 'running') return;
    const p = players[id];
    const definition = p?.fighter.secondary;
    if (!p) return;
    if (!definition) {
      setStatus(`${p.fighter.name} 的副攻尚未開放，請選擇黃槿或木麻黃。`);
      return;
    }
    if (p.secondaryCooldown > 0) {
      setStatus(`${definition.name} 冷卻中，還要 ${(p.secondaryCooldown / 1000).toFixed(1)} 秒。`);
      return;
    }
    if (isHeld(id, 'charge') || p.stunTime > 0 || p.attackTime > 0 || p.dashTime > 0 || p.movementDashTime > 0 || p.specialTime > 0 || p.secondaryTime > 0 || p.snaredTime > 0) return;

    p.secondaryCooldown = definition.cooldownMs;
    p.secondaryTime = definition.recoveryMs ?? (definition.id === 'heart-boomerang' ? 700
      : definition.id === 'cone-volley' ? 650
        : definition.id === 'root-sweep' ? 520 : 550);
    p.secondaryElapsed = 0;
    p.secondaryShotsFired = 0;
    p.secondaryDamageUsed = 0;
    p.secondaryHits = 0;
    p.secondaryWhiffReported = false;
    p.comboWindow = 0;
    p.comboStep = 0;
    p.queuedLinks = 0;
    p.action = 'secondary';
    playFeedback('launch');

    if (definition.id === 'heart-boomerang') {
      spawnSecondaryProjectile(p, definition, 'heart-leaf');
      p.secondaryShotsFired = 1;
      effect(`secondary-flash secondary-flash--${id}`, p.x + p.facing * 64, 152 + p.y, 300);
      setStatus(`${p.fighter.name} 使出心葉回旋：飛出後還會折返！`);
    } else if (definition.id === 'cone-volley') {
      effect(`secondary-flash secondary-flash--${id}`, p.x + p.facing * 52, 142 + p.y, 300);
      setStatus(`${p.fighter.name} 瞄準發射兩枚毬果！`);
    } else if (definition.id === 'root-sweep') {
      effect('root-sweep-windup', p.x, 12 + p.y, 520);
      setStatus(`${p.fighter.name} 屈膝蓄力，根掃貼地而行！`);
    } else if (definition.id === 'branch-thrust') {
      const tip = effect('twig-thrust-windup', p.x + p.facing * 104, 136 + p.y, 450);
      tip.dataset.facing = p.facing === 1 ? 'right' : 'left';
      setStatus(`${p.fighter.name} 將木枝對準前方！`);
    } else if (definition.id === 'leucaena-flurry') {
      effect('leucaena-flurry-windup', p.x + p.facing * 66, 118 + p.y, definition.strikeAtMs ?? 300);
      setStatus(`${p.fighter.name} 展開羽葉，準備快速三連刺！`);
    } else if (definition.id === 'prop-root-sweep') {
      const windup = effect('prop-root-sweep-windup', p.x + p.facing * 84, 20 + p.y, definition.strikeAtMs ?? 360);
      windup.dataset.facing = p.facing === 1 ? 'right' : 'left';
      setStatus(`${p.fighter.name} 扎穩支柱根，準備重掃！`);
    } else if (definition.id === 'breathing-root') {
      p.aimedStrike = { x: aimStrikeX(p, definition.reach), y: 0 };
      const windup = effect('root-jab-windup', p.aimedStrike.x, 12 + p.aimedStrike.y, definition.strikeAtMs ?? 340);
      windup.dataset.facing = p.facing === 1 ? 'right' : 'left';
      setStatus(`${p.fighter.name} 瞄準泥地，鉛筆根將突起！`);
    } else if (definition.id === 'petal-fan') {
      const fan = effect('petal-fan-windup', p.x + p.facing * 100, 124 + p.y, definition.strikeAtMs ?? 170);
      fan.dataset.facing = p.facing === 1 ? 'right' : 'left';
      setStatus(`${p.fighter.name} 展開紅黃花瓣，準備扇形斬擊！`);
    } else if (definition.id === 'pollen-cloud') {
      spawnPollenCloud(p, definition);
      setStatus(`${p.fighter.name} 散出瓶刷花粉，短暫封住前方！`);
    } else if (definition.projectile) {
      effect(`secondary-flash secondary-flash--${id}`, p.x + p.facing * 58, 124 + p.y, 360);
      setStatus(definition.id === 'silver-gust'
        ? `${p.fighter.name} 揮出短程銀葉風刃！`
        : definition.id === 'fiber-fruit'
          ? `${p.fighter.name} 高拋纖果，瞄準前方落點！`
          : `${p.fighter.name} 將扁莢拋出弧線！`);
    } else {
      const windupClass = definition.id === 'grass-claw' ? 'grass-claw-windup'
        : definition.id === 'leaf-whip' ? 'leaf-whip-windup' : 'branch-whip-windup';
      effect(windupClass, p.x + p.facing * 70, 108 + p.y, definition.strikeAtMs ?? 320);
      setStatus(definition.id === 'grass-claw'
        ? `${p.fighter.name} 壓低身形，爪穗準備落斬！`
        : `${p.fighter.name} 展開長葉，瞄準前方鞭擊！`);
    }
  }

  function resolvePetalRing(attacker: FighterState) {
    const special = attacker.fighter.special;
    const target = players[other(attacker.id)];
    const radius = special.radius ?? 190;
    let blockedProjectiles = 0;
    for (let index = projectiles.length - 1; index >= 0; index--) {
      const projectile = projectiles[index];
      if (projectile.owner === attacker.id || Math.abs(projectile.x - attacker.x) > radius + 24) continue;
      projectile.element.remove();
      projectiles.splice(index, 1);
      blockedProjectiles += 1;
    }
    effect('petal-ring-effect', attacker.x, 118 + attacker.y, 580);
    const closeEnough = Math.abs(target.x - attacker.x) <= radius + fighterCollisionHalfWidth;
    const aligned = Math.abs(target.y - attacker.y) <= (special.verticalReach ?? 150);
    if (closeEnough && aligned) {
      attacker.specialHits += 1;
      queuedHits.push({ attacker: attacker.id, target: target.id, damage: special.damage ?? 11, knockback: special.knockback ?? 270, source: 'special' });
      setStatus(`${attacker.fighter.name} 展開香花風環，花瓣震開近身對手！`);
    } else if (blockedProjectiles) {
      setStatus(`${attacker.fighter.name} 的香花風環化解了飛行物！`);
    } else {
      attacker.specialWhiffReported = true;
      setStatus(`${attacker.fighter.special.name} 在身邊綻放，對手避開了風環！`);
      playFeedback('whiff');
    }
  }

  function resolveLeafVortex(attacker: FighterState) {
    const special = attacker.fighter.special;
    const target = players[other(attacker.id)];
    const radius = special.radius ?? 210;
    let blockedProjectiles = 0;
    for (let index = projectiles.length - 1; index >= 0; index--) {
      const projectile = projectiles[index];
      if (projectile.owner === attacker.id || Math.abs(projectile.x - attacker.x) > radius + 24) continue;
      projectile.element.remove();
      projectiles.splice(index, 1);
      blockedProjectiles += 1;
    }
    effect('canopy-vortex-effect', attacker.x, 122 + attacker.y, special.durationMs ?? 700);
    const closeEnough = Math.abs(target.x - attacker.x) <= radius + fighterCollisionHalfWidth;
    const aligned = Math.abs(target.y - attacker.y) <= (special.verticalReach ?? 150);
    if (closeEnough && aligned) {
      attacker.specialHits += 1;
      queuedHits.push({ attacker: attacker.id, target: target.id, damage: special.damage ?? 10, knockback: special.knockback ?? 250, source: 'special' });
      setStatus(`${attacker.fighter.name} 展開層傘落葉風，震退近身對手！`);
    } else if (blockedProjectiles) {
      setStatus(`${attacker.fighter.name} 的層傘落葉風化解了 ${blockedProjectiles} 枚飛行物！`);
    } else {
      attacker.specialWhiffReported = true;
      setStatus(`${special.name} 在身邊捲起落葉，對手已離開風圈！`);
      playFeedback('whiff');
    }
  }

  function resolveFlowerBloom(attacker: FighterState) {
    const special = attacker.fighter.special;
    const target = players[other(attacker.id)];
    const { x, y } = attacker.aimedStrike!;
    const bloom = effect('flower-bloom-effect', x, 120 + y, special.durationMs ?? 700);
    bloom.dataset.facing = attacker.facing === 1 ? 'right' : 'left';
    if (Math.abs(target.x - x) <= fighterCollisionHalfWidth && Math.abs(target.y - y) <= (special.verticalReach ?? 145)) {
      attacker.specialHits += 1;
      queuedHits.push({ attacker: attacker.id, target: target.id, damage: special.damage ?? 13, knockback: special.knockback ?? 245, source: 'special' });
      setStatus(`${attacker.fighter.name} 花色轉紅後綻放，黃紅花爆命中！`);
    } else {
      attacker.specialWhiffReported = true;
      setStatus(`${special.name} 由黃轉紅後爆開，對手看準預兆避開了！`);
      effect('whiff-ring', x, 116 + target.y, 280);
      playFeedback('whiff');
    }
  }

  function resolveBranchGale(attacker: FighterState) {
    const special = attacker.fighter.special;
    const target = players[other(attacker.id)];
    const reach = special.reach ?? 320;
    const arc = effect('branch-gale-effect', attacker.x + attacker.facing * Math.min(reach * .58, Math.abs(target.x - attacker.x)), 126 + target.y, special.durationMs ?? 800);
    arc.dataset.facing = attacker.facing === 1 ? 'right' : 'left';
    if (overlapsForwardHitbox(attacker, target, reach, special.verticalReach ?? 150, fighterCollisionHalfWidth)) {
      attacker.specialHits += 1;
      queuedHits.push({ attacker: attacker.id, target: target.id, damage: special.damage ?? 16, knockback: special.knockback ?? 340, source: 'special' });
      setStatus(`${attacker.fighter.name} 以長枝風鞭掃中遠方對手！`);
    } else {
      attacker.specialWhiffReported = true;
      setStatus(`${attacker.fighter.special.name} 揮空了，長枝正在收回！`);
      effect('whiff-ring', attacker.x + attacker.facing * reach, 116 + attacker.y, 280);
      playFeedback('whiff');
    }
  }

  function resolveGroundSnare(attacker: FighterState, growth = false) {
    const special = attacker.fighter.special;
    const target = players[other(attacker.id)];
    const reach = special.reach ?? 220;
    if (overlapsForwardHitbox(attacker, target, reach, special.verticalReach ?? 300, fighterCollisionHalfWidth)) {
      queuedHits.push({
        attacker: attacker.id, target: target.id, damage: special.damage ?? 15, knockback: special.knockback ?? 100,
        source: 'special', effect: growth ? 'growth-snare' : 'snare', effectDurationMs: special.bindDurationMs,
      });
      setStatus(growth ? `${attacker.fighter.name} 的羽葉根蔓向前延伸！` : `${attacker.fighter.name} 的根圈向地面伸展！`);
    } else if (!isGroundedFighter(target.y, target.vy)) {
      setStatus(`${special.name} 貼地生長，對手跳過束縛區！`);
      effect('whiff-ring', target.x, 116 + target.y, 260);
      playFeedback('whiff');
    } else {
      attacker.specialWhiffReported = true;
      setStatus(`${special.name} 未能纏住對手，需再靠近一些。`);
      playFeedback('whiff');
    }
  }

  function resolveRootWall(attacker: FighterState) {
    const special = attacker.fighter.special;
    const target = players[other(attacker.id)];
    attacker.rootWallDirection = attacker.facing;
    attacker.rootWallX = attacker.x + attacker.rootWallDirection * (special.reach ?? 150);
    attacker.rootWallTime = special.barrierDurationMs ?? 1500;
    const wall = effect('root-wall-effect', attacker.rootWallX, 28, attacker.rootWallTime);
    wall.dataset.facing = attacker.rootWallDirection === 1 ? 'right' : 'left';
    if (overlapsForwardHitbox(attacker, target, special.reach ?? 150, special.verticalReach ?? 160, fighterCollisionHalfWidth)) {
      attacker.specialHits += 1;
      queuedHits.push({ attacker: attacker.id, target: target.id, damage: special.damage ?? 9, knockback: special.knockback ?? 195, source: 'special' });
      setStatus(`${attacker.fighter.name} 升起拱根壁，撞退近身對手！`);
    } else {
      setStatus(`${attacker.fighter.name} 升起拱根壁，攔截正面飛行物！`);
    }
  }

  function prepareRootArray(attacker: FighterState) {
    const pattern = attacker.fighter.special.rootArray;
    if (!pattern) return;
    const target = players[other(attacker.id)];
    const width = stage.clientWidth;
    const edge = Math.min(100, Math.max(54, width * .08));
    attacker.rootArrayPoints = Array.from({ length: pattern.hits }, (_, index) => {
      const offset = (index - (pattern.hits - 1) / 2) * pattern.spacing;
      return Math.max(edge, Math.min(width - edge, target.x + offset));
    });
    attacker.rootArrayPoints.forEach((x, index) => {
      const warning = effect('root-array-warning', x, 10, attacker.fighter.special.durationMs ?? 1000);
      warning.style.animationDelay = `${(index * pattern.intervalMs) / 1000}s`;
      warning.dataset.rootIndex = String(index + 1);
    });
  }

  function resolveRootArrayStrike(attacker: FighterState, strikeIndex: number) {
    const special = attacker.fighter.special;
    const pattern = special.rootArray;
    const target = players[other(attacker.id)];
    if (!pattern) return;
    const rootX = attacker.rootArrayPoints[strikeIndex] ?? target.x;
    effect('breathing-root-impact', rootX, 8, 380);
    const grounded = isGroundedFighter(target.y, target.vy);
    const inSpot = Math.abs(target.x - rootX) <= fighterCollisionHalfWidth + 25;
    const aligned = Math.abs(target.y) <= pattern.verticalReach;
    if (!grounded || !inSpot || !aligned) {
      if (strikeIndex === 0) {
        attacker.specialWhiffReported = true;
        setStatus(!grounded ? '呼吸根陣被跳躍躲過了！' : '呼吸根陣的根簇冒出，對手及時離開！');
        effect('whiff-ring', rootX, 116 + target.y, 240);
        playFeedback('whiff');
      }
      return;
    }
    const damage = reserveDamageWithinCap(pattern.damagePerRoot, attacker.specialDamageUsed, pattern.damageCap);
    if (damage <= 0) return;
    attacker.specialDamageUsed += damage;
    attacker.specialHits += 1;
    queuedHits.push({ attacker: attacker.id, target: target.id, damage, knockback: strikeIndex === pattern.hits - 1 ? 120 : 35, source: 'special', effect: 'slow', effectDurationMs: pattern.slowMs });
    setStatus(`海茄冬第 ${strikeIndex + 1} 簇呼吸根冒出！`);
  }

  function startSpecial(id: PlayerId) {
    if (phase !== 'running') return;
    const p = players[id];
    if (!p || isHeld(id, 'charge') || p.stunTime > 0 || p.snaredTime > 0 || p.movementDashTime > 0 || p.secondaryTime > 0) return;
    const special = p.fighter.special;
    if (special.type === 'dash' && !isGroundedFighter(p.y, p.vy)) return;
    if (p.specialCooldown > 0) {
      setStatus(`${special.name} 冷卻中，還要 ${(p.specialCooldown / 1000).toFixed(1)} 秒。`);
      return;
    }
    if (p.energy < special.energyCost) {
      setStatus(`氣勢不足！累積到 ${special.energyCost}% 才能施放植物絕招。`);
      return;
    }
    p.energy -= special.energyCost;
    p.specialCooldown = special.cooldownMs;
    p.specialElapsed = 0;
    p.specialShotsFired = 0;
    p.specialDamageUsed = 0;
    p.specialHits = 0;
    p.specialWhiffReported = false;
    p.comboWindow = 0;
    p.comboStep = 0;
    p.queuedLinks = 0;
    p.attackTime = 0;
    p.attackElapsed = 0;
    p.attackPhase = 'none';
    p.specialTime = special.durationMs ?? (special.type === 'seed' ? 700 : 470);
    playFeedback('launch');
    switch (special.type) {
      case 'shield':
        p.shieldTime = 1200;
        p.action = 'special';
        setStatus(`${p.fighter.name} 展開心葉風盾！`);
        break;
      case 'dash':
        p.dashTime = 450;
        p.dashResolved = false;
        p.action = 'dash';
        setStatus(`${p.fighter.name} 迎著飛砂突進！`);
        break;
      case 'snare': {
        p.action = 'special';
        break;
      }
      case 'growth-snare':
        p.action = 'special';
        effect('growth-snare-windup', p.x + p.facing * 112, 14 + p.y, special.strikeAtMs ?? 210);
        setStatus(`${p.fighter.name} 的羽葉展開，根蔓將向前生長！`);
        break;
      case 'root-wall':
        p.action = 'special';
        effect('root-wall-windup', p.x + p.facing * (special.reach ?? 150), 22 + p.y, special.strikeAtMs ?? 270);
        setStatus(`${p.fighter.name} 扎穩支柱根，準備升起拱根壁！`);
        break;
      case 'leaf-vortex':
        p.action = 'special';
        effect('canopy-vortex-windup', p.x, 118 + p.y, special.strikeAtMs ?? 160);
        setStatus(`${p.fighter.name} 張開層狀樹冠，落葉風即將展開！`);
        break;
      case 'flower-bloom': {
        p.action = 'special';
        p.aimedStrike = { x: aimStrikeX(p, special.reach ?? 235), y: p.y };
        const warning = effect('flower-bloom-windup', p.aimedStrike.x, 120 + p.aimedStrike.y, special.strikeAtMs ?? 520);
        warning.dataset.facing = p.facing === 1 ? 'right' : 'left';
        setStatus(`${p.fighter.name} 的黃花開始轉紅，花爆蓄勢中！`);
        break;
      }
      case 'bark-armor':
        p.action = 'special';
        p.barkArmorLayers = special.armorLayers ?? 3;
        p.barkArmorTime = special.armorDurationMs ?? 3000;
        p.armorEffect = effect('bark-armor-effect', p.x, 122 + p.y, p.barkArmorTime);
        setStatus(`${p.fighter.name} 展開白層樹皮護甲，剩餘 ${p.barkArmorLayers} 層！`);
        break;
      case 'leaf-reflect':
        p.action = 'special';
        p.reflectReady = true;
        effect('silver-reflect-effect', p.x, 132 + p.y, special.durationMs ?? 1000);
        setStatus(`${p.fighter.name} 舉起銀葉反照，可偏轉一枚飛行物！`);
        break;
      case 'root-array':
        p.action = 'special';
        prepareRootArray(p);
        setStatus(`${p.fighter.name} 預告呼吸根陣，三簇根會依序冒出！`);
        break;
      case 'seed': {
        p.action = 'special';
        setStatus(`${p.fighter.name} 連續射出三枚紅籽！`);
        break;
      }
      case 'pod-slide':
        p.action = 'special';
        setStatus(`${p.fighter.name} 拋出漂莢，落地後會沿砂地滑行！`);
        break;
      case 'sand-whirl':
        p.action = 'special';
        setStatus(`${p.fighter.name} 揮起短程爪穗砂旋！`);
        break;
      case 'petal-ring':
        p.action = 'special';
        setStatus(`${p.fighter.name} 香花蓄勢，花瓣將向四周展開！`);
        break;
      case 'branch-gale':
        p.action = 'special';
        setStatus(`${p.fighter.name} 蓄力張開長枝風鞭！`);
        break;
    }
    updateHud();
  }

  function reportSeedVolleyWhiff(owner: FighterState) {
    const volley = owner.fighter.special.volley;
    if (!volley || owner.specialHits > 0 || owner.specialWhiffReported || owner.specialShotsFired < volley.shots) return;
    owner.specialWhiffReported = true;
    setStatus(`${owner.fighter.special.name} 射空了！`);
    playFeedback('whiff');
  }

  function updateProjectiles(deltaSeconds: number, width: number) {
    for (let index = projectiles.length - 1; index >= 0; index--) {
      const projectile = projectiles[index];
      const previousX = projectile.x;
      if (projectile.kind === 'arc-pod' && !projectile.landed) {
        projectile.y += (projectile.verticalSpeed ?? 0) * deltaSeconds;
        projectile.verticalSpeed = (projectile.verticalSpeed ?? 0) - (projectile.gravity ?? 900) * deltaSeconds;
        if (projectile.verticalSpeed <= 0 && projectile.y <= 54) {
          projectile.y = 54;
          projectile.landed = true;
          projectile.verticalSpeed = 0;
          if (projectile.slideAfterLanding) {
            projectile.kind = 'sliding-pod';
            projectile.element.className = 'sliding-pod-projectile';
          }
        }
      }
      if (projectile.kind === 'heart-leaf' && projectile.returning) {
        projectile.direction = projectile.originX >= projectile.x ? 1 : -1;
      }
      const remaining = projectile.returning ? Math.abs(projectile.originX - previousX) : projectile.reach - projectile.travelled;
      const travel = Math.min(projectile.speed * deltaSeconds, Math.max(0, remaining));
      projectile.x += projectile.direction * travel;
      projectile.travelled += travel;
      projectile.element.style.left = `${projectile.x}px`;
      projectile.element.style.bottom = `${projectile.y}px`;
      const target = players[other(projectile.owner)];
      // Each projectile skin has fixed dimensions in arena units, including the reflected and landed forms.
      const skin = projectile.element.className;
      let size = projectileSizes.get(skin);
      if (!size) {
        size = { width: projectile.element.offsetWidth, height: projectile.element.offsetHeight };
        projectileSizes.set(skin, size);
      }
      const projectileHalfWidth = size.width / 2;
      let intercepted = false;
      for (const defenderId of ['p1', 'p2'] as const) {
        const defender = players[defenderId];
        if (defender.id === projectile.owner || defender.rootWallTime <= 0 || projectile.y > 255) continue;
        const wallDirection = defender.rootWallDirection;
        const wallApproach = Math.sign(projectile.direction) === -wallDirection;
        const wallSpan = Math.min(previousX, projectile.x) - projectileHalfWidth <= defender.rootWallX + 24
          && Math.max(previousX, projectile.x) + projectileHalfWidth >= defender.rootWallX - 24;
        if (wallApproach && wallSpan) {
          effect('root-wall-block', defender.rootWallX, projectile.y, 260);
          setStatus(`${defender.fighter.special.name} 攔截了${players[projectile.owner].fighter.name}的飛行物！`);
          playFeedback('guard');
          projectile.element.remove();
          projectiles.splice(index, 1);
          intercepted = true;
          break;
        }
      }
      if (intercepted) continue;
      const floor = arenaHeight * .01;
      const box = { left: projectile.x - projectileHalfWidth, bottom: projectile.y - floor - size.height / 2, ...size };
      const contact = getStrikeContact(box, getFighterHurtboxes(target, fighterSpriteHeights[target.id]), projectile.direction);
      if (contact) {
        if (target.reflectReady && target.specialTime > 0 && !projectile.reflected) {
          const formerOwner = players[projectile.owner];
          target.reflectReady = false;
          projectile.owner = target.id;
          projectile.direction = projectile.direction === 1 ? -1 : 1;
          projectile.originX = projectile.x;
          projectile.travelled = 0;
          projectile.reach = Math.max(90, Math.abs(formerOwner.x - projectile.x) + 70);
          projectile.kind = 'reflected';
          projectile.reflected = true;
          projectile.returning = false;
          projectile.source = 'special';
          projectile.verticalSpeed = 0;
          projectile.gravity = 0;
          projectile.landed = true;
          projectile.hitOutbound = false;
          projectile.hitReturn = false;
          projectile.element.className = 'reflected-projectile';
          setStatus(`${target.fighter.name} 的銀葉反照偏轉來襲飛行物，攻擊歸屬已反轉！`);
          effect('silver-reflect-hit', contact.x, floor + contact.y, 380);
          playFeedback('guard');
          continue;
        }
        if (projectile.reflected) {
          const reflector = players[projectile.owner];
          reflector.specialHits += 1;
          queuedHits.push({ attacker: reflector.id, target: target.id, damage: projectile.damage, knockback: projectile.knockback ?? 125, source: 'special', contact });
          projectile.element.remove();
          projectiles.splice(index, 1);
          continue;
        }
        if (projectile.kind === 'seed') {
          const owner = players[projectile.owner];
          const cap = projectile.damageCap ?? projectile.damage;
          const damage = reserveDamageWithinCap(projectile.damage, owner.specialDamageUsed, cap);
          if (damage > 0) {
            owner.specialDamageUsed += damage;
            owner.specialHits += 1;
            queuedHits.push({ attacker: projectile.owner, target: target.id, damage, knockback: 110, source: 'special', contact });
          }
          projectile.element.remove();
          projectiles.splice(index, 1);
          continue;
        }
        if (projectile.kind === 'cone') {
          const owner = players[projectile.owner];
          const cap = owner.fighter.secondary.damageCap ?? projectile.damage;
          const damage = reserveDamageWithinCap(projectile.damage, owner.secondaryDamageUsed, cap);
          if (damage > 0) {
            owner.secondaryDamageUsed += damage;
            owner.secondaryHits += 1;
            queuedHits.push({ attacker: projectile.owner, target: target.id, damage, knockback: 105, source: 'secondary', contact });
          }
          projectile.element.remove();
          projectiles.splice(index, 1);
          continue;
        }

        if (projectile.kind === 'arc-pod' || projectile.kind === 'sliding-pod' || projectile.kind === 'sand-whirl') {
          const owner = players[projectile.owner];
          if (projectile.source === 'special') owner.specialHits += 1;
          else owner.secondaryHits += 1;
          queuedHits.push({
            attacker: projectile.owner, target: target.id, damage: projectile.damage,
            knockback: projectile.knockback ?? 85, source: projectile.source, contact,
          });
          projectile.element.remove();
          projectiles.splice(index, 1);
          continue;
        }

        const alreadyHitThisPass = projectile.returning ? projectile.hitReturn : projectile.hitOutbound;
        if (!alreadyHitThisPass) {
          if (projectile.returning) projectile.hitReturn = true;
          else projectile.hitOutbound = true;
          players[projectile.owner].secondaryHits += 1;
          queuedHits.push({ attacker: projectile.owner, target: target.id, damage: projectile.damage, knockback: 72, source: 'secondary', contact });
        }
      }

      const hasLeftArena = projectile.x < -40 || projectile.x > width + 40;
      const boomerangReturned = projectile.kind === 'heart-leaf' && projectile.returning && travel === remaining;
      const coneExpired = projectile.kind === 'cone' && projectile.travelled >= projectile.reach;
      const signatureProjectile = projectile.kind === 'arc-pod' || projectile.kind === 'sliding-pod'
        || projectile.kind === 'sand-whirl' || projectile.kind === 'silver-gust';
      const signatureExpired = signatureProjectile && (projectile.travelled >= projectile.reach
        || (projectile.kind === 'arc-pod' && projectile.landed && !projectile.slideAfterLanding));
      const reflectedExpired = projectile.reflected && projectile.travelled >= projectile.reach;
      if (hasLeftArena || boomerangReturned || coneExpired || signatureExpired || reflectedExpired) {
        const owner = players[projectile.owner];
        projectile.element.remove();
        projectiles.splice(index, 1);
        if (projectile.kind === 'seed') reportSeedVolleyWhiff(owner);
        if (signatureProjectile && projectile.source === 'special' && owner.specialHits === 0 && !owner.specialWhiffReported) {
          owner.specialWhiffReported = true;
          setStatus(`${owner.fighter.special.name} 飛過了對手！`);
          playFeedback('whiff');
        } else if (signatureProjectile && projectile.source === 'secondary' && owner.secondaryHits === 0 && !owner.secondaryWhiffReported) {
          owner.secondaryWhiffReported = true;
          setStatus(`${owner.fighter.secondary.name} 揮空了！`);
          playFeedback('whiff');
        }
        if (projectile.source === 'secondary' && owner.secondaryHits === 0 && !owner.secondaryWhiffReported
          && (projectile.kind === 'heart-leaf' || owner.secondaryShotsFired >= 2)) {
          owner.secondaryWhiffReported = true;
          setStatus(`${owner.fighter.secondary.name} 揮空了！`);
          playFeedback('whiff');
        }
      } else if (projectile.kind === 'heart-leaf' && !projectile.returning && projectile.travelled >= projectile.reach) {
        projectile.returning = true;
      } else if (projectile.kind === 'seed' && projectile.travelled >= projectile.reach) {
        const owner = players[projectile.owner];
        projectile.element.remove();
        projectiles.splice(index, 1);
        reportSeedVolleyWhiff(owner);
      }
    }
  }

  function finishRound(winner: FighterState, reason: string) {
    if (phase !== 'running') return;
    phase = 'round-over';
    held.clear();
    pendingPresses.clear();
    pendingTaps.clear();
    queuedHits.length = 0;
    clearTransientCombatEffects();
    winner.rounds += 1;
    callout.textContent = reason;
    updateHud();
    const isMatchOver = winner.rounds >= 2;
    if (isMatchOver) {
      phase = 'match-over';
      audio.pauseMusic();
      setOverlay('MATCH WINNER', `${playerLabel(winner.id)} ${winner.fighter.name} 勝出！`, `${winner.fighter.fact} 這場由 ${playerLabel(winner.id)} 拿下擂台。`, '再戰一次', beginMatch, '更換角色', returnToSetup);
    } else {
      setOverlay('ROUND WINNER', `${playerLabel(winner.id)} ${winner.fighter.name} 拿下本回合`, `${reason === '時間到' ? '時間結束，以剩餘生命值判定。' : '再贏一回合就能取得這場勝利。'}`, '下一回合', () => startRound(), '更換角色', returnToSetup);
    }
  }

  function finishRoundDraw(copy: string) {
    if (phase !== 'running') return;
    phase = 'round-over';
    held.clear();
    pendingPresses.clear();
    pendingTaps.clear();
    queuedHits.length = 0;
    clearTransientCombatEffects();
    callout.textContent = '平手';
    updateHud();
    setOverlay('ROUND DRAW', '本回合平手', `${copy} 雙方勝場維持不變。`, '重賽本回合', () => startRound(), '更換角色', returnToSetup);
  }

  function clearTransientCombatEffects() {
    projectiles.splice(0).forEach((projectile) => projectile.element.remove());
    effects.replaceChildren();
    effectLifetimes.clear();
    delete stage.dataset.hitStop;
    hitStopFrames = 0;
    for (const id of ['p1', 'p2'] as const) {
      const p = players[id];
      if (!p) continue;
      p.snaredTime = 0;
      p.specialTime = 0;
      p.secondaryTime = 0;
      p.barkArmorLayers = 0;
      p.barkArmorTime = 0;
    }
    pollenZones.splice(0).forEach((zone) => zone.element.remove());
  }

  function pauseMatch(message = '準備好後繼續這場比賽。') {
    if (phase === 'running' || phase === 'countdown') {
      pausedPhase = phase;
      phase = 'paused';
      audio.pauseMusic();
      match.dataset.paused = 'true';
      stopFrameLoop();
      clearLiveInput();
      callout.textContent = '';
      setOverlay('PAUSED', '對戰暫停', message, '繼續對戰', () => {
        phase = pausedPhase;
        void audio.resumeMusic();
        hideOverlay();
        delete match.dataset.paused;
        updateCallout();
        startFrameLoop();
      }, '重新開始', beginMatch);
      startFrameLoop();
    }
  }

  function returnToSetup() {
    audio.stopMusic();
    stopFrameLoop();
    clearLiveInput();
    queuedHits.length = 0;
    clearTransientCombatEffects();
    phase = 'setup';
    startFrameLoop();
    delete match.dataset.paused;
    confirmed.p1 = false;
    confirmed.p2 = false;
    match.hidden = true;
    setup.hidden = false;
    hideOverlay();
    callout.textContent = '';
    updateConfirmationUI();
    setup.scrollIntoView({ block: 'start', behavior: 'instant' });
    element('[data-quick-fight]').focus({ preventScroll: true });
  }

  function processInputEdges() {
    const pressed = new Set(pendingPresses);
    pendingPresses.clear();
    for (const id of ['p1', 'p2'] as const) {
      if (pressed.has(`${id}-jump`)) jump(id);
      if (pressed.has(`${id}-special`)) startSpecial(id);
      if (pressed.has(`${id}-secondary`)) startSecondary(id);
      const presses = players[id].pendingAttackPresses;
      if (presses > 0) {
        players[id].pendingAttackPresses = 0;
        startAttack(id, presses);
      }
    }
  }

  function moveAndAnimate(deltaMs: number) {
    const dt = deltaMs / 1000;
    const width = arenaWidth;
    const edge = Math.min(112, Math.max(58, width * .1));
    const oldX: Record<PlayerId, number> = { p1: players.p1.x, p2: players.p2.x };
    const previouslyAbove = clearingFighter();
    const activeAttackers: PlayerId[] = [];
    const dashCandidates = new Set<PlayerId>();

    for (const id of ['p1', 'p2'] as const) {
      const p = players[id];
      p.rootWallTime = Math.max(0, p.rootWallTime - deltaMs);
      p.shieldTime = Math.max(0, p.shieldTime - deltaMs);
      p.barkArmorTime = Math.max(0, p.barkArmorTime - deltaMs);
      if (p.barkArmorTime === 0) p.barkArmorLayers = 0;
      p.specialCooldown = Math.max(0, p.specialCooldown - deltaMs);
      p.rootSlowTime = Math.max(0, p.rootSlowTime - deltaMs);
      p.movementDashTime = Math.max(0, p.movementDashTime - deltaMs);
      p.snaredTime = Math.max(0, p.snaredTime - deltaMs);
      p.stunTime = Math.max(0, p.stunTime - deltaMs);
      p.recoilTime = Math.max(0, p.recoilTime - deltaMs);
      p.comboTimer = Math.max(0, p.comboTimer - deltaMs);
      if (p.comboTimer === 0) p.comboHits = 0;
      if (p.comboWindow > 0) {
        p.comboWindow = Math.max(0, p.comboWindow - deltaMs);
        if (p.comboWindow === 0 && p.attackTime <= 0) p.comboStep = 0;
      }

      if (p.attackTime > 0) {
        const attack = p.fighter.basicAttacks[p.comboStep as 1 | 2 | 3];
        const total = attack.startupMs + attack.activeMs + attack.recoveryMs;
        // Advance over the grounded startup frames. Arena and body collision resolve this step for both players below.
        const steppingMs = Math.min(deltaMs, Math.max(0, attack.startupMs - p.attackElapsed));
        if (steppingMs > 0 && isGroundedFighter(p.y, p.vy)) {
          const stepIn = p.comboStep === 1 ? p.jabStepIn : attack.stepIn;
          const stride = stepIn * (p.rootSlowTime > 0 ? .52 : 1);
          p.x += p.facing * stride * steppingMs / attack.startupMs;
        }
        p.attackElapsed = Math.min(total, p.attackElapsed + deltaMs);
        p.attackTime = Math.max(0, total - p.attackElapsed);
        if (p.attackElapsed < attack.startupMs) p.attackPhase = 'startup';
        else if (p.attackElapsed < attack.startupMs + attack.activeMs) {
          if (p.attackPhase === 'startup') playFeedback('swing', p.comboStep);
          p.attackPhase = 'active';
          if (!p.attackResolved) activeAttackers.push(id);
        } else {
          if (p.attackPhase !== 'recovery' && !p.attackResolved) {
            setStatus(`${p.fighter.name} 揮空了，靠近一點再出招。`);
          }
          p.attackPhase = 'recovery';
        }

        if (p.attackPhase === 'recovery' && p.attackHit && p.queuedLinks > 0) {
          launchAttack(p, p.comboStep + 1, p.queuedLinks - 1);
        } else if (p.attackTime === 0) {
          p.attackPhase = 'none';
          if (p.queuedLinks > 0 && p.comboStep < 3 && p.stunTime <= 0) launchAttack(p, p.comboStep + 1, p.queuedLinks - 1);
          else if (p.comboStep < 3) { p.comboWindow = 300; p.action = 'idle'; }
          else { p.comboStep = 0; p.action = 'idle'; }
        }
      } else {
        p.attackPhase = 'none';
      }

      if (p.stunTime > 0) {
        p.action = 'hit';
        p.x += p.knockback * dt;
        p.knockback *= Math.pow(.07, dt);
      } else {
        const direction = (isHeld(id, 'right') || frameTaps.has(`${id}-right`) ? 1 : 0) - (isHeld(id, 'left') || frameTaps.has(`${id}-left`) ? 1 : 0);
        if (p.dashTime > 0) {
          dashCandidates.add(id);
          p.dashTime = Math.max(0, p.dashTime - deltaMs);
          p.x += p.facing * 730 * dt;
          p.action = 'dash';
        } else if (p.movementDashTime > 0) {
          p.x += p.movementDashDirection * movementDashSpeed * dt;
          p.action = 'dash';
        } else if (p.specialTime > 0) {
          p.action = 'special';
        } else if (p.secondaryTime > 0) {
          p.action = 'secondary';
        } else if (p.snaredTime > 0) {
          p.action = 'snared';
        } else if (isHeld(id, 'charge') && p.attackTime <= 0) {
          p.energy = Math.min(100, p.energy + energyChargeRate * dt);
          p.action = p.energy >= 100 ? 'idle' : 'charge';
          if (p.energy >= 100) held.delete(id + '-charge');
        } else {
          const guarding = canGuardNormally(p) && (wantsGuard(id) || p.shieldTime > 0);
          const canMove = p.attackTime <= 0;
          if (direction && canMove && !guarding) {
            const airborne = p.y > 0 || p.vy > 0;
            const airSpeed = airborne ? 1.5 : 1;
            const groundSlow = p.rootSlowTime > 0 && p.y <= 0 ? .52 : 1;
            p.x += direction * p.fighter.speed * groundSlow * airSpeed * dt;
            p.action = airborne ? 'jump' : 'run';
          } else if (guarding) {
            p.action = 'guard';
          } else if (p.attackTime > 0) {
            p.action = 'attack';
          } else {
            p.action = p.y > 0 || p.vy > 0 ? 'jump' : 'idle';
          }
        }
      }

      if (p.y > 0 || p.vy > 0) {
        p.y += (p.vy - gravity * dt / 2) * dt;
        p.vy -= gravity * dt;
        if (p.y <= 0) { p.y = 0; p.vy = 0; }
      }
      p.x = Math.max(edge, Math.min(width - edge, p.x));
    }

    // Keep body collision until the airborne fighter's feet clear its opponent's full sprite height.
    const proposedPositions = { p1: players.p1.x, p2: players.p2.x };
    let resolvedPositions = proposedPositions;
    if (!clearingFighter()) {
      if (Math.abs(oldX.p1 - oldX.p2) < fighterCollisionGap - .001) {
        const upper = previouslyAbove ?? (players.p1.y > players.p2.y ? 'p1' : 'p2');
        const lower = other(upper);
        const relativeX = oldX[upper] - oldX[lower];
        resolvedPositions = separateLanding(proposedPositions, upper, fighterCollisionGap,
          edge, width - edge, relativeX === 0 ? proposedPositions[upper] >= proposedPositions[lower] : relativeX > 0);
      } else {
        resolvedPositions = resolveBodyCollision(oldX, proposedPositions, fighterCollisionGap);
      }
    }
    players.p1.x = resolvedPositions.p1;
    players.p2.x = resolvedPositions.p2;
    const near = Math.abs(players.p1.x - players.p2.x) < 145 && Math.abs(players.p1.y - players.p2.y) < 165;
    const crossed = (oldX.p1 < oldX.p2) !== (players.p1.x < players.p2.x);
    markerTime = near || crossed ? 320 : Math.max(0, markerTime - deltaMs);

    for (const id of ['p1', 'p2'] as const) {
      const p = players[id];
      const dx = players[other(id)].x - p.x;
      if (p.attackTime <= 0 && p.secondaryTime <= 0 && dx !== 0) p.facing = dx > 0 ? 1 : -1;
    }
    // Both fighters finish moving before either one's timed strikes are tested.
    const windCasters: FighterState[] = [];
    for (const id of ['p1', 'p2'] as const) {
      const p = players[id];
      if (p.specialTime > 0) {
        p.specialElapsed += deltaMs;
        const special = p.fighter.special;
        if (special.type === 'seed' && special.volley) {
          const volley = special.volley;
          const firstShotAt = 50;
          while (p.specialShotsFired < volley.shots
            && p.specialElapsed >= firstShotAt + p.specialShotsFired * volley.intervalMs) {
            spawnSeedProjectile(p);
            p.specialShotsFired += 1;
          }
        } else if (special.type === 'root-array' && special.rootArray) {
          const pattern = special.rootArray;
          while (p.specialShotsFired < pattern.hits
            && p.specialElapsed >= (special.strikeAtMs ?? 280) + p.specialShotsFired * pattern.intervalMs) {
            resolveRootArrayStrike(p, p.specialShotsFired);
            p.specialShotsFired += 1;
          }
        } else if (p.specialShotsFired === 0 && p.specialElapsed >= (special.type === 'snare' ? 0 : special.strikeAtMs ?? 100)) {
          if ((special.type === 'pod-slide' || special.type === 'sand-whirl') && special.projectile) {
            spawnSignatureProjectile(p, special.projectile, 'special');
          } else if (special.type === 'petal-ring' || special.type === 'leaf-vortex') {
            windCasters.push(p);
          } else if (special.type === 'branch-gale') {
            resolveBranchGale(p);
          } else if (special.type === 'snare') {
            resolveGroundSnare(p);
          } else if (special.type === 'growth-snare') {
            resolveGroundSnare(p, true);
          } else if (special.type === 'root-wall') {
            resolveRootWall(p);
          } else if (special.type === 'flower-bloom') {
            resolveFlowerBloom(p);
          }
          p.specialShotsFired = 1;
        }
      }
      p.specialTime = Math.max(0, p.specialTime - deltaMs);
      if (p.specialTime === 0) p.reflectReady = false;
      p.secondaryCooldown = Math.max(0, p.secondaryCooldown - deltaMs);
      if (p.secondaryTime > 0) {
        p.secondaryElapsed += deltaMs;
        p.secondaryTime = Math.max(0, p.secondaryTime - deltaMs);
        const definition = p.fighter.secondary;
        if (definition?.id === 'cone-volley') {
          const launchAt = [120, 340];
          while (p.secondaryShotsFired < launchAt.length && p.secondaryElapsed >= launchAt[p.secondaryShotsFired]) {
            spawnSecondaryProjectile(p, definition, 'cone');
            p.secondaryShotsFired += 1;
          }
        } else if (definition?.projectile && p.secondaryShotsFired === 0
          && p.secondaryElapsed >= (definition.strikeAtMs ?? 120)) {
          spawnSignatureProjectile(p, definition.projectile, 'secondary');
          p.secondaryShotsFired = 1;
        } else if (definition?.multiHit) {
          const multiHit = definition.multiHit;
          while (p.secondaryShotsFired < multiHit.hits
            && p.secondaryElapsed >= (definition.strikeAtMs ?? 240) + p.secondaryShotsFired * multiHit.intervalMs) {
            resolveMeleeSecondary(p, definition, p.secondaryShotsFired);
            p.secondaryShotsFired += 1;
          }
        } else if ((definition?.melee || definition?.id === 'breathing-root')
          && p.secondaryShotsFired === 0 && p.secondaryElapsed >= (definition.strikeAtMs ?? 240)) {
          resolveMeleeSecondary(p, definition);
          p.secondaryShotsFired = 1;
        }
      }
    }
    // A wind strike intercepts all projectiles spawned on this step before they travel.
    for (const caster of windCasters) {
      if (caster.fighter.special.type === 'petal-ring') resolvePetalRing(caster);
      else resolveLeafVortex(caster);
    }
    for (const id of activeAttackers) {
      const attacker = players[id];
      if (attacker.attackPhase !== 'active' || attacker.attackResolved) continue;
      attacker.attackResolved = tryBasicHit(attacker);
    }
    for (const id of dashCandidates) {
      const p = players[id];
      const target = players[other(id)];
      if (!p.dashResolved && overlapsForwardHitbox(p, target, 36, 110, fighterCollisionHalfWidth)) {
        p.dashResolved = true;
        effect('gust-effect', (p.x + target.x) / 2, 46 + target.y, 420);
        queuedHits.push({ attacker: id, target: target.id, damage: 19, knockback: 340, source: 'special' });
      }
    }
  }

  function resetCpuInput(delayMs: number) {
    if (cpuHeldAction) release('p2', cpuHeldAction, 'cpu');
    cpuHeldAction = undefined;
    cpuDecisionMs = delayMs;
  }

  function updateCpuInput(deltaMs: number) {
    cpuDecisionMs -= deltaMs;
    if (cpuDecisionMs > 0) return;
    const roll = Math.random();
    resetCpuInput(240 + roll * 170);

    const { p1: target, p2: cpu } = players;
    if (cpu.stunTime > 0 || cpu.snaredTime > 0 || cpu.dashTime > 0 || cpu.movementDashTime > 0
      || cpu.specialTime > 0 || cpu.secondaryTime > 0) return;

    const dx = target.x - cpu.x;
    const distance = Math.abs(dx);
    const close = distance <= 175;
    const targetNearGround = target.y < 85;
    const { special, secondary } = cpu.fighter;
    const specialReach = special.projectile?.reach ?? special.volley?.reach ?? special.reach ?? special.radius ?? 175;
    const canUseSpecial = cpu.specialCooldown <= 0 && cpu.energy >= special.energyCost && distance <= specialReach;
    const canUseSecondary = cpu.secondaryCooldown <= 0 && distance <= secondary.reach;
    let action: InputAction;
    if (cpu.attackTime > 0) {
      if (roll < .65) {
        press('p2', 'attack', 'cpu');
        release('p2', 'attack', 'cpu');
      }
      return;
    }
    if (close && target.attackTime > 0 && roll < .35) action = 'guard';
    else if (targetNearGround && canUseSpecial && roll < .42) action = 'special';
    else if (targetNearGround && canUseSecondary && roll < .26) action = 'secondary';
    else if (close && targetNearGround) action = 'attack';
    else if (distance > 470 && cpu.energy < special.energyCost && roll < .2) action = 'charge';
    else action = dx < 0 ? 'left' : 'right';

    press('p2', action, 'cpu');
    if (action === 'attack' || action === 'special' || action === 'secondary') release('p2', action, 'cpu');
    else cpuHeldAction = action;
  }

  function simulateCombatStep(deltaMs: number) {
    // Leave pending inputs intact until combat advances again.
    if (hitStopFrames > 0) {
      hitStopFrames--;
      return;
    }
    if (stage.hasAttribute('data-hit-stop')) delete stage.dataset.hitStop;
    if (debugHitboxes) secondaryDebugBoxes.clear();
    for (const [node, remaining] of effectLifetimes) {
      if (remaining - deltaMs <= .001 || !node.isConnected) {
        node.remove();
        effectLifetimes.delete(node);
      } else effectLifetimes.set(node, remaining - deltaMs);
    }
    if (!practice && opponentMode === 'cpu') updateCpuInput(deltaMs);
    frameTaps = new Set(pendingTaps);
    pendingTaps.clear();
    processInputEdges();
    moveAndAnimate(deltaMs);
    updateProjectiles(deltaMs / 1000, arenaWidth);
    updatePollenZones(deltaMs);
    resolveQueuedHits();
    frameTaps.clear();
  }

  function updateCallout() {
    callout.textContent = knockoutTime > 0 ? 'KO' : phase !== 'countdown' ? ''
      : countdown > 250.001 ? String(Math.ceil((countdown - 250.001) / 1000)) : '開戰！';
  }

  function needsFrame() {
    return phase === 'countdown' || phase === 'running' || (gamepadInputActive && gamepads.count > 0);
  }

  function startFrameLoop() {
    if (frameHandle || !needsFrame()) return;
    lastFrame = performance.now();
    frameHandle = requestAnimationFrame(tick);
  }

  function stopFrameLoop() {
    cancelAnimationFrame(frameHandle);
    frameHandle = 0;
  }

  function tick(now: number) {
    frameHandle = 0;
    // A resize can be visible before the media-query change event is delivered.
    syncArenaOrientation();
    if (gamepadInputActive && gamepads.count) pollGamepads();
    const deltaMs = Math.min(100, Math.max(0, now - lastFrame));
    let advanced = false;
    lastFrame = now;
    if (phase === 'running' || phase === 'countdown') {
      accumulator += deltaMs;
      while (accumulator >= fixedStepMs && (phase === 'running' || phase === 'countdown')) {
        accumulator -= fixedStepMs;
        advanced = true;
        if (phase === 'countdown') {
          const previous = countdown;
          countdown -= fixedStepMs;
          if (previous > 250.001 && countdown <= 250.001) playFeedback('fight');
          if (countdown <= .001) phase = 'running';
          updateCallout();
        } else {
          if (knockoutTime > 0) {
            knockoutTime -= fixedStepMs;
            if (hitStopFrames > 0) hitStopFrames--;
            else delete stage.dataset.hitStop;
            if (knockoutTime <= 0) {
              const winner = getRoundOutcome(players.p1.health, players.p2.health);
              if (winner === 'draw') finishRoundDraw('雙方同幀倒下，本回合重賽。');
              else finishRound(players[winner], 'KO');
            }
            continue;
          }
          if (!practice) secondsLeft = Math.max(0, secondsLeft - fixedStepMs / 1000);
          simulateCombatStep(fixedStepMs);
          if (phase === 'running' && knockoutTime <= 0 && secondsLeft <= 0) {
            const outcome = getRoundOutcome(players.p1.health, players.p2.health);
            if (outcome === 'draw') finishRoundDraw('時間結束時雙方生命值相同。');
            else finishRound(players[outcome], '時間到');
          }
        }
      }
    } else accumulator = 0;
    if (advanced) {
      drawPlayers();
      updateHud();
    }
    if (!frameHandle && needsFrame()) frameHandle = requestAnimationFrame(tick);
  }

  function clearance(id: PlayerId) {
    return fighterSpriteHeights[id] * Math.max(1, players[id].fighter.spriteSheet.scale) + fighterOverpassClearance;
  }

  function clearingFighter(): PlayerId | undefined {
    if (players.p1.y - players.p2.y >= clearance('p2')) return 'p1';
    if (players.p2.y - players.p1.y >= clearance('p1')) return 'p2';
  }

  function jump(id: PlayerId) {
    const p = players[id];
    if (phase !== 'running' || !p || isHeld(id, 'charge') || p.y > 1 || p.dashTime > 0 || p.stunTime > 0 || p.snaredTime > 0 || p.secondaryTime > 0 || p.movementDashTime > 0) return;
    const target = players[other(id)];
    const desiredJumpHeight = target.y + clearance(other(id)) + 52;
    const availableJumpHeight = Math.max(0, arenaHeight * .99 - fighterSpriteHeights[id] * 1.17 - 12);
    const jumpHeight = Math.min(desiredJumpHeight, availableJumpHeight);
    p.vy = Math.sqrt(2 * gravity * jumpHeight);
    p.jumpDurationMs = (2 * p.vy / gravity) * 1000;
    p.action = 'jump';
  }

  function press(player: PlayerId, action: InputAction, source: string) {
    const token = `${player}-${action}`;
    if (source !== 'cpu' && !isHumanPlayer(player)) return;
    if (phase !== 'running' || knockoutTime > 0) return;
    const sources = held.get(token);
    if (sources) { sources.add(source); return; }
    if (action === 'left' || action === 'right') {
      const p = players[player];
      if (p) {
        const now = performance.now();
        const lastTap = p.lastDirectionTap[action];
        const canDash = p.y <= 1 && p.movementDashTime <= 0 && p.attackTime <= 0 && p.stunTime <= 0
          && p.dashTime <= 0 && p.specialTime <= 0 && p.secondaryTime <= 0 && p.snaredTime <= 0
          && !isHeld(player, 'guard') && !isHeld(player, 'charge');
        if (lastTap !== undefined && now - lastTap <= doubleTapWindowMs) {
          delete p.lastDirectionTap[action];
          if (canDash) {
            p.movementDashTime = movementDashDurationMs;
            p.movementDashDirection = action === 'right' ? 1 : -1;
            setStatus(`${p.fighter.name} 快速衝刺！`);
          }
        } else if (canDash) {
          p.lastDirectionTap[action] = now;
        } else {
          delete p.lastDirectionTap[action];
        }
      }
    }
    if (action === 'charge') {
      const p = players[player];
      if (!p || p.attackTime > 0 || p.stunTime > 0 || p.dashTime > 0 || p.movementDashTime > 0 || p.specialTime > 0 || p.snaredTime > 0) return;
      if (p.energy >= 100) { setStatus(`${p.fighter.name} 氣勢已滿！`); return; }
    }
    held.set(token, new Set([source]));
    if (action === 'left' || action === 'right' || action === 'guard') pendingTaps.add(token);
    if (action === 'attack') players[player].pendingAttackPresses = Math.min(3, players[player].pendingAttackPresses + 1);
    if (action === 'jump' || action === 'secondary' || action === 'special') pendingPresses.add(token);
    if (action === 'charge') setStatus(`${players[player].fighter.name} 正在蓄積氣勢！`);
  }

  function release(player: PlayerId, action: InputAction, source: string) {
    const token = `${player}-${action}`;
    const sources = held.get(token);
    if (!sources?.delete(source) || sources.size) return false;
    return held.delete(token);
  }

  function clearMovementDashInput() {
    for (const id of ['p1', 'p2'] as const) {
      const p = players[id];
      if (!p) continue;
      p.lastDirectionTap = {};
    }
  }

  function cycle(player: PlayerId, direction: number) {
    selectFighter(player, (selected[player] + direction + roster.length) % roster.length);
  }

  function movePicker(player: PlayerId, action: InputAction) {
    const movement: Partial<Record<InputAction, number>> = { left: -1, right: 1, jump: -5, guard: 5 };
    const delta = movement[action];
    if (delta !== undefined) cycle(player, delta);
  }

  function confirmPicker(player: PlayerId) {
    if (matchLoading || (player === 'p2' && opponentMode === 'cpu')) return;
    confirmed[player] = !confirmed[player];
    if (confirmed[player]) void prepareAtlas(fighterOf(player)).decoded.catch(() => {});
    updateConfirmationUI();
  }

  function handleSetupInput(player: PlayerId, action: InputAction) {
    if (action === 'attack') confirmPicker(player);
    else movePicker(player, action);
  }

  function renderGamepadControls() {
    const assigned: string[] = [];
    for (const player of ['p1', 'p2'] as const) {
      const slot = gamepads.forPlayer(player);
      if (slot) assigned.push(player.toUpperCase());
      for (const entry of plantFightControlMap) {
        const label = slot ? entry.gamepad.map(button => padLabel(button, slot.standard)).join(' 或 ')
          : entry[player].map(key => key.label).join(' / ');
        for (const key of root.querySelectorAll(`[data-control-key="${player}-${entry.action}"]`)) key.textContent = label;
      }
    }
    const swap = one<HTMLButtonElement>('[data-swap-gamepads]');
    swap.hidden = !assigned.length;
    swap.textContent = assigned.length === 1 ? `手把改控 ${assigned[0] === 'P1' ? 'P2' : 'P1'}` : '對調手把';
    element('[data-pause-shortcut]').textContent = assigned.length ? 'Esc／Start' : 'Esc';
    const status = element('[data-gamepad-status]');
    if (!gamepadAvailable) status.textContent = '這個瀏覽器無法讀取手把，可用鍵盤或觸控操作。';
    else if (!assigned.length) status.textContent = '接好手把後按任一鍵加入，最多支援兩支。';
    else {
      const standard = !!(gamepads.forPlayer('p1') ?? gamepads.forPlayer('p2'))?.standard;
      status.textContent = `${assigned.join('、')} 手把已連接。用方向選角，${padLabel(padButton.south, standard)} 確認，${padLabel(padButton.start, standard)} 開打或暫停，${padLabel(padButton.north, standard)} 進入練習。`;
    }
  }

  function swapGamepadPlayers() {
    if (phase !== 'setup' || matchLoading) return;
    gamepads.swapPlayers();
    renderGamepadControls();
  }

  function pollGamepads(syncOnly = false) {
    let devices: readonly (Gamepad | null)[] = [];
    let available = typeof navigator.getGamepads === 'function';
    try { if (available) devices = navigator.getGamepads(); }
    catch { available = false; } // An embedding page may disable gamepad access.
    const inputPhase = phase;
    const guideWasOpen = skillGuide.open;
    const { edges, lost, changed } = gamepads.sample(devices, syncOnly);
    if (changed || available !== gamepadAvailable) {
      gamepadAvailable = available;
      renderGamepadControls();
    }
    const missing = lost.find(isHumanPlayer);
    if (missing) pauseMatch(`${missing.toUpperCase()} 手把已中斷。可重新連接手把，或用鍵盤繼續。`);
    for (const { player, button, pressed } of edges) {
      const action = padBindings.get(button);
      const source = `pad-${button}`;
      if (!pressed) {
        if (action) release(player, action, source);
        continue;
      }
      if (phase !== inputPhase || matchLoading) continue;
      if (guideWasOpen) {
        if (button === padButton.east || button === padButton.start) skillGuide.close();
      } else if (phase === 'setup') {
        if (button === padButton.select) { swapGamepadPlayers(); break; }
        if (button === padButton.start) enterMatch(false, true);
        else if (button === padButton.south) confirmPicker(player);
        else if (button === padButton.north && (player === 'p1' || gamepads.count === 1)) {
          if (player === 'p2') swapGamepadPlayers();
          enterMatch(true);
        } else if (button >= padButton.up && button <= padButton.right && action) movePicker(player, action);
      } else if (!isHumanPlayer(player)) {
        continue;
      } else if (overlay.open) {
        if (button === padButton.start || button === padButton.south) overlayAction?.();
        else if (button === padButton.east && phase !== 'paused') overlaySecondaryAction?.();
      } else if (button === padButton.start) pauseMatch();
      else if (action) press(player, action, source);
    }
  }

  function resumeGamepadInput() {
    if (document.hidden || !document.hasFocus()) return;
    const wasInactive = !gamepadInputActive;
    gamepadInputActive = true;
    pollGamepads(wasInactive);
    startFrameLoop();
  }

  function setActivePicker(player: PlayerId) {
    activePicker = player;
    updateRosterCursors();
    updateConfirmationUI();
  }

  function selectFighter(player: PlayerId, index: number) {
    if (phase !== 'setup' || matchLoading) return;
    selected[player] = index;
    confirmed[player] = false;
    renderPicker(player);
  }

  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-opponent-mode]')) {
    button.addEventListener('click', () => setOpponentMode(button.dataset.opponentMode === 'cpu' ? 'cpu' : 'local'));
  }
  for (const player of ['p1', 'p2'] as const) {
    one(`[data-pick-prev="${player}"]`).addEventListener('click', () => cycle(player, -1));
    one(`[data-pick-next="${player}"]`).addEventListener('click', () => cycle(player, 1));
    one<HTMLButtonElement>(`[data-confirm-pick="${player}"]`).addEventListener('click', () => confirmPicker(player));
    one<HTMLButtonElement>(`[data-picker-target="${player}"]`).addEventListener('click', () => setActivePicker(player));
    one(`[data-random-pick="${player}"]`).addEventListener('click', () => {
      // A reroll changes the preview and can draw any of the other fighters.
      const offset = 1 + Math.floor(Math.random() * (roster.length - 1));
      cycle(player, offset);
    });
  }
  for (const tile of root.querySelectorAll<HTMLButtonElement>('[data-roster-tile]')) {
    tile.addEventListener('click', () => selectFighter(activePicker, Number(tile.dataset.rosterTile)));
  }
  function updateSoundSettings() {
    audio.volumeChanged();
    savePreferences();
    updatePreferenceControls();
  }
  for (const button of mixerToggles) button.addEventListener('click', () => {
    const key = button.dataset.mixerToggle as 'audioMuted' | 'musicMuted';
    preferences[key] = !preferences[key];
    updateSoundSettings();
  });
  for (const control of mixerLevels) control.addEventListener('input', () => {
    preferences[control.dataset.mixerLevel as MixerLevel] = control.valueAsNumber;
    updateSoundSettings();
  });
  one<HTMLButtonElement>('[data-motion-toggle]').addEventListener('click', () => {
    preferences.reducedMotion = !preferences.reducedMotion;
    root.dataset.reducedMotion = String(preferences.reducedMotion);
    savePreferences();
    updatePreferenceControls();
  });
  one('[data-start-fight]').addEventListener('click', () => enterMatch());
  one('[data-quick-fight]').addEventListener('click', () => enterMatch(false, true));
  one('[data-practice-start]').addEventListener('click', () => enterMatch(true));
  one('[data-practice-reset]').addEventListener('click', () => {
    if (phase !== 'running' || !practice) return;
    held.clear();
    startRound(true);
  });
  one('[data-practice-refill]').addEventListener('click', () => {
    if (phase !== 'running' || !practice) return;
    players.p1.energy = 100;
    players.p1.specialCooldown = 0;
    updateHud();
  });
  one('[data-practice-dummy]').addEventListener('click', (event) => {
    if (phase !== 'running' || !practice) return;
    practiceGuard = !practiceGuard;
    const button = event.currentTarget as HTMLButtonElement;
    button.textContent = practiceGuard ? '假人：防守' : '假人：靜止';
    button.setAttribute('aria-pressed', String(practiceGuard));
  });
  one('[data-back-setup]').addEventListener('click', returnToSetup);
  one('[data-pause]').addEventListener('click', () => pauseMatch());
  one('[data-restart]').addEventListener('click', beginMatch);
  one('[data-overlay-primary]').addEventListener('click', () => overlayAction?.());
  one('[data-overlay-secondary]').addEventListener('click', () => overlaySecondaryAction?.());

  const skillSearch = one<HTMLInputElement>('[data-skill-search]', skillGuide);
  const skillRows = [...skillGuide.querySelectorAll<HTMLTableRowElement>('[data-skill-fighter]')];
  function filterSkillGuide() {
    const query = skillSearch.value.trim().toLowerCase();
    let shown = 0;
    for (const row of skillRows) {
      row.hidden = !row.textContent.toLowerCase().includes(query);
      if (!row.hidden) shown++;
    }
    one('[data-skill-count]', skillGuide).textContent = `${shown} 位角色`;
    one('[data-skill-empty]', skillGuide).hidden = shown > 0;
    one('[data-skill-results]', skillGuide).scrollTop = 0;
  }
  skillSearch.addEventListener('input', filterSkillGuide);
  for (const button of root.querySelectorAll('[data-open-skill-guide]')) {
    button.addEventListener('click', () => {
      skillSearch.value = '';
      skillGuide.showModal();
      filterSkillGuide();
    });
  }

  window.addEventListener('keydown', (event) => {
    if (skillGuide.open || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Escape' && phase !== 'setup') {
      event.preventDefault();
      if (!event.repeat) {
        if (phase === 'paused') overlayAction?.();
        else pauseMatch();
      }
      return;
    }
    if (event.target instanceof HTMLInputElement) return;
    const binding = keyBindings[event.code];
    if (!binding) return;
    event.preventDefault();
    if (phase === 'setup') {
      if (!event.repeat) handleSetupInput(binding.player, binding.action);
      return;
    }
    if (!event.repeat) press(binding.player, binding.action, event.code);
  });
  window.addEventListener('keyup', (event) => {
    const binding = keyBindings[event.code];
    if (binding) release(binding.player, binding.action, event.code);
  });
  function clearLiveInput() {
    resetCpuInput(300);
    held.clear();
    pendingPresses.clear();
    pendingTaps.clear();
    touchPointers.clear();
    clearMovementDashInput();
    accumulator = 0;
    for (const player of ['p1', 'p2'] as const) {
      const fighter = players[player];
      if (!fighter) continue;
      fighter.pendingAttackPresses = 0;
      fighter.queuedLinks = 0;
      if (fighter.action === 'charge') fighter.action = 'idle';
    }
  }
  function recoverInputAfterFocusLoss() {
    gamepadInputActive = false;
    clearLiveInput();
    if (phase === 'running' || phase === 'countdown') pauseMatch();
    stopFrameLoop();
  }
  window.addEventListener('blur', recoverInputAfterFocusLoss);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) recoverInputAfterFocusLoss();
    else if (document.hasFocus()) resumeGamepadInput();
  });
  new ResizeObserver(fitArena).observe(stage.parentElement!);
  function syncArenaOrientation() {
    const nextLandscape = window.innerWidth > window.innerHeight;
    if (nextLandscape === landscape) return;
    landscape = nextLandscape;
    clearLiveInput();
    if (gamepadInputActive && gamepads.count) pollGamepads(true);
    alignMatch();
  }
  window.matchMedia('(orientation: landscape)').addEventListener('change', syncArenaOrientation);
  window.addEventListener('pagehide', () => {
    recoverInputAfterFocusLoss();
    audio.pauseMusic(true);
    if (matchLoading) {
      loadAttempt++;
      matchLoading = false;
      setup.removeAttribute('aria-busy');
      element('[data-fight-loading]').hidden = true;
      updateConfirmationUI();
    }
    stopFrameLoop();
  });

  const touchPointers = new Map<number, string>();
  one('[data-swap-gamepads]').addEventListener('click', swapGamepadPlayers);
  for (const event of ['gamepadconnected', 'gamepaddisconnected']) window.addEventListener(event, () => {
    if (!gamepadInputActive) return;
    pollGamepads();
    startFrameLoop();
  });
  window.addEventListener('focus', resumeGamepadInput);
  window.addEventListener('pageshow', resumeGamepadInput);
  if (!gamepadAvailable) renderGamepadControls();
  resumeGamepadInput();
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-touch]')) {
    const [player, action] = button.dataset.touch!.split('-') as [PlayerId, InputAction];
    const token = button.dataset.touch!;
    const down = (event: PointerEvent) => {
      event.preventDefault();
      if (phase !== 'running') return;
      button.setPointerCapture?.(event.pointerId);
      touchPointers.set(event.pointerId, token);
      press(player, action, 'touch');
    };
    const up = (event: PointerEvent) => {
      event.preventDefault();
      if (!touchPointers.delete(event.pointerId) || [...touchPointers.values()].includes(token)) return;
      const lastSource = release(player, action, 'touch');
      if (!lastSource) return;
      if (event.type === 'pointerup') return;
      pendingPresses.delete(token);
      pendingTaps.delete(token);
      if (action === 'attack') {
        players[player].pendingAttackPresses = 0;
        players[player].queuedLinks = 0;
      }
    };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('lostpointercapture', up);
    button.addEventListener('contextmenu', (event) => event.preventDefault());
  }
}
