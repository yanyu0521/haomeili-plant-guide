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
  const begin = (one = 'hibiscus', two = 'casuarina') => {
    click('[data-back-setup]');
    select(1, one);
    select(2, two);
    click('[data-start-fight]');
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
  Object.assign(window, { q, step, key, tap, player, click, begin, go, gap, advanceUntil, controls, toward, approach, charge, pause, resume, frames });
}

async function evaluate(fn, ...args) {
  const call = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
  const response = await cdp('Runtime.evaluate', { expression: call, returnByValue: true });
  if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  return response.result.value;
}

async function openFight(width, height, touch = false) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
  await cdp('Emulation.setTouchEmulationEnabled', touch ? { enabled: true, maxTouchPoints: 10 } : { enabled: false });
  await cdp('Page.navigate', { url: home + `fight/?debugHitboxes=1&viewport=${width}x${height}` });
  await eventually(() => evaluate(() => document.readyState === 'complete' && !!q('[data-start-fight]')), 'Fight page failed to load');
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

  for (const [width, height] of [[1440, 900], [1366, 768], [390, 844]]) {
    await openFight(width, height);
    const jumps = await evaluate(() => {
      const results = [];
      for (const jumper of [1, 2]) {
        begin();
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
    console.log(`${width}×${height} crossover (P1/P2 from both sides): ${JSON.stringify(jumps)}`);
  }

  await openFight(1440, 900);
  const landings = await evaluate(() => {
    const cases = {};
    begin(); go();
    approach(80);
    step(20);
    key('KeyD'); tap('KeyW');
    advanceUntil(() => player(1).x >= player(2).x);
    key('KeyD', false);
    const before = player(2).x;
    advanceUntil(() => player(1).y === 0);
    cases.overhead = [before, player(2).x, Math.round(gap())];
    begin(); go();
    key('ArrowRight'); step(130); key('ArrowRight', false);
    const corner = player(2).x;
    key('KeyD'); advanceUntil(() => gap() <= 80.001); tap('KeyW');
    advanceUntil(() => player(1).y === 0);
    key('KeyD', false);
    cases.corner = [corner, player(2).x, Math.round(gap()), player(1).x < corner];
    begin(); go();
    key('KeyD'); advanceUntil(() => gap() <= 80.001);
    key('KeyW'); key('ArrowUp'); step(100);
    key('KeyD', false); key('KeyW', false); key('ArrowUp', false);
    cases.sameHeight = [player(1).x < player(2).x, Math.round(gap())];
    begin('dactyloctenium', 'rhizophora'); go(); approach(80);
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

  const countdown = await evaluate(() => {
    begin();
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

  for (const attacker of [1, 2]) {
    const timings = await evaluate(id => {
      const target = 3 - id;
      const trial = mode => {
        begin();
        go();
        approach(mode === 'near' || mode === 'guard' || mode === 'trade' ? 80 : 126, id);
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
      return ['late', 'near', 'far', 'recovery', 'guard', 'trade'].map(trial);
    }, attacker);
    assert.deepEqual(timings, [[100, 96], [100, 96], [100, 100], [100, 100], [100, 100], [96, 100]], `P${attacker} attack timings`);
  }

  const impact = await evaluate(() => {
    begin(); go();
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
      const nearTarget = Math.abs(parseFloat(burst.style.left) - player(2).x) <= 36;
      let frozen = 0;
      while (q('[data-hit-stop]') && frozen < 10) {
        if (player(1).phase !== 'active') throw Error('Attack pose changed during hit stop');
        step();
        if (q('[data-hit-stop]')) frozen++;
      }
      combo.push({ size, nearTarget, frozen });
      advanceUntil(() => player(1).phase === 'none');
    }
    begin(); go(); approach(80); key('ArrowDown'); tap('KeyF');
    advanceUntil(() => !!q('.guard-burst'));
    const guard = !q('.combo-pop, .hit-burst') && player(2).action === 'guard' && player(2).hp === 98.72;
    key('ArrowDown', false);
    begin(); go(); approach(80); tap('KeyF');
    advanceUntil(() => !!q('[data-hit-stop]'));
    const x = player(2).x;
    step(2);
    const heldPose = player(2).x === x;
    step();
    return { whiff, guard, combo, heldPose, recoil: player(2).x > x };
  });
  assert.deepEqual(impact.combo.map(hit => hit.frozen), [2, 3, 5]);
  assert.ok(impact.combo[0].size < impact.combo[1].size && impact.combo[1].size < impact.combo[2].size);
  assert.ok(impact.whiff && impact.guard && impact.heldPose && impact.recoil && impact.combo.every(hit => hit.nearTarget), JSON.stringify(impact));
  console.log('Contact feedback:', impact);

  for (const attacker of [1, 2]) {
    const rhythm = await evaluate(id => {
      const target = 3 - id;
      begin(); go(); approach(80, id);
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

    const burstInputs = await evaluate(id => ['tap', 'hold', 'pause'].map(mode => {
      begin(); go(); approach(80, id);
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

    const chainTiming = await evaluate(id => ['hit', 'block', 'miss'].map(contact => {
      begin(); go();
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

    const recover = await evaluate(id => {
      begin(); go();
      const direction = toward(id);
      tap(direction); step(2); tap(direction); step(12);
      tap(controls[id].attack);
      const before = player(id).phase;
      step(4);
      return [before, player(id).phase];
    }, attacker);
    assert.deepEqual(recover, ['none', 'startup'], 'late dash input is buffered through recovery');

    const tie = await evaluate(id => {
      const opponent = 3 - id;
      begin('hibiscus', 'hibiscus'); go(); approach(80);
      key(controls[opponent].guard);
      for (let i = 0; i < 5; i++) { tap(controls[id].attack); step(102); }
      key(controls[opponent].guard, false);
      key(controls[id].guard);
      for (let i = 0; i < 4; i++) {
        const back = opponent === 2 ? 'ArrowRight' : 'KeyA';
        key(back); step(13); key(back, false); step();
        tap(controls[opponent].attack);
        advanceUntil(() => player(opponent).phase === 'none');
        approach(80, opponent);
        tap(controls[opponent].attack); step(100);
      }
      key(controls[id].guard, false);
      step(3600);
      return [player(1).hp, player(2).hp, q('[data-overlay-title]').textContent];
    }, attacker);
    assert.deepEqual(tie, [93.6, 93.6, '本回合平手']);

    const jab = await evaluate(id => {
      const target = 3 - id;
      return [18, 20].map(delay => {
        begin('avicennia', 'avicennia'); go(); approach(150, id);
        tap(controls[id].secondary);
        const warnedX = q('.root-jab-windup').style.left;
        step(delay); tap(controls[target].jump); step(8);
        return [player(target).hp, q('.breathing-root-effect').style.left === warnedX];
      });
    }, attacker);
    assert.deepEqual(jab, [[100, true], [93, true]]);

    const snare = await evaluate(id => {
      const target = 3 - id;
      return [true, false].map(guard => {
        begin(id === 1 ? 'lumnitzera' : 'casuarina', id === 2 ? 'lumnitzera' : 'casuarina');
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

    const interruptedDash = await evaluate(id => {
      const dasher = 3 - id;
      begin(id === 1 ? 'lumnitzera' : 'casuarina', id === 2 ? 'lumnitzera' : 'casuarina');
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

    const wind = await evaluate(id => {
      const shooter = 3 - id;
      return ['terminalia', 'crinum'].map(fighter => {
        begin(id === 1 ? fighter : 'casuarina', id === 2 ? fighter : 'casuarina');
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

    const airborneJab = await evaluate(id => [false, true].map(evade => {
      const target = 3 - id;
      begin('avicennia', 'avicennia'); go(); approach(170, id);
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

  const dash = await evaluate(() => [false, true].map(interrupt => {
    begin(); go(); tap('KeyD'); step(2); tap('KeyD'); step(2);
    if (interrupt) { pause(); step(30); resume(); }
    tap('KeyF'); step(8);
    return [player(1).x, player(1).action];
  }));
  assert.deepEqual(dash[0], dash[1]);
  assert.equal(dash[1][1], 'dash');

  const interrupted = await evaluate(() => {
    begin('casuarina-long-branch', 'hibiscus'); go(); charge(1); approach(80);
    tap('KeyH'); step(11); tap('Digit1');
    advanceUntil(() => player(1).hp < 100); step(65);
    return [player(1).hp, player(2).hp];
  });
  assert.deepEqual(interrupted, [96, 100]);

  const stance = await evaluate(() => {
    begin('melaleuca', 'hibiscus'); go(); key('KeyR'); step(280);
    const before = player(1).x;
    tap('KeyD'); tap('KeyH'); key('KeyR', false); step(65);
    key('KeyD'); step(30); key('KeyD', false);
    return { moved: player(1).x > before, armorX: parseFloat(q('.bark-armor-effect').style.left), x: player(1).x };
  });
  assert.ok(stance.moved && Math.abs(stance.armorX - stance.x) < .001, JSON.stringify(stance));
  const bloom = await evaluate(() => {
    return [false, true].map(dodge => {
      begin('thespesia', 'hibiscus'); go(); charge(1); approach(220); tap('KeyH');
      const mark = q('.flower-bloom-windup').style.left;
      if (dodge) key('ArrowRight');
      advanceUntil(() => !!q('.flower-bloom-effect'));
      key('ArrowRight', false);
      return [mark === q('.flower-bloom-effect').style.left, player(2).hp];
    });
  });
  assert.deepEqual(bloom, [[true, 87], [true, 100]]);

  const finish = await evaluate(() => {
    begin(); go(); key('ArrowRight'); step(160); key('ArrowRight', false); approach(80);
    for (let i = 0; i < 1500 && player(2).hp > 0; i++) tap('KeyF');
    const atContact = [player(2).hp, q('[data-overlay]').hidden, !!q('.hit-burst'), q('[data-callout]').textContent];
    const x = player(1).x;
    tap('KeyW'); tap('KeyA'); step(22);
    return { atContact, locked: player(1).x === x && player(1).y === 0, winner: q('[data-overlay-title]').textContent, round: q('[data-round-label]').textContent };
  });
  assert.deepEqual(finish, { atContact: [0, true, true, 'KO'], locked: true, winner: 'P1 黃槿 拿下本回合', round: '第 一 回合' });

  await evaluate(() => { begin(); go(); approach(80); tap('KeyF'); step(60); q('[data-pause]').focus(); pause(); });
  const dialogFocus = () => evaluate(() => document.activeElement.dataset.overlayPrimary !== undefined);
  assert.ok(await dialogFocus());
  const sendKey = async (key, code, vkey) => {
    for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vkey });
  };
  await sendKey('Tab', 'Tab', 9);
  assert.ok(await evaluate(() => document.activeElement.hasAttribute('data-overlay-secondary')));
  await sendKey('Tab', 'Tab', 9);
  assert.ok(await dialogFocus());
  await sendKey(' ', 'Space', 32);
  assert.deepEqual(await evaluate(() => [q('[data-overlay]').hidden, player(2).hp]), [true, 96]);

  await evaluate(() => {
    begin('melaleuca', 'hibiscus'); go(); approach(320);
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

  const planting = await evaluate(() => {
    begin('pongamia', 'hibiscus'); go(); charge(1);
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
    begin('avicennia', 'hibiscus'); go(); approach(150);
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
    begin('avicennia', 'hibiscus'); go(); charge(1);
    tap('ArrowUp'); step(20); tap('KeyH');
    const warning = getHeight('.root-array-warning');
    advanceUntil(() => !!q('.breathing-root-impact'));
    const impact = getHeight('.breathing-root-impact');
    begin('dactyloctenium', 'hibiscus'); go(); charge(1); approach(260);
    tap('KeyW'); step(20); tap('KeyH');
    advanceUntil(() => !!q('.sand-whirl-projectile'));
    const sand = getHeight('.sand-whirl-projectile');
    const airborne = player(1).y > 100;
    step(45);
    const sandHit = player(2).hp;
    begin('dactyloctenium', 'hibiscus'); go(); charge(1); approach(260);
    tap('ArrowUp'); step(12); tap('KeyH'); step(40);
    const sandEvaded = player(2).hp;
    return { launched, raised, slide, secondaryLaunch, secondaryRaised, rootHit, slowedSpeed, recoveredSpeed, warning, impact, sand, airborne, sandHit, sandEvaded };
  });
  assert.ok(planting.launched < 60 && planting.raised > 90 && planting.slide === 54 && planting.secondaryRaised > planting.secondaryLaunch);
  assert.ok(planting.rootHit === 93 && planting.slowedSpeed > 0 && planting.slowedSpeed < planting.recoveredSpeed * .6, JSON.stringify(planting));
  assert.deepEqual([planting.warning, planting.impact, planting.airborne, planting.sand, planting.sandHit, planting.sandEvaded], [10, 8, true, 38, 88, 100]);

  await evaluate(() => {
    begin('melaleuca', 'hibiscus'); go(); approach(320);
    tap('KeyG'); pause();
  });
  await delay(2100);
  const cloud = await evaluate(() => {
    const frozen = getComputedStyle(q('.pollen-cloud-effect')).animationPlayState === 'paused';
    resume();
    approach(225, 2);
    const hit = player(2).hp;
    begin('melaleuca', 'hibiscus'); go(); approach(320);
    tap('KeyG'); step(90);
    const expired = !q('.pollen-cloud-effect');
    approach(225, 2);
    return { frozen, hit, expired, hp: player(2).hp };
  });
  assert.deepEqual(cloud, { frozen: true, hit: 95, expired: true, hp: 100 });

  await evaluate(() => {
    begin('rhizophora', 'casuarina'); go(); charge(1); approach(325);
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

  const keyAndMirror = await evaluate(() => {
    click('[data-back-setup]');
    const shortcuts = [{ ctrlKey: true }, { metaKey: true }, { altKey: true }].every(options => key('KeyF', true, options));
    begin('hibiscus', 'hibiscus'); go(); approach(80);
    let winner = '';
    for (let round = 0; round < 2; round++) {
      if (round > 0) { resume(); go(); approach(80); }
      tap('Digit1'); step(3603);
      winner += q('[data-overlay]').textContent;
    }
    return { shortcuts, winner };
  });
  assert.ok(keyAndMirror.shortcuts && keyAndMirror.winner.includes('P2 黃槿 拿下本回合') && keyAndMirror.winner.includes('P2 黃槿 勝出'));

  const inputs = await evaluate(() => {
    begin('hibiscus', 'hibiscus'); go();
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
    const initial = await evaluate(() => {
      begin(); go();
      const arena = q('.fight-stage').getBoundingClientRect();
      const points = ['p1-right', 'p2-left', 'p1-jump', 'p2-jump'].map((action, i) => {
        const box = q('[data-touch=' + action + ']').getBoundingClientRect();
        return { id: i + 1, x: box.x + box.width / 2, y: box.y + box.height / 2, size: box.height };
      });
      return { points, p1: player(1).x, p2: player(2).x, arenaFits: arena.top >= 0 && arena.bottom <= innerHeight,
        buttonsFit: [...document.querySelectorAll("[data-touch]")].every(button => {
          const b = button.getBoundingClientRect();
          return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth;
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
    const corners = await evaluate(() => {
      begin('casuarina-long-branch', 'hibiscus'); go();
      key('KeyA'); key('ArrowRight'); step(180); key('KeyA', false); key('ArrowRight', false);
      tap('KeyG'); step(50); return [gap(), player(2).hp];
    });
    assert.deepEqual(corners, [1156, 100]);
    if (width === 390) {
      for (const [rotatedWidth, rotatedHeight] of [[844, 390], [390, 844]]) {
        await cdp('Emulation.setDeviceMetricsOverride', {
          width: rotatedWidth, height: rotatedHeight, deviceScaleFactor: 1, mobile: true,
        });
        await eventually(() => evaluate((w, h) => {
          const items = document.querySelectorAll('.fight-stage, [data-touch]');
          return innerWidth === w && innerHeight === h && [...items].every(node => {
            const box = node.getBoundingClientRect();
            return box.height > 0 && box.width > 0 && box.top >= 0 && box.bottom <= h && box.left >= 0 && box.right <= w;
          });
        }, rotatedWidth, rotatedHeight), 'The live arena and touch buttons must fit after rotation');
        assert.deepEqual(await evaluate(() => { step(); return [gap(), player(2).hp, frames.size]; }), [1156, 100, 1]);
      }
    }
    console.log(`${width}×${height} touch emulation: both players moved and jumped via simultaneous touch.`);
  }

  await openFight(1440, 900);
  await evaluate(() => { begin(); go(); });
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
  console.log('Chrome regression passed: countdown, attack timing and guard, plant moves, mirror match, two tablet layouts and back-forward cache.');
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  browser.kill();
  server.closeAllConnections();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
