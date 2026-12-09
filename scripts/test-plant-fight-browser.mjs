import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve, join, extname, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const base = '/haomeili-plant-guide/';
const dist = resolve('dist');
const chrome = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync);
assert.ok(chrome, 'Install Chrome or set CHROME_PATH to run the browser regression tests.');
assert.ok(existsSync(join(dist, 'fight', 'index.html')), 'Run npm run build before the browser tests.');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const relative = decodeURIComponent(pathname.slice(base.length));
  const file = resolve(dist, relative.endsWith('/') || !relative ? relative + 'index.html' : relative);
  if (!pathname.startsWith(base) || !file.startsWith(dist + sep) || !(await stat(file).catch(() => null))?.isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const home = `http://127.0.0.1:${server.address().port}${base}`;
const profile = await mkdtemp(join(tmpdir(), 'haomeili-browser-'));
const browser = spawn(chrome, [
  '--headless=new', '--no-first-run', '--disable-extensions', '--disable-background-networking',
  '--disable-dev-shm-usage', '--mute-audio', '--window-size=1600,1250', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore', windowsHide: true });
let socket;
let cdp;

async function eventually(read, description) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value) return value;
    await delay(100);
  }
  throw new Error(description);
}

function pageHarness() {
  // Drive the actual production page in fixed steps, with a controllable clock.
  const frames = new Map();
  let nextId = 0;
  let time = 0;
  performance.now = () => time;
  window.requestAnimationFrame = callback => { frames.set(++nextId, callback); return nextId; };
  window.cancelAnimationFrame = id => frames.delete(id);
  window.restoredFromCache = false;
  addEventListener('pageshow', event => { window.restoredFromCache = event.persisted; });
  const q = selector => document.querySelector(selector);
  function onHurtSurface(effect, target, direction) {
    const x = parseFloat(effect.style.left), y = parseFloat(effect.style.bottom);
    return [...document.querySelectorAll(`.fight-debug__box--hurt.fight-debug__box--p${target}`)].some(box => {
      if (box.hidden) return false;
      const edge = parseFloat(box.style.left) + (direction === 1 ? 0 : parseFloat(box.style.width));
      const bottom = parseFloat(box.style.bottom);
      return Math.abs(edge - x) < .01 && y >= bottom - .01 && y <= bottom + parseFloat(box.style.height) + .01;
    });
  }
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      time += 1000 / 60 + .000001;
      const pending = [...frames];
      frames.clear();
      for (const [, callback] of pending) callback(time);
    }
  };
  const key = (code, down = true, options = {}) => window.dispatchEvent(new KeyboardEvent(
    down ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true, ...options },
  ));
  const tap = code => { key(code); step(); key(code, false); };
  const player = id => {
    const view = q(`[data-fighter-view=p${id}]`);
    return {
      x: Number.parseFloat(view.style.translate), y: Number.parseFloat(view.style.getPropertyValue('--lift')),
      action: view.dataset.action, phase: view.dataset.attackPhase,
      face: view.dataset.facing, height: view.clientHeight,
      hp: Number(q(`[data-health-number=p${id}]`).textContent),
    };
  };
  const click = selector => q(selector).click();
  const select = (id, fighter) => {
    click(`[data-picker-target=p${id}]`);
    const index = JSON.parse(q('#plant-fight-roster').textContent).findIndex(entry => entry.id === fighter);
    click(`[data-roster-tile="${index}"]`);
    click(`[data-confirm-pick=p${id}]`);
  };
  const begin = async (one = 'hibiscus', two = 'casuarina') => {
    click('[data-back-setup]');
    select(1, one);
    select(2, two);
    click('[data-start-fight]');
    for (let i = 0; q('[data-match]').hidden && i < 450; i++) await new Promise(resolve => setTimeout(resolve, 10));
    if (q('[data-match]').hidden) throw new Error(q('[data-fight-loading]').textContent);
  };
  const go = () => step(196);
  const gap = () => Math.abs(player(1).x - player(2).x);
  function advanceUntil(predicate, limit = 400) {
    for (let i = 0; i < limit && !predicate(); i++) step();
    if (!predicate()) throw new Error('Condition timed out in the fight');
  }
  const controls = {
    1: { left: 'KeyA', right: 'KeyD', jump: 'KeyW', attack: 'KeyF', guard: 'KeyS', charge: 'KeyR', special: 'KeyH', secondary: 'KeyG' },
    2: { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', attack: 'Digit1', guard: 'ArrowDown', charge: 'Digit3', special: 'Digit4', secondary: 'Digit2' },
  };
  const toward = id => controls[id][player(id).x < player(3 - id).x ? 'right' : 'left'];
  const approach = (distance, id = 1) => {
    const direction = toward(id);
    key(direction);
    advanceUntil(() => gap() <= distance + .001);
    key(direction, false);
    step();
  };
  const charge = id => { key(controls[id].charge); step(72); key(controls[id].charge, false); step(); };
  const pause = () => click('[data-pause]');
  const resume = () => click('[data-overlay-primary]');
  async function mapTrials(items, trial) {
    const results = [];
    for (const item of items) results.push(await trial(item));
    return results;
  }
  Object.assign(window, { mapTrials, q, step, key, tap, player, click, begin, go, gap, advanceUntil, controls, toward, approach, charge, pause, resume, frames, onHurtSurface });
}

async function gamepadTrial() {
  const { q, step, click, go, frames, key, tap, approach, player, begin } = window;
  const devices = Array(4).fill(null);
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => devices });
  const pad = index => ({
    index, id: 'Shared model', mapping: 'standard', connected: true, axes: [0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
  });
  const connectPad = device => { devices[device.index] = device; window.dispatchEvent(new Event('gamepadconnected')); };
  const push = (device, index) => {
    device.buttons[index].pressed = true; step(); device.buttons[index].pressed = false; step();
  };
  const expect = (condition, message) => { if (!condition) throw Error(message); };
  const status = () => q('[data-gamepad-status]').textContent;
  const first = pad(2), second = pad(0);
  first.buttons[0].pressed = true;
  connectPad(first); step();
  expect(status().includes('P1') && q('[data-confirm-pick=p1]').getAttribute('aria-pressed') === 'false', 'Wake button joins without confirming');
  first.buttons[0].pressed = false; step();
  click('[data-swap-gamepads]');
  expect(q('[data-control-key=p2-attack]').textContent === 'X／□' && q('[data-control-key=p1-attack]').textContent === 'F', 'One pad can play P2 alongside keyboard P1');
  push(first, 8);
  connectPad(second);
  push(first, 15); push(second, 13);
  expect(q('[data-picker-art=p1]').dataset.fighterId === 'casuarina' && q('[data-picker-art=p2]').dataset.fighterId === 'crinum', 'Each pad moves its own selection cursor');
  push(first, 14); push(second, 12);
  push(first, 0); push(second, 0);
  expect(!q('[data-start-fight]').disabled, 'Both pad confirmations reach the normal match entry');
  push(first, 9);
  for (let i = 0; q('[data-match]').hidden && i < 450; i++) await new Promise(resolve => setTimeout(resolve, 10));
  expect(!q('[data-match]').hidden, 'Start on the controller begins the match');
  go();
  const start1 = player(1).x, start2 = player(2).x;
  first.axes[0] = .2; step(4);
  expect(player(1).x === start1, 'Stick drift must not walk');
  first.axes[0] = .8; second.buttons[14].pressed = true; step(5);
  expect(player(1).x > start1 && player(2).x < start2, 'Two controllers move simultaneously');
  const travelling = player(1).x;
  first.axes[0] = .42; second.buttons[14].pressed = false; step(3);
  expect(player(1).x > travelling && player(1).action !== 'dash', 'Hysteresis keeps a walk stable');
  first.axes[0] = 0; step();
  push(first, 0); push(second, 12);
  expect(player(1).y > 0 && player(2).y > 0, 'Face button and D-pad both jump');
  step(120);
  first.buttons[4].pressed = true; step(); key('KeyS'); step();
  first.buttons[4].pressed = false; step(2);
  expect(player(1).action === 'guard', 'Releasing the pad must preserve the keyboard guard');
  key('KeyS', false); step();
  expect(player(1).action !== 'guard', 'Releasing the final source ends guard');
  push(second, 14); step(2); push(second, 14);
  expect(player(2).action === 'dash', 'Double-tapping a direction dashes');
  step(30); approach(80);
  first.buttons[2].pressed = true; step(40);
  expect(player(2).hp === 96, 'Holding attack deals exactly one jab');
  first.buttons[2].pressed = false; step();
  await begin(); go(); approach(80);
  push(second, 2); push(second, 2); push(second, 2); step(90);
  expect(player(1).hp === 84, 'Fresh pad taps queue all three combo hits');
  await begin(); go();
  push(first, 3);
  expect(!!q('.heart-leaf-projectile'), 'North face button launches secondary');
  step(60);
  first.buttons[5].pressed = true; step(100); first.buttons[5].pressed = false; step();
  const energy = () => parseFloat(q('[data-energy-fill=p1]').style.width);
  const charged = energy(); push(first, 1);
  expect(charged >= 40 && Math.abs(charged - energy() - 40) < .1, 'Shoulder charges and east face spends energy on special');
  push(first, 9);
  expect(q('[data-overlay]').open && frames.size === 1, 'Pause keeps exactly one menu input loop');
  push(second, 9);
  expect(!q('[data-overlay]').open && frames.size === 1, 'Either pad can resume');
  first.axes[0] = .85; step(3);
  devices[2] = null; window.dispatchEvent(new Event('gamepaddisconnected'));
  expect(q('[data-overlay]').open && q('[data-overlay-copy]').textContent.includes('P1'), 'Disconnect pauses and identifies the missing player');
  first.buttons[9].pressed = true; connectPad(first); step(8);
  expect(q('[data-overlay]').open && q('[data-control-key=p1-attack]').textContent === 'X／□', 'Reconnecting keeps the seat and suppresses a held Start');
  first.buttons[9].pressed = false; step(); push(first, 9);
  const reconnectedX = player(1).x; step(8);
  expect(player(1).x === reconnectedX, 'A direction held through reconnect requires a fresh input');
  first.axes[0] = 0; step();
  window.dispatchEvent(new Event('blur'));
  second.buttons[9].pressed = true; step(5);
  window.dispatchEvent(new Event('focus')); step(4);
  expect(q('[data-overlay]').open, 'A Start press while unfocused cannot resume play');
  second.buttons[9].pressed = false; step(); push(second, 9);
  expect(!q('[data-overlay]').open, 'A fresh press after focus works');
  click('[data-back-setup]'); push(first, 3);
  expect(q('[data-match]').dataset.practice === 'true' && !q('[data-match]').hidden, 'One pad can enter practice');
  click('[data-back-setup]');
  devices[0] = null; window.dispatchEvent(new Event('gamepaddisconnected'));
  const arcade = pad(1); arcade.mapping = ''; arcade.id = 'USB arcade stick'; connectPad(arcade);
  expect(q('[data-control-key=p2-attack]').textContent === '鍵 3', 'Raw USB controller shows numbered buttons');
  const selection = q('[data-picker-art=p2]').dataset.fighterId;
  arcade.axes[0] = 1; step(); arcade.axes[0] = 0; step();
  expect(q('[data-picker-art=p2]').dataset.fighterId !== selection, 'Raw USB stick axes can select a fighter');
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => { throw new DOMException('Denied', 'SecurityError'); } });
  window.dispatchEvent(new Event('gamepaddisconnected')); step();
  expect(status().includes('無法讀取') && frames.size === 0, 'Denied access preserves the keyboard-only menu');
  await begin(); go();
  const x = player(1).x; tap('KeyD');
  expect(player(1).x > x, 'Keyboard gameplay survives denied Gamepad API access');
}

async function evaluate(fn, ...args) {
  const call = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
  const response = await cdp('Runtime.evaluate', { expression: call, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  return response.result.value;
}

async function openFight(width, height, touch = false) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
  await cdp('Emulation.setTouchEmulationEnabled', touch ? { enabled: true, maxTouchPoints: 10 } : { enabled: false });
  await cdp('Page.navigate', { url: home + `fight/?debugHitboxes=1&viewport=${width}x${height}` });
  await eventually(() => evaluate(() => document.readyState === 'complete' && !!q('[data-start-fight]')), 'Fight page failed to load');
}

async function checkMapSearchAndSatellite() {
  const requests = [];
  const onMessage = event => {
    const { method, params } = JSON.parse(event.data);
    if (method === 'Fetch.requestPaused') requests.push(params.requestId);
  };
  const mapState = () => evaluate(() => ({
    basemap: q('[data-forest-map]').dataset.mapBasemap,
    status: q('[data-map-basemap-status]').textContent,
    unavailable: q('button[data-map-basemap=satellite]').disabled,
    matches: [...document.querySelectorAll('[data-map-index-item]:not([hidden])')].map(item => item.dataset.mapSlug),
  }));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  socket.addEventListener('message', onMessage);
  await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://wms.nlsc.gov.tw/*' }] });
  try {
    const openMap = async query => {
      const url = home + 'map/?' + query;
      await cdp('Page.navigate', { url });
      await eventually(() => evaluate(expected => location.href === expected && q('[data-forest-map]')?.dataset.mapReady === 'true', url), 'Map failed to initialize');
      return eventually(() => requests.shift(), 'Satellite image did not begin loading');
    };
    const firstRequest = await openMap('satellite-error');
    let state = await mapState();
    assert.equal(state.basemap, 'illustration');
    assert.match(state.status, /正在載入衛星影像/);
    const search = value => evaluate(text => {
      const field = q('[data-map-search]');
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
    for (const query of ['05、水黃皮', '０５，水黃皮', '第 05 站 Pongamia pinnata', '05', '水黃皮']) {
      await search(query);
      assert.deepEqual((await mapState()).matches, ['pongamia-pinnata'], query);
    }
    await search('06、水黃皮');
    assert.deepEqual((await mapState()).matches, [], 'Number and name must describe the same plant');
    await search('05、水黃皮');
    await cdp('Fetch.failRequest', { requestId: firstRequest, errorReason: 'Failed' });
    await eventually(async () => (await mapState()).unavailable, 'Satellite error did not disable the mode');
    state = await mapState();
    assert.match(state.status, /暫時無法載入/);
    assert.deepEqual(state.matches, ['pongamia-pinnata']);

    const secondRequest = await openMap('satellite-loaded');
    await evaluate(() => click('button[data-map-basemap=illustration]'));
    await cdp('Fetch.fulfillRequest', {
      requestId: secondRequest, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }],
      body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64"/>').toString('base64'),
    });
    await eventually(() => evaluate(() => !q('[data-map-satellite-image]').hidden), 'Satellite result did not load');
    assert.equal((await mapState()).basemap, 'illustration', 'Keep the visitor’s choice while loading');
    await evaluate(() => click('button[data-map-basemap=satellite]'));
    state = await mapState();
    assert.equal(state.basemap, 'satellite');
    assert.equal(state.status, '');
  } finally {
    socket.removeEventListener('message', onMessage);
    await cdp('Fetch.disable');
  }
}

async function connect(target) {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.addEventListener('open', ok, { once: true }); socket.addEventListener('error', fail, { once: true }); });
  const pending = new Map();
  let messageId = 0;
  socket.onmessage = event => {
    const response = JSON.parse(event.data);
    pending.get(response.id)?.(response);
    pending.delete(response.id);
  };
  cdp = (method, params = {}) => new Promise((ok, fail) => {
    const id = ++messageId;
    pending.set(id, response => response.error ? fail(new Error(response.error.message)) : ok(response.result));
    socket.send(JSON.stringify({ id, method, params }));
  });
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: '(' + pageHarness.toString() + ')()' });
}

try {
  const port = await eventually(async () => {
    const config = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
    return Number(config.split('\n')[0]);
  }, 'Chrome debugging port did not open');
  const debuggerUrl = `http://127.0.0.1:${port}/json/`;
  const targets = await (await fetch(debuggerUrl + 'list')).json();
  await connect(targets.find(target => target.type === 'page'));

  await checkMapSearchAndSatellite();
  console.log('Map search and delayed satellite loading passed.');

  await openFight(320, 720, true);
  const arrow = '[data-pick-next=p1]';
  const beforePick = await evaluate(() => q('[data-picker-art=p1]').dataset.fighterId);
  const point = await evaluate(selector => {
    for (const button of document.querySelectorAll('.pick-arrow')) {
      const { width, height } = button.getBoundingClientRect();
      if (width < 44 || height < 44) throw new Error('A mobile roster arrow is smaller than 44 × 44');
    }
    for (const side of ['p1', 'p2']) {
      const prev = q(`[data-pick-prev=${side}]`).getBoundingClientRect();
      const next = q(`[data-pick-next=${side}]`).getBoundingClientRect();
      if (prev.right > next.left) throw new Error('Roster arrows should go from previous on the left to next on the right');
    }
    q(selector).scrollIntoView({ block: 'center', behavior: 'instant' });
    const { x, y, width, height } = q(selector).getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  }, arrow);
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await eventually(() => evaluate(before => q('[data-picker-art=p1]').dataset.fighterId !== before, beforePick), 'Mobile arrow did not select the next fighter');

  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await openFight(1440, 900);
  await evaluate(gamepadTrial);
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: false });
  console.log('Gamepad inputs passed: dual and mixed play, combos, menu controls, disconnect, reconnect and focus.');

  await openFight(390, 844, true);
  const soloTrial = await evaluate(async () => {
    const assertPage = (condition, message) => { if (!condition) throw new Error(message); };
    const pick = id => q(`[data-picker-art=p${id}]`).dataset.fighterId;
    const start = q('[data-start-fight]');
    const random = Math.random;
    Math.random = () => .5;
    try {
      const initial = [pick(1), pick(2)];
      click('[data-confirm-pick=p1]');
      click('[data-random-pick=p1]');
      assertPage(pick(1) !== initial[0] && pick(2) === initial[1], 'Random P1 leaves P2 unchanged');
      assertPage(q('[data-confirm-pick=p1]').getAttribute('aria-pressed') === 'false', 'Random P1 clears confirmation');
      click('[data-opponent-mode=cpu]');
      assertPage(q('[data-confirm-pick=p2]').hidden && start.disabled, 'CPU only needs P1 confirmation');
      const p1Pick = pick(1);
      click('[data-random-pick=p2]');
      assertPage(pick(2) !== initial[1] && pick(1) === p1Pick, 'CPU can draw its own fighter');
      const cpuPick = pick(2);
      click('[data-confirm-pick=p1]');
      click('[data-start-fight]');
      for (let i = 0; q('[data-match]').hidden && i < 450; i++) await new Promise(resolve => setTimeout(resolve, 10));
      assertPage(!q('[data-match]').hidden && q('[data-fighter-view=p2]').dataset.fighterId === cpuPick, 'CPU uses the selected fighter');
      assertPage(getComputedStyle(q('.touch-player--p2')).display === 'none', 'Solo mode only displays P1 touch controls');
      go();
      const startX = player(2).x;
      key('ArrowLeft'); window.step(8); key('ArrowLeft', false);
      assertPage(player(2).x === startX, 'P2 keyboard cannot control the CPU');
      advanceUntil(() => player(1).hp < 100, 480);
      const attacked = player(1).hp < 100 && player(2).x < startX;
      pause();
      const pausedX = player(2).x;
      step(100);
      const paused = player(2).x === pausedX;
      resume();
      click('[data-restart]');
      go();
      advanceUntil(() => player(1).hp < 100, 480);
      const restarted = player(1).hp < 100;
      click('[data-back-setup]');
      click('[data-opponent-mode=local]');
      await begin();
      go();
      const localX = player(2).x;
      step(100);
      const localIdle = player(2).x === localX;
      key('ArrowLeft'); step(12); key('ArrowLeft', false);
      return { attacked, paused, restarted, localIdle, localInput: player(2).x < localX };
    } finally {
      Math.random = random;
    }
  });
  assert.deepEqual(soloTrial, { attacked: true, paused: true, restarted: true, localIdle: true, localInput: true });
  console.log('Random picks and CPU passed: independent selection, active opponent, pause, restart and return to local controls.');

  for (const [width, height] of [[1440, 900], [1366, 768], [390, 844]]) {
    await openFight(width, height);
    const entryVisible = await evaluate(() => ['[data-quick-fight]', '[data-selection-status]'].every(selector =>
      q(selector).getBoundingClientRect().bottom <= innerHeight));
    assert.ok(entryVisible, 'Quick match and both selections must be visible on the first screen');
    const skillGuide = await evaluate(() => {
      const trigger = q('[data-setup] [data-open-skill-guide]');
      trigger.focus(); trigger.click();
      const dialog = q('[data-skill-guide]');
      const search = q('[data-skill-search]');
      const rows = [...dialog.querySelectorAll('[data-skill-fighter]')];
      const roster = JSON.parse(q('#plant-fight-roster').textContent);
      const overview = rows.length === roster.length && roster.every(fighter => {
        const row = rows.find(row => row.dataset.skillFighter === fighter.id);
        return row && row.cells.length === 4 && fighter.basicMoveNames.every(move => row.cells[1].textContent.includes(move))
          && row.cells[2].textContent.includes(fighter.secondary.name) && row.cells[3].textContent.includes(fighter.special.name)
          && row.querySelector('a').href.endsWith(`/plants/${fighter.slug}/`);
      });
      const results = q('[data-skill-results]');
      const fits = results.clientWidth >= results.scrollWidth && dialog.getBoundingClientRect().bottom <= innerHeight;
      const filter = value => {
        search.value = value; search.dispatchEvent(new Event('input'));
        return rows.filter(row => !row.hidden).map(row => row.dataset.skillFighter);
      };
      const found = filter('呼吸根陣');
      const empty = filter('沒有這個招式').length === 0 && !q('[data-skill-empty]').hidden;
      dialog.close();
      return { overview, fits, found, empty, returnedFocus: document.activeElement === trigger };
    });
    assert.deepEqual(skillGuide, { overview: true, fits: true, found: ['avicennia'], empty: true, returnedFocus: true });
    const jumps = await evaluate(async () => {
      const results = [];
      for (const jumper of [1, 2]) {
        await begin();
        go();
        const target = 3 - jumper;
        const middle = q('[data-stage]').clientWidth / 2;
        const centerDirection = toward(target);
        key(centerDirection);
        advanceUntil(() => Math.abs(player(target).x - middle) < 6);
        key(centerDirection, false);
        for (let repeat = 0; repeat < 2; repeat++) {
          const before = player(target);
          const direction = toward(jumper);
          const fromLeft = direction === controls[jumper].right;
          key(direction);
          advanceUntil(() => gap() <= 80.001);
          tap(controls[jumper].jump);
          let peak = 0;
          let clearedAtCrossover = null;
          for (let i = 0; i < 100 && player(jumper).y > 0; i++) {
            const fighter = player(jumper);
            peak = Math.max(peak, fighter.y);
            if (clearedAtCrossover === null && (fighter.x > before.x) === fromLeft) {
              clearedAtCrossover = fighter.y >= before.height + 16;
            }
            window.step();
          }
          key(direction, false);
          const after = player(jumper);
          results.push({ jumper, fromLeft, peak: Math.round(peak), before: before.x, after: player(target).x,
            clearedAtCrossover, landed: after.y === 0 && (after.x > before.x) === fromLeft && gap() >= 79.99,
            facing: after.face === (fromLeft ? 'left' : 'right') });
        }
      }
      return results;
    });
    for (const jump of jumps) {
      assert.equal(jump.before, jump.after, 'A stationary fighter must keep its horizontal position');
      assert.ok(jump.clearedAtCrossover && jump.landed && jump.facing, JSON.stringify(jump));
    }
    assert.ok(await evaluate(() => ['.match-hud', '.fight-stage', '[data-pause]'].every(selector => {
      const box = q(selector).getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight;
    })), 'HUD, full ground and pause must fit at once');
    assert.ok(await evaluate(() => {
      const pause = q('[data-pause]').getBoundingClientRect();
      return pause.width >= 44 && pause.height >= 44 && getComputedStyle(q('.pause-icon')).display !== 'none';
    }), 'The pause control must be visible and large enough to tap');
    console.log(`${width}×${height} crossover (P1/P2 from both sides): ${JSON.stringify(jumps)}`);
  }

  await openFight(1440, 900);
  const landings = await evaluate(async () => {
    const cases = {};
    await begin(); go();
    approach(80);
    step(20);
    key('KeyD'); tap('KeyW');
    advanceUntil(() => player(1).x >= player(2).x);
    key('KeyD', false);
    const before = player(2).x;
    advanceUntil(() => player(1).y === 0);
    cases.overhead = [before, player(2).x, Math.round(gap())];
    await begin(); go();
    key('ArrowRight'); step(130); key('ArrowRight', false);
    const corner = player(2).x;
    key('KeyD'); advanceUntil(() => gap() <= 80.001); tap('KeyW');
    advanceUntil(() => player(1).y === 0);
    key('KeyD', false);
    cases.corner = [corner, player(2).x, Math.round(gap()), player(1).x < corner];
    await begin(); go();
    key('KeyD'); advanceUntil(() => gap() <= 80.001);
    key('KeyW'); key('ArrowUp'); step(100);
    key('KeyD', false); key('KeyW', false); key('ArrowUp', false);
    cases.sameHeight = [player(1).x < player(2).x, Math.round(gap())];
    await begin('dactyloctenium', 'rhizophora'); go(); approach(80);
    step(20);
    const escaping = player(2).x;
    key('KeyD'); key('ArrowRight'); step(8);
    cases.pursuit = [escaping, player(2).x, gap()];
    return cases;
  });
  assert.deepEqual(landings.overhead, [landings.overhead[0], landings.overhead[0], 80]);
  assert.deepEqual(landings.corner, [landings.corner[0], landings.corner[0], 80, true]);
  assert.deepEqual(landings.sameHeight, [true, 80]);
  assert.ok(landings.pursuit[1] > landings.pursuit[0] && Math.abs(landings.pursuit[2] - 80) < .01);
  console.log('Landing, corner and pursuit:', landings);

  const countdown = await evaluate(async () => {
    await begin();
    const names = [q('[data-callout]').textContent];
    const before = player(1).x;
    key('KeyD'); step(60); key('KeyD', false);
    names.push(q('[data-callout]').textContent);
    pause(); step(120); resume();
    names.push(q('[data-callout]').textContent);
    step(60);
    names.push(q('[data-callout]').textContent);
    step(60);
    names.push(q('[data-callout]').textContent);
    const locked = player(1).x === before && q('[data-timer]').textContent === '60';
    step(16);
    tap('KeyD');
    return { names, locked, canMove: player(1).x > before, callbacks: frames.size };
  });
  assert.deepEqual(countdown, { names: ['3', '2', '2', '1', '開戰！'], locked: true, canMove: true, callbacks: 1 });

  const openingJabs = await evaluate(async () => {
    const roster = JSON.parse(q('#plant-fight-roster').textContent);
    const errors = [];
    let trials = 0;
    for (const one of roster) {
      for (const two of roster) {
        for (const id of [1, 2]) {
          await begin(one.id, two.id); go(); approach(198, id);
          const target = 3 - id, startGap = gap(), targetX = player(target).x;
          tap(controls[id].attack); step(3);
          const startupHp = player(target).hp;
          step();
          const activeHp = player(target).hp, stayed = player(target).x === targetX;
          step(12);
          const finalHp = player(target).hp;
          if (Math.abs(startGap - 195.633) > 3 || !stayed || startupHp !== 100 || activeHp !== 96 || finalHp !== 96) {
            errors.push({ one: one.id, two: two.id, id, startGap, stayed, startupHp, activeHp, finalHp });
          }
          trials++;
        }
      }
    }
    return { errors, trials };
  });
  assert.deepEqual(openingJabs.errors, []);
  console.log(`Standing jabs at the pictured distance: ${openingJabs.trials} roster and side combinations passed.`);

  const retreatHp = await evaluate(async () => {
    await begin('crinum', 'leucaena'); go(); approach(198);
    key('ArrowRight'); tap('KeyF'); step(14); key('ArrowRight', false);
    return player(2).hp;
  });
  assert.equal(retreatHp, 100, 'backing away during the longer step still evades the short jab');

  for (const attacker of [1, 2]) {
    const screenshotSpacing = await evaluate(async id => mapTrials(['hibiscus', 'casuarina'], async fighter => {
      const leaf = fighter === 'hibiscus' ? id : 3 - id;
      return mapTrials([198, 222], async stopAt => {
        await begin(leaf === 1 ? 'hibiscus' : 'casuarina', leaf === 2 ? 'hibiscus' : 'casuarina');
        go(); approach(stopAt, leaf); // Walk to the photographed gap (~195) or stand one short step farther away.
        const start = gap(), startX = player(id).x, targetX = player(3 - id).x;
        tap(controls[id].attack); step(3);
        const startupHp = player(3 - id).hp;
        step();
        const activeHp = player(3 - id).hp, stepIn = Math.abs(player(id).x - startX);
        const targetStayed = player(3 - id).x === targetX;
        step(12);
        return { start, startupHp, activeHp, finalHp: player(3 - id).hp, targetStayed, stepIn };
      });
    }), attacker);
    for (const [pictured, farther] of screenshotSpacing) {
      assert.ok(Math.abs(pictured.start - 195) < 2 && Math.abs(pictured.stepIn - 52) < .01 && pictured.targetStayed, JSON.stringify(pictured));
      assert.deepEqual([pictured.startupHp, pictured.activeHp, pictured.finalHp], [100, 96, 96], 'either fighter lands exactly one jab from the pictured stance');
      assert.ok(Math.abs(farther.start - 220) < 2 && farther.finalHp === 100, 'a wider gap still makes the jab miss');
    }

    const atSameDistance = await evaluate(async id => mapTrials(['hibiscus', 'rhizophora'], async fighter => {
      await begin(id === 1 ? fighter : 'hibiscus', id === 2 ? fighter : 'hibiscus');
      go(); approach(246, 3 - id); // Same defender, outside the step-in jab but within the long root's reach.
      tap(controls[id].attack); step(30);
      return player(3 - id).hp;
    }), attacker);
    assert.deepEqual(atSameDistance, [100, 96], `P${attacker}: the long root reaches past the short leaf jab`);

    const crossover = await evaluate(async id => {
      await begin(); go(); approach(80, id);
      const jumper = 3 - id;
      const run = toward(jumper), originalFace = player(id).face;
      key(run); tap(controls[jumper].jump);
      advanceUntil(() => gap() < 26);
      tap(controls[id].attack);
      advanceUntil(() => player(id).phase === 'active');
      key(run, false);
      const crossed = (player(jumper).x < player(id).x) === (originalFace === 'right');
      const heldFacing = player(id).face === originalFace;
      advanceUntil(() => player(id).phase === 'none');
      return [crossed, heldFacing, player(id).face !== originalFace, player(jumper).hp];
    }, attacker);
    assert.deepEqual(crossover, [true, true, true, 100], 'a committed swing keeps its facing through a crossover');

    const roots = await evaluate(async id => mapTrials(['hit', 'far', 'jump'], async mode => {
      await begin(id === 1 ? 'lumnitzera' : 'hibiscus', id === 2 ? 'lumnitzera' : 'hibiscus');
      go(); approach(mode === 'far' ? 215 : 170, id);
      tap(controls[id].secondary);
      if (mode === 'jump') { step(10); tap(controls[3 - id].jump); }
      advanceUntil(() => !!q('.root-sweep-effect'));
      const trace = q('.root-sweep-effect');
      const direction = id === 1 ? 1 : -1;
      const tip = parseFloat(trace.style.left) + direction * parseFloat(trace.style.width) / 2;
      const height = parseFloat(trace.style.bottom) - q('[data-stage]').clientHeight * .01;
      const spark = q('.hit-burst');
      return [Math.round((tip - player(id).x) * direction), Math.round(height), player(3 - id).hp,
        spark ? onHurtSurface(spark, 3 - id, direction) : false];
    }), attacker);
    assert.deepEqual(roots, [[148, 22, 92, true], [148, 22, 100, false], [148, 22, 100, false]],
      'the root draws its full low sweep at the same distance on hits and misses');

    const leaf = await evaluate(async id => {
      await begin('hibiscus', 'hibiscus'); go();
      const direction = id === 1 ? 1 : -1, origin = player(id).x + direction * 54;
      tap(controls[id].secondary);
      const flight = q('.heart-leaf-projectile'), world = q('[data-stage]');
      const rect = flight.getBoundingClientRect(), arena = world.getBoundingClientRect(), scale = arena.width / world.clientWidth;
      const centered = Math.abs((rect.left + rect.width / 2 - arena.left) / scale - parseFloat(flight.style.left)) < .1
        && Math.abs((arena.bottom - rect.top - rect.height / 2) / scale - parseFloat(flight.style.bottom)) < .1;
      let farthest = 0;
      for (let i = 0; flight.isConnected && i < 100; i++) {
        farthest = Math.max(farthest, (parseFloat(flight.style.left) - origin) * direction);
        step();
      }
      await begin('hibiscus', 'hibiscus'); go(); approach(302, id);
      tap(controls[id].secondary); advanceUntil(() => !!q('.hit-burst'));
      return [centered, Math.round(farthest * 100) / 100, !flight.isConnected, player(3 - id).hp,
        onHurtSurface(q('.hit-burst'), 3 - id, direction)];
    }, attacker);
    assert.deepEqual(leaf, [true, 260, true, 96, true], 'a centered leaf turns at its exact range and sparks at the defender');
  }

  for (const attacker of [1, 2]) {
    const timings = await evaluate(async id => {
      const target = 3 - id;
      const trial = async mode => {
        await begin();
        go();
        // Stop one defender step outside the reach of the leaf jab or the raised fist.
        const outsideJab = id === 1 ? 214 : 204;
        approach(mode === 'near' || mode === 'guard' || mode === 'trade' ? 80 : outsideJab, target);
        if (mode === 'guard') key(controls[id].guard);
        if (mode === 'trade') { tap(controls[target].attack); step(1); }
        tap(controls[id].attack);
        if (mode === 'trade') key(controls[id].guard);
        if (mode === 'late' || mode === 'recovery') {
          advanceUntil(() => player(id).phase === (mode === 'late' ? 'active' : 'recovery'));
          const direction = toward(target);
          tap(direction);
        }
        step(50);
        key(controls[id].guard, false);
        return [player(id).hp, player(target).hp];
      };
      return mapTrials(['late', 'near', 'far', 'recovery', 'guard', 'trade'], trial);
    }, attacker);
    assert.deepEqual(timings, [[100, 96], [100, 96], [100, 100], [100, 100], [100, 100], [96, 100]], `P${attacker} attack timings`);
  }

  const impact = await evaluate(async () => {
    await begin(); go();
    tap('KeyF'); step(40);
    const whiff = !q('.hit-burst, .guard-burst, [data-hit-stop]') && player(2).hp === 100;
    key('ArrowRight'); step(150); key('ArrowRight', false);
    approach(80);
    const combo = [];
    for (const hp of [96, 91, 84]) {
      tap('KeyF');
      advanceUntil(() => player(2).hp === hp);
      const burst = q('.hit-burst');
      const size = burst.offsetWidth;
      const onSurface = onHurtSurface(burst, 2, 1);
      let frozen = 0;
      while (q('[data-hit-stop]') && frozen < 10) {
        if (player(1).phase !== 'active') throw Error('Attack pose changed during hit stop');
        step();
        if (q('[data-hit-stop]')) frozen++;
      }
      combo.push({ size, onSurface, frozen });
      advanceUntil(() => player(1).phase === 'none');
    }
    await begin(); go(); approach(80); key('ArrowDown'); tap('KeyF');
    advanceUntil(() => !!q('.guard-burst'));
    const guard = !q('.combo-pop, .hit-burst') && player(2).action === 'guard' && player(2).hp === 98.72;
    key('ArrowDown', false);
    await begin(); go(); approach(80); tap('KeyF');
    advanceUntil(() => !!q('[data-hit-stop]'));
    const x = player(2).x;
    step(2);
    const heldPose = player(2).x === x;
    step();
    return { whiff, guard, combo, heldPose, recoil: player(2).x > x };
  });
  assert.deepEqual(impact.combo.map(hit => hit.frozen), [2, 3, 5]);
  assert.ok(impact.combo[0].size < impact.combo[1].size && impact.combo[1].size < impact.combo[2].size);
  assert.ok(impact.whiff && impact.guard && impact.heldPose && impact.recoil && impact.combo.every(hit => hit.onSurface), JSON.stringify(impact));
  console.log('Contact feedback:', impact);

  const contactAlignment = await evaluate(async () => {
    const roster = JSON.parse(q('#plant-fight-roster').textContent);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const errors = [];
    for (const fighter of roster) {
      for (const id of [1, 2]) {
        const target = 3 - id;
        await begin(fighter.id, fighter.id); go();
        const fighterView = q(`[data-fighter-view=p${id}]`);
        const sprite = fighterView.querySelector('.character-sprite');
        const box = q(`.fight-debug__box--attack.fight-debug__box--p${id}`);
        const image = new Image();
        image.src = getComputedStyle(sprite).backgroundImage.slice(5, -2);
        await image.decode();
        canvas.width = image.width;
        canvas.height = image.height;
        ctx.drawImage(image, 0, 0);

        // Queue all three swings at a distance, then inspect the live atlas and
        // combat box on each swing's first active frame.
        for (let i = 0; i < 3; i++) { key(controls[id].attack); key(controls[id].attack, false); }
        for (let move = 1; move <= 3; move++) {
          advanceUntil(() => player(id).phase === 'active' && Number(fighterView.dataset.comboStep) === move);
          const style = getComputedStyle(sprite);
          const transform = new DOMMatrix(style.transform);
          if (Math.abs(Math.abs(transform.a) - transform.d) > .001) errors.push([fighter.id, id, move, 'stretched attack pose']);
          const facingRight = player(id).face === 'right';
          const edge = parseFloat(box.style.left) + (facingRight ? parseFloat(box.style.width) : 0);
          const centerY = parseFloat(box.style.bottom) + parseFloat(box.style.height) / 2;
          const floor = q('[data-stage]').clientHeight * .01;
          const tip = new DOMPoint(edge - player(id).x, floor - centerY)
            .matrixTransform(transform.inverse());
          const column = Math.round(parseFloat(style.backgroundPositionX) * .03);
          const row = Math.round(parseFloat(style.backgroundPositionY) * .03);
          const atlasX = Math.round((column + .5 + tip.x / sprite.clientWidth) * image.width / 4);
          const atlasY = Math.round((row + 1 + tip.y / sprite.clientHeight) * image.height / 4);
          const pixels = ctx.getImageData(atlasX - 3, atlasY - 3, 7, 7).data;
          if (column !== move - 1 || row !== 2 || !pixels.some((alpha, i) => i % 4 === 3 && alpha > 180)) {
            errors.push([fighter.id, id, move, 'strike box tip on transparent sprite pixel', atlasX, atlasY]);
          }
          if (player(target).hp !== 100) errors.push([fighter.id, id, move, 'far target took damage']);
        }

        await begin(fighter.id, fighter.id); go(); approach(80, id);
        for (let i = 0; i < 3; i++) { key(controls[id].attack); key(controls[id].attack, false); }
        step(100);
        if (player(target).hp !== 84) errors.push([fighter.id, id, 'close combo did not deal 16 damage', player(target).hp]);
      }
    }
    return errors;
  });
  assert.deepEqual(contactAlignment, []);

  const jumpContact = await evaluate(async () => mapTrials(['melaleuca', 'dactyloctenium'], async fighter => {
    await begin(fighter, 'hibiscus'); go(); approach(80);
    tap('ArrowUp'); step(2); tap('KeyF'); step(8);
    return player(2).hp;
  }));
  assert.deepEqual(jumpContact, [96, 100], 'the high jab clips a rising fighter, the low sweep passes beneath');

  for (const attacker of [1, 2]) {
    const rhythm = await evaluate(async id => {
      const target = 3 - id;
      await begin(); go(); approach(80, id);
      const press = controls[id].attack;
      key(press);
      let startup = 0;
      do { step(); startup++; } while (player(target).hp === 100 && startup < 40);
      key(press, false);
      tap(press); // Released again during hit stop.
      advanceUntil(() => player(target).hp === 91);
      tap(press);
      advanceUntil(() => player(target).hp === 84);
      step(70);
      return [startup, player(target).hp, player(id).phase];
    }, attacker);
    assert.deepEqual(rhythm, [5, 84, 'none'], 'confirmed midscreen string from short taps during hit stop');

    const burstInputs = await evaluate(async id => mapTrials(['tap', 'hold', 'pause'], async mode => {
      await begin(); go(); approach(80, id);
      const attack = controls[id].attack;
      key(attack);
      if (mode === 'hold') {
        key(attack, true, { repeat: true });
      } else {
        for (let i = 0; i < 2; i++) { key(attack, false); key(attack); }
        key(attack, false);
      }
      step();
      if (mode === 'pause') {
        key('Escape'); key('Escape', false);
        q('[data-overlay-primary]').click();
      }
      step(100);
      key(attack, false);
      return player(3 - id).hp;
    }), attacker);
    assert.deepEqual(burstInputs, [84, 96, 96], 'separate taps survive a single frame, held keys do not repeat and pause clears pending links');

    const chainTiming = await evaluate(async id => mapTrials(['hit', 'block', 'miss'], async contact => {
      await begin(); go();
      const target = 3 - id;
      if (contact !== 'miss') approach(80, id);
      if (contact === 'block') key(controls[target].guard);
      tap(controls[id].attack);
      tap(controls[id].attack);
      // Count combat steps rather than hit-stop frames.
      let steps = 2;
      while (q('[data-fighter-view=p' + id + ']').dataset.comboStep !== '2' && steps < 40) {
        step();
        if (!q('[data-hit-stop]')) steps++;
      }
      return steps;
    }), attacker);
    assert.ok(chainTiming[0] + 5 < chainTiming[1] && Math.abs(chainTiming[1] - chainTiming[2]) <= 1,
      'Only a confirmed hit may shorten recovery: ' + JSON.stringify(chainTiming));

    const recover = await evaluate(async id => {
      await begin(); go();
      const direction = toward(id);
      tap(direction); step(2); tap(direction); step(12);
      tap(controls[id].attack);
      const before = player(id).phase;
      step(4);
      return [before, player(id).phase];
    }, attacker);
    assert.deepEqual(recover, ['none', 'startup'], 'late dash input is buffered through recovery');

    const tie = await evaluate(async id => {
      const opponent = 3 - id;
      await begin('hibiscus', 'hibiscus'); go(); approach(80);
      key(controls[opponent].guard);
      for (let i = 0; i < 5; i++) { tap(controls[id].attack); step(102); }
      key(controls[opponent].guard, false);
      key(controls[id].guard);
      for (let i = 0; i < 4; i++) {
        const back = opponent === 2 ? 'ArrowRight' : 'KeyA';
        key(back); advanceUntil(() => gap() >= 232); key(back, false); step();
        tap(controls[opponent].attack);
        advanceUntil(() => player(opponent).phase === 'none');
        // Return within the 300 ms link window for four blocked second hits against five blocked jabs.
        approach(115, opponent);
        tap(controls[opponent].attack); step(100);
      }
      key(controls[id].guard, false);
      step(3600);
      return [player(1).hp, player(2).hp, q('[data-overlay-title]').textContent];
    }, attacker);
    assert.deepEqual(tie, [93.6, 93.6, '本回合平手']);

    const jab = await evaluate(async id => {
      const target = 3 - id;
      return mapTrials([18, 20], async delay => {
        await begin('avicennia', 'avicennia'); go(); approach(150, id);
        tap(controls[id].secondary);
        const warnedX = q('.root-jab-windup').style.left;
        step(delay); tap(controls[target].jump); step(8);
        return [player(target).hp, q('.breathing-root-effect').style.left === warnedX];
      });
    }, attacker);
    assert.deepEqual(jab, [[100, true], [93, true]]);

    const snare = await evaluate(async id => {
      const target = 3 - id;
      return mapTrials([true, false], async guard => {
        await begin(id === 1 ? 'lumnitzera' : 'casuarina', id === 2 ? 'lumnitzera' : 'casuarina');
        go(); charge(id); charge(target); approach(170, id);
        if (guard) { key(controls[target].guard); step(); }
        tap(controls[id].special);
        key(controls[target].guard, false);
        step(38);
        const before = player(target).x;
        tap(controls[target].special); step(5);
        return [player(target).hp, player(target).action, player(target).x !== before];
      });
    }, attacker);
    assert.deepEqual(snare, [[95.2, 'dash', true], [85, 'snared', false]]);

    const interruptedDash = await evaluate(async id => {
      const dasher = 3 - id;
      await begin(id === 1 ? 'lumnitzera' : 'casuarina', id === 2 ? 'lumnitzera' : 'casuarina');
      go(); charge(id); charge(dasher); approach(205, id);
      tap(controls[dasher].special); step();
      const started = player(dasher).action === 'dash';
      tap(controls[id].special);
      advanceUntil(() => player(dasher).action !== 'hit');
      const bound = player(dasher);
      step(8);
      const stationary = player(dasher).x === bound.x;
      step(45);
      return [started, bound.action, stationary, player(id).hp, player(dasher).hp, player(dasher).action];
    }, attacker);
    assert.deepEqual(interruptedDash, [true, 'snared', true, 100, 85, 'idle']);

    const wind = await evaluate(async id => {
      const shooter = 3 - id;
      return mapTrials(['terminalia', 'crinum'], async fighter => {
        await begin(id === 1 ? fighter : 'casuarina', id === 2 ? fighter : 'casuarina');
        go(); charge(id); approach(160, id);
        tap(controls[id].special);
        if (fighter === 'terminalia') step();
        tap(controls[shooter].secondary);
        // The first cone spawns on the eighth step of the secondary attack.
        step(7);
        const field = !!q(fighter === 'terminalia' ? '.canopy-vortex-effect' : '.petal-ring-effect');
        const intercepted = !q('.cone-projectile');
        step(32);
        return [field, intercepted, player(id).hp, player(shooter).hp];
      });
    }, attacker);
    assert.deepEqual(wind, [[true, true, 100, 90], [true, true, 100, 89]]);

    const airborneJab = await evaluate(async id => mapTrials([false, true], async evade => {
      const target = 3 - id;
      await begin('avicennia', 'avicennia'); go(); approach(170, id);
      tap(controls[id].jump); step(18);
      const airborne = player(id).y > 200;
      tap(controls[id].secondary);
      const warning = q('.root-jab-windup');
      if (evade) tap(controls[target].jump);
      advanceUntil(() => !!q('.breathing-root-effect'));
      const impact = q('.breathing-root-effect');
      return [airborne, warning.style.bottom, impact.style.bottom, warning.style.left === impact.style.left, player(target).hp];
    }), attacker);
    assert.deepEqual(airborneJab, [[true, '12px', '22px', true, 93], [true, '12px', '22px', true, 100]]);
  }

  const dash = await evaluate(async () => mapTrials([false, true], async interrupt => {
    await begin(); go(); tap('KeyD'); step(2); tap('KeyD'); step(2);
    if (interrupt) { pause(); step(30); resume(); }
    tap('KeyF'); step(8);
    return [player(1).x, player(1).action];
  }));
  assert.deepEqual(dash[0], dash[1]);
  assert.equal(dash[1][1], 'dash');

  const interrupted = await evaluate(async () => {
    await begin('casuarina-long-branch', 'hibiscus'); go(); charge(1); approach(80);
    tap('KeyH'); step(11); tap('Digit1');
    advanceUntil(() => player(1).hp < 100); step(65);
    return [player(1).hp, player(2).hp];
  });
  assert.deepEqual(interrupted, [96, 100]);

  const stance = await evaluate(async () => {
    await begin('melaleuca', 'hibiscus'); go(); key('KeyR'); step(280);
    const before = player(1).x;
    tap('KeyD'); tap('KeyH'); key('KeyR', false); step(65);
    key('KeyD'); step(30); key('KeyD', false);
    return { moved: player(1).x > before, armorX: parseFloat(q('.bark-armor-effect').style.left), x: player(1).x };
  });
  assert.ok(stance.moved && Math.abs(stance.armorX - stance.x) < .001, JSON.stringify(stance));
  const bloom = await evaluate(async () => {
    return mapTrials([false, true], async dodge => {
      await begin('thespesia', 'hibiscus'); go(); charge(1); approach(220); tap('KeyH');
      const mark = q('.flower-bloom-windup').style.left;
      if (dodge) key('ArrowRight');
      advanceUntil(() => !!q('.flower-bloom-effect'));
      key('ArrowRight', false);
      return [mark === q('.flower-bloom-effect').style.left, player(2).hp];
    });
  });
  assert.deepEqual(bloom, [[true, 87], [true, 100]]);

  const finish = await evaluate(async () => {
    await begin(); go(); key('ArrowRight'); step(160); key('ArrowRight', false); approach(80);
    for (let i = 0; i < 1500 && player(2).hp > 0; i++) tap('KeyF');
    const atContact = [player(2).hp, q('[data-overlay]').hidden, !!q('.hit-burst'), q('[data-callout]').textContent];
    const x = player(1).x;
    tap('KeyW'); tap('KeyA'); step(22);
    return { atContact, locked: player(1).x === x && player(1).y === 0, winner: q('[data-overlay-title]').textContent, round: q('[data-round-label]').textContent };
  });
  assert.deepEqual(finish, { atContact: [0, true, true, 'KO'], locked: true, winner: 'P1 黃槿 拿下本回合', round: '第 一 回合' });

  await evaluate(async () => { await begin(); go(); approach(80); tap('KeyF'); step(60); q('[data-pause]').focus(); pause(); });
  const dialogFocus = () => evaluate(() => document.activeElement.dataset.overlayPrimary !== undefined);
  assert.ok(await dialogFocus());
  const sendKey = async (key, code, vkey) => {
    for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vkey });
  };
  await sendKey('Tab', 'Tab', 9);
  assert.ok(await evaluate(() => document.activeElement.hasAttribute('data-overlay-secondary')));
  await sendKey('Tab', 'Tab', 9);
  assert.ok(await evaluate(() => document.activeElement.hasAttribute('data-open-skill-guide')));
  await sendKey(' ', 'Space', 32);
  assert.ok(await evaluate(() => q('[data-skill-guide]').open && frames.size === 0));
  await sendKey('Escape', 'Escape', 27);
  assert.ok(await evaluate(() => !q('[data-skill-guide]').open && q('[data-overlay]').open && frames.size === 0));
  await sendKey('Tab', 'Tab', 9);
  assert.equal(await evaluate(() => document.activeElement.dataset.mixerLevel), 'masterVolume');
  for (let i = 0; i < 5; i++) await sendKey('Tab', 'Tab', 9);
  assert.ok(await dialogFocus());
  await sendKey(' ', 'Space', 32);
  assert.deepEqual(await evaluate(() => [q('[data-overlay]').hidden, player(2).hp]), [true, 96]);

  await evaluate(async () => {
    await begin('melaleuca', 'hibiscus'); go(); approach(320);
    if (q('[data-plant-fight]').dataset.reducedMotion !== 'true') click('[data-motion-toggle]');
    tap('KeyG');
  });
  await delay(100);
  const reducedCloud = await evaluate(() => {
    const opacity = Number(getComputedStyle(q('.pollen-cloud-effect')).opacity);
    approach(225, 2);
    const hp = player(2).hp;
    step(100);
    click('[data-motion-toggle]');
    return { opacity, hp, expired: !q('.pollen-cloud-effect') };
  });
  assert.ok(reducedCloud.opacity >= .5 && reducedCloud.hp === 95 && reducedCloud.expired, JSON.stringify(reducedCloud));
  console.log('Release regressions passed: mirrored fractional ties and root strikes, guard, dash pause, modal keyboard, interrupted special, reduced-motion cloud and KO.');

  const planting = await evaluate(async () => {
    await begin('pongamia', 'hibiscus'); go(); charge(1);
    tap('KeyH');
    advanceUntil(() => !!q('.arc-pod-projectile'));
    const getHeight = name => parseFloat(q(name).style.bottom);
    const launched = getHeight('.arc-pod-projectile');
    step(18);
    const raised = getHeight('.arc-pod-projectile');
    advanceUntil(() => !!q('.sliding-pod-projectile'));
    const slide = getHeight('.sliding-pod-projectile');
    step(35); tap('KeyG');
    advanceUntil(() => !!q('.arc-pod-projectile'));
    const secondaryLaunch = getHeight('.arc-pod-projectile');
    step(20);
    const secondaryRaised = getHeight('.arc-pod-projectile');
    await begin('avicennia', 'hibiscus'); go(); approach(150);
    tap('KeyG'); step(28);
    const rootHit = player(2).hp;
    step(22);
    const x = player(2).x;
    tap('ArrowRight');
    const slowedSpeed = player(2).x - x;
    step(55);
    const laterX = player(2).x;
    tap('ArrowRight');
    const recoveredSpeed = player(2).x - laterX;
    await begin('avicennia', 'hibiscus'); go(); charge(1);
    tap('ArrowUp'); step(20); tap('KeyH');
    const warning = getHeight('.root-array-warning');
    advanceUntil(() => !!q('.breathing-root-impact'));
    const impact = getHeight('.breathing-root-impact');
    await begin('dactyloctenium', 'hibiscus'); go(); charge(1); approach(260);
    tap('KeyW'); step(20); tap('KeyH');
    advanceUntil(() => !!q('.sand-whirl-projectile'));
    const sand = getHeight('.sand-whirl-projectile');
    const airborne = player(1).y > 100;
    step(45);
    const sandHit = player(2).hp;
    await begin('dactyloctenium', 'hibiscus'); go(); charge(1); approach(260);
    tap('ArrowUp'); step(12); tap('KeyH'); step(40);
    const sandEvaded = player(2).hp;
    return { launched, raised, slide, secondaryLaunch, secondaryRaised, rootHit, slowedSpeed, recoveredSpeed, warning, impact, sand, airborne, sandHit, sandEvaded };
  });
  assert.ok(planting.launched < 60 && planting.raised > 90 && planting.slide === 54 && planting.secondaryRaised > planting.secondaryLaunch);
  assert.ok(planting.rootHit === 93 && planting.slowedSpeed > 0 && planting.slowedSpeed < planting.recoveredSpeed * .6, JSON.stringify(planting));
  assert.deepEqual([planting.warning, planting.impact, planting.airborne, planting.sand, planting.sandHit, planting.sandEvaded], [10, 8, true, 38, 88, 100]);

  await evaluate(async () => {
    await begin('melaleuca', 'hibiscus'); go(); approach(320);
    tap('KeyG'); pause();
  });
  await delay(2100);
  const cloud = await evaluate(async () => {
    const frozen = getComputedStyle(q('.pollen-cloud-effect')).animationPlayState === 'paused';
    resume();
    approach(225, 2);
    const hit = player(2).hp;
    await begin('melaleuca', 'hibiscus'); go(); approach(320);
    tap('KeyG'); step(90);
    const expired = !q('.pollen-cloud-effect');
    approach(225, 2);
    return { frozen, hit, expired, hp: player(2).hp };
  });
  assert.deepEqual(cloud, { frozen: true, hit: 95, expired: true, hp: 100 });

  await evaluate(async () => {
    await begin('rhizophora', 'casuarina'); go(); charge(1); approach(325);
    tap('KeyH'); advanceUntil(() => !!q('.root-wall-effect')); pause();
  });
  await delay(2750);
  const wall = await evaluate(() => {
    const frozen = getComputedStyle(q('.root-wall-effect')).animationPlayState === 'paused';
    resume(); tap('Digit2');
    advanceUntil(() => !!q('.root-wall-block'));
    const hp = player(1).hp;
    step(165);
    return { frozen, hp, expired: !q('.root-wall-effect') };
  });
  assert.deepEqual(wall, { frozen: true, hp: 100, expired: true });

  const keyAndMirror = await evaluate(async () => {
    click('[data-back-setup]');
    const shortcuts = [{ ctrlKey: true }, { metaKey: true }, { altKey: true }].every(options => key('KeyF', true, options));
    await begin('hibiscus', 'hibiscus'); go(); approach(80);
    let winner = '';
    for (let round = 0; round < 2; round++) {
      if (round > 0) { resume(); go(); approach(80); }
      tap('Digit1'); step(3603);
      winner += q('[data-overlay]').textContent;
    }
    return { shortcuts, winner };
  });
  assert.ok(keyAndMirror.shortcuts && keyAndMirror.winner.includes('P2 黃槿 拿下本回合') && keyAndMirror.winner.includes('P2 黃槿 勝出'));

  const inputs = await evaluate(async () => {
    await begin('hibiscus', 'hibiscus'); go();
    const beforeDash = player(1).x;
    tap('KeyD'); step(3); tap('KeyD');
    const dash = player(1).action;
    step(20);
    const dashDistance = player(1).x - beforeDash;
    tap('Numpad2');
    const leaf = !!q('.heart-leaf-projectile');
    step(45); charge(2); tap('Numpad4');
    return { dash, dashDistance, leaf, special: player(2).action, callbacks: frames.size };
  });
  assert.ok(inputs.dashDistance > 230 && inputs.dashDistance < 260, JSON.stringify(inputs));
  assert.deepEqual([inputs.dash, inputs.leaf, inputs.special, inputs.callbacks], ['dash', true, 'special', 1]);

  for (const [width, height] of [[390, 844], [844, 390], [820, 1180], [1180, 820]]) {
    const tab = await (await fetch(debuggerUrl + 'new?about:blank', { method: 'PUT' })).json();
    await connect(tab);
    await openFight(width, height, true);
    const initial = await evaluate(async () => {
      await begin(); go();
      const arena = q('.fight-stage').getBoundingClientRect();
      const points = ['p1-right', 'p2-left', 'p1-jump', 'p2-jump'].map((action, i) => {
        const box = q('[data-touch=' + action + ']').getBoundingClientRect();
        return { id: i + 1, x: box.x + box.width / 2, y: box.y + box.height / 2, size: box.height };
      });
      return { points, p1: player(1).x, p2: player(2).x, arenaFits: arena.top >= 0 && arena.bottom <= innerHeight,
        buttonsFit: [...document.querySelectorAll("[data-touch]")].every(button => {
          const b = button.getBoundingClientRect();
          return b.height >= 44 && b.width >= 44 && b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth;
        }) };
    });
    assert.ok(initial.arenaFits && initial.buttonsFit, JSON.stringify(initial));
    await delay(120);
    assert.ok(initial.points.every(point => point.size > 0 && point.y > 0 && point.y < height), JSON.stringify(initial));
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: initial.points.map(({ id, x, y }) => ({ id, x, y })) });
    const moved = await evaluate(() => { step(8); return [player(1), player(2)]; });
    await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.ok(moved[0].x > initial.p1 && moved[1].x < initial.p2 && moved.every(fighter => fighter.y > 0),
      `both touch players must move and jump at ${width}×${height}: ${JSON.stringify(moved)}`);
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: initial.points.slice(0, 2).map(({ id, x, y }) => ({ id, x, y })) });
    await cdp('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    assert.deepEqual(await evaluate(() => {
      const before = [player(1).x, player(2).x]; step(3);
      return [player(1).x === before[0], player(2).x === before[1]];
    }), [true, true], 'cancelled touches do not remain held');
    const simultaneousAttacks = await evaluate(async () => {
      await begin(); go(); approach(80);
      return ['p1-right', 'p1-attack', 'p2-left', 'p2-attack'].map((action, i) => {
        const box = q('[data-touch=' + action + ']').getBoundingClientRect();
        return { id: i + 1, x: box.x + box.width / 2, y: box.y + box.height / 2 };
      });
    });
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: simultaneousAttacks });
    assert.deepEqual(await evaluate(() => { step(7); return [player(1).hp, player(2).hp]; }), [96, 96],
      `Both players can press a direction and attack at ${width}×${height}`);
    await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const corners = await evaluate(async () => {
      await begin('casuarina-long-branch', 'hibiscus'); go();
      key('KeyA'); key('ArrowRight'); step(180); key('KeyA', false); key('ArrowRight', false);
      tap('KeyG'); step(50); return [gap(), player(2).hp];
    });
    assert.deepEqual(corners, [1156, 100]);
    if (width === 390) {
      for (const [rotatedWidth, rotatedHeight] of [[844, 390], [390, 844]]) {
        const heldDuringRotation = await evaluate(() => ['p1-right', 'p2-left'].map((action, id) => {
          const rect = q(`[data-touch=${action}]`).getBoundingClientRect();
          return { id: id + 1, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        }));
        await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: heldDuringRotation });
        await cdp('Emulation.setDeviceMetricsOverride', {
          width: rotatedWidth, height: rotatedHeight, deviceScaleFactor: 1, mobile: true,
        });
        await eventually(() => evaluate((w, h) => {
          const items = document.querySelectorAll('.fight-stage, [data-touch]');
          return innerWidth === w && innerHeight === h && [...items].every(node => {
            const box = node.getBoundingClientRect();
            return box.height > 0 && box.width > 0 && box.top >= 0 && box.bottom <= h && box.left >= 0 && box.right <= w;
          });
        }, rotatedWidth, rotatedHeight), 'The live arena and touch buttons must fit after rotation').catch(async error => {
          console.log(await evaluate(() => [...document.querySelectorAll('.fight-stage, [data-touch]')].map(node =>
            [node.dataset.touch ?? 'stage', node.getBoundingClientRect().toJSON()])));
          throw error;
        });
        assert.deepEqual(await evaluate(() => { step(); return [gap(), player(2).hp, frames.size]; }), [1156, 100, 1]);
        await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
    }
    console.log(`${width}×${height} touch emulation: both players moved and jumped via simultaneous touch.`);
  }

  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${(() => {
    const sources = [];
    const edges = [];
    const start = AudioBufferSourceNode.prototype.start;
    const stop = AudioBufferSourceNode.prototype.stop;
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...args) {
      edges.push([this, target]);
      return connect.call(this, target, ...args);
    };
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop) sources.push({ source: this, position: args[1] ?? 0, stopped: false });
      return start.call(this, ...args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args) {
      const row = sources.find(record => record.source === this);
      if (row) row.stopped = true;
      return stop.call(this, ...args);
    };
    window.fightAudioProbe = { sources, edges };
  }).toString()})()` });
  await openFight(1440, 900);
  await evaluate(() => localStorage.setItem('haomeili-plant-fight-preferences-v1', JSON.stringify({ audioMuted: true, reducedMotion: false })));
  await openFight(1440, 900);
  const muteControls = ['audioMuted', 'musicMuted'].map(key => `[data-mixer-toggle=${key}]`);
  assert.deepEqual(await evaluate(selectors => selectors.map(selector => q(selector).getAttribute('aria-pressed')), muteControls), ['false', 'false']);
  const coldAssets = await evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.includes('fight-art')));
  assert.equal(coldAssets.some(name => /-sheet-/.test(name)), false, 'Cold selection avoids downloading full atlases');
  assert.equal(coldAssets.filter(name => name.includes('/previews/')).length, 2);

  await cdp('Runtime.evaluate', { expression: "q('[data-practice-start]').click()", userGesture: true });
  await eventually(() => evaluate(() => q('[data-match]').dataset.practice === 'true'), 'Practice failed to start');
  const practiceTrial = await evaluate(() => {
    go(); const before = player(2).x;
    key('ArrowLeft'); step(12); key('ArrowLeft', false);
    const still = player(2).x === before;
    click('[data-practice-dummy]'); approach(80); step();
    tap('KeyF'); step(30); const guarded = player(2).hp;
    click('[data-practice-refill]'); const filled = parseFloat(q('[data-energy-fill=p1]').style.width);
    click('[data-practice-reset]');
    return { still, guarded, filled, reset: player(2).hp, timer: q('[data-timer]').textContent };
  });
  assert.deepEqual(practiceTrial, { still: true, guarded: 98.72, filled: 100, reset: 100, timer: '∞' });
  await evaluate(() => click('[data-back-setup]'));
  await cdp('Runtime.evaluate', { expression: "q('[data-quick-fight]').click()", userGesture: true });
  await eventually(() => evaluate(() => !q('[data-match]').hidden), 'Quick match failed to start');
  await evaluate(() => go());
  const activeLoops = () => evaluate(() => fightAudioProbe.sources.filter(row => !row.stopped).length);
  await eventually(async () => await activeLoops() === 1, 'Music loop failed to start');
  await evaluate(() => pause());
  await eventually(async () => await activeLoops() === 0, 'Pause failed to stop the loop after fade');
  await evaluate(() => resume());
  await eventually(async () => await activeLoops() === 1, 'Resume failed to restart the loop');
  assert.ok(await evaluate(() => fightAudioProbe.sources.at(-1).position > 0), 'Resume should restart from a saved nonzero offset');
  await evaluate(() => { pause(); resume(); pause(); resume(); click('[data-restart]'); go(); });
  await eventually(async () => await activeLoops() === 1, 'Rapid pause and restart should leave one loop');
  assert.equal(await evaluate(() => fightAudioProbe.sources.at(-1).position), 0, 'Rematch starts the music from the top');
  await evaluate(() => {
    click('[data-mixer-toggle=audioMuted]');
    const range = q('[data-mixer-level=masterVolume]');
    range.value = '70';
    range.dispatchEvent(new Event('input'));
  });
  await delay(180);
  const routing = await evaluate(() => {
    const { sources, edges } = fightAudioProbe;
    const music = edges.find(edge => edge[0] === sources.at(-1).source)[1];
    const effects = edges.find(edge => edge[1] instanceof DynamicsCompressorNode)[0];
    const master = edges.find(edge => edge[1] instanceof AudioDestinationNode)[0];
    return [effects.gain.value, music.gain.value, master.gain.value].map(gain => +gain.toFixed(3));
  });
  assert.deepEqual(routing, [2, 0, .623]);
  await evaluate(() => { click('[data-mixer-toggle=audioMuted]'); click('[data-mixer-toggle=musicMuted]'); });
  await delay(70);
  assert.deepEqual(await evaluate(() => {
    const { sources, edges } = fightAudioProbe;
    const music = edges.find(edge => edge[0] === sources.at(-1).source)[1];
    const effects = edges.find(edge => edge[1] instanceof DynamicsCompressorNode)[0];
    return [effects.gain.value, +music.gain.value.toFixed(2)];
  }), [0, .36]);
  await cdp('Page.navigate', { url: home });
  await eventually(() => evaluate(() => document.readyState === 'complete' && !document.querySelector('[data-stage]')), 'Home did not load');
  const history = await cdp('Page.getNavigationHistory');
  await cdp('Page.navigateToHistoryEntry', { entryId: history.entries[history.currentIndex - 1].id });
  await eventually(() => evaluate(() => !!document.querySelector('[data-stage]') && window.restoredFromCache), 'Chrome did not restore the fight page from its back-forward cache');
  const afterBack = await evaluate(() => {
    const before = player(1).x;
    resume(); tap('KeyD'); step(65);
    return { moved: player(1).x > before, time: q('[data-timer]').textContent, callbacks: frames.size };
  });
  assert.deepEqual(afterBack, { moved: true, time: '59', callbacks: 1 });
  await eventually(async () => await activeLoops() === 1, 'History restore should have one music loop');
  await openFight(1440, 900);
  assert.equal(await evaluate(() => q('[data-mixer-level=masterVolume]').value), '70');
  assert.deepEqual(await evaluate(selectors => selectors.map(selector => q(selector).getAttribute('aria-pressed')), muteControls), ['false', 'true']);
  await cdp('Network.enable');
  await cdp('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp('Network.setBlockedURLs', { urls: ['*/fight-art/*-sheet-*.webp', '*/fight-audio/tide-at-dusk.wav'] });
  await openFight(1440, 900);
  await cdp('Runtime.evaluate', { expression: "q('[data-quick-fight]').click()", userGesture: true });
  await eventually(() => evaluate(() => q('[data-fight-loading]').textContent.includes('載入失敗')), 'Atlas failure did not present a retry');
  assert.ok(await evaluate(() => q('[data-match]').hidden && !q('[data-quick-fight]').disabled));
  await cdp('Network.setBlockedURLs', { urls: ['*/fight-audio/tide-at-dusk.wav'] });
  await cdp('Runtime.evaluate', { expression: "q('[data-quick-fight]').click()", userGesture: true });
  await eventually(() => evaluate(() => !q('[data-match]').hidden), 'Retry should enter even when music fails');
  assert.deepEqual(await evaluate(() => { go(); tap('KeyD'); return [q('[data-callout]').textContent, frames.size]; }), ['', 1]);
  console.log('Chrome regression passed: countdown, attack timing and guard, plant moves, mirror match, two tablet layouts and back-forward cache.');
  console.log('Release audio passed: migrated preferences, isolated gain routes, resume offset, rapid pause/restart and one loop after history restore.');
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  browser.kill();
  server.closeAllConnections();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
