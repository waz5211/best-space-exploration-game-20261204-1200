// Starfall Survey: the game loop, the screens, the HUD and the log.
// Wires world.js (simulation), render.js (painting), input.js (controls)
// and audio.js (synthesized sound) together; no simulation lives here.
import { World, STEP, EVENT_SURVEYED, EVENT_LANDED, EVENT_DOCKED, EVENT_DEPARTED, EVENT_MINED, EVENT_HIT, EVENT_ANOMALY, EVENT_PICKUP, EVENT_SCANNED, EVENT_STORM, EVENT_FUEL_LOW, EVENT_WIN, EVENT_LOSE, EVENT_REFUELED } from './world.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { SoundBank } from './audio.js';
import { stageShot } from './shots.js';
import { MISSION } from './config.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const params = new URLSearchParams(window.location.search);
const seed = Number(params.get('seed') || 7) || 7;
const shotName = params.get('shot');

const world = new World(seed);
const renderer = new Renderer(canvas);
const input = new Input(canvas);
const sounds = new SoundBank();

let screen = 'title'; // title | play | paused | help | over | win
let pausedFrom = 'play';
let hint = '';
let hintUntil = 0;
let lastLogCount = 0;
let bestScore = 0;
let mineSoundAt = 0;

function show(id, on) {
  $(id).classList.toggle('hidden', !on);
}

function setScreen(next) {
  screen = next;
  show('titleScreen', next === 'title');
  show('pauseScreen', next === 'paused');
  show('helpScreen', next === 'help');
  show('endScreen', next === 'over' || next === 'win');
  show('hud', next !== 'title');
  show('log', next === 'play' || next === 'paused' || next === 'help');
  show('controls', next !== 'title');
  input.clearPresses();
}

function fmtClock(seconds) {
  const left = Math.max(0, Math.ceil(MISSION.timeLimitSec - seconds));
  const m = Math.floor(left / 60);
  const s = left % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function renderLog() {
  const items = world.log.slice(-7);
  const list = $('logList');
  list.innerHTML = items.map((e) => {
    const m = Math.floor(e.t / 60);
    const s = Math.floor(e.t % 60);
    return `<li><span class="t">${m}:${String(s).padStart(2, '0')}</span>${escapeHtml(e.text)}</li>`;
  }).join('');
  lastLogCount = world.log.length;
}

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function updateHud() {
  const ship = world.ship;
  $('fuelBar').firstElementChild.style.width = `${ship.fuel}%`;
  $('fuelNum').textContent = Math.round(ship.fuel);
  const hullBar = $('hullBar').firstElementChild;
  hullBar.style.width = `${ship.hull}%`;
  hullBar.classList.toggle('low', ship.hull < 30);
  $('hullNum').textContent = Math.round(ship.hull);
  $('credits').textContent = world.credits;
  $('ore').textContent = Math.floor(world.ore);
  $('surveyed').textContent = `${world.surveyed}/${MISSION.planetsToChart}`;
  $('clock').textContent = fmtClock(world.time);
  $('scanBtn').disabled = world.scanCooldown > 0 || ship.fuel < 3;
  $('landBtn').textContent = ship.docked ? '▲ Depart (F)' : '▼ Land / Dock (F)';
  if (world.log.length !== lastLogCount) renderLog();
  $('status').textContent = `Fuel ${Math.round(ship.fuel)}, hull ${Math.round(ship.hull)}, ${world.surveyed} of ${MISSION.planetsToChart} worlds charted, ${world.credits} credits.`;
}

function setHint(text, seconds = 4) {
  hint = text;
  hintUntil = performance.now() + seconds * 1000;
}

function showEnd() {
  const score = world.finalScore();
  bestScore = Math.max(bestScore, score.total);
  $('endTitle').textContent = world.won ? 'MISSION COMPLETE' : 'MISSION LOST';
  $('endReason').textContent = world.won
    ? 'All eight worlds charted, and the Kestrel is home. The Veil Sector is on the maps now — with your name on them.'
    : world.loseReason;
  const rows = [
    ['Worlds charted', `${world.surveyed} / ${MISSION.planetsToChart}`],
    ['Anomalies solved', `${world.anomaliesSolved} / 3`],
    ['Ore mined', `${Math.floor(world.mined)} units`],
    ['Credits earned', `${score.credits}`],
    ['Survey bonus', `${score.survey}`],
    ['Anomaly bonus', `${score.anomaly}`],
    ['Time bonus', `${score.timeBonus}`],
    ['Hull bonus', `${score.hullBonus}`],
  ];
  $('endTable').innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
  $('endScore').textContent = `FINAL SCORE — ${score.total}`;
  setScreen(world.won ? 'win' : 'over');
}

function handleEvents(ev) {
  if (ev & EVENT_SURVEYED) {
    sounds.discover();
    renderer.addParticles(world.ship.x, world.ship.y, 40, '#8fe08f', 160);
    if (world.surveyed === MISSION.planetsToChart) {
      setHint('All worlds charted — bring the charts home to Meridian Station!', 6);
    }
  }
  if (ev & EVENT_LANDED) sounds.dock();
  if (ev & EVENT_DOCKED) {
    sounds.dock();
    setHint('Docked at Meridian Station — refuelling, ore sold.', 4);
  }
  if (ev & EVENT_DEPARTED) setHint('Away! Mind your fuel.', 3);
  if (ev & EVENT_MINED) sounds.pickup();
  if (ev & EVENT_HIT) {
    sounds.hit();
    renderer.addParticles(world.ship.x, world.ship.y, 24, '#ff8a5c', 200);
  }
  if (ev & EVENT_ANOMALY) {
    sounds.discover();
    renderer.addParticles(world.ship.x, world.ship.y, 50, '#d9b8ff', 200);
  }
  if (ev & EVENT_PICKUP) sounds.pickup();
  if (ev & EVENT_SCANNED) sounds.scan();
  if (ev & EVENT_FUEL_LOW) setHint('⚠ Fuel low — head for Meridian Station or a depot world.', 5);
  if (ev & EVENT_REFUELED) setHint('Tanks full.', 3);
  if (ev & EVENT_WIN) {
    sounds.win();
    renderer.addParticles(world.ship.x, world.ship.y, 90, '#ffd166', 260);
    showEnd();
  }
  if (ev & EVENT_LOSE) {
    sounds.lose();
    renderer.addParticles(world.ship.x, world.ship.y, 70, '#e2593a', 260);
    showEnd();
  }
}

function launch() {
  sounds.ensure();
  world.reset();
  lastLogCount = 0;
  world.logLine('Kestrel away from Meridian Station. Eight worlds to chart — good hunting, pilot.');
  const next = world.nearestUnsurveyed();
  if (next) setHint(`First stop: ${next.name}. Press E to scan, F to land when close.`, 6);
  renderLog();
  setScreen('play');
}

function restart() {
  launch();
}

// ---- buttons and overlays ----
$('scanBtn').addEventListener('click', () => {
  sounds.ensure();
  if (screen === 'play') input.pressed.add('scan');
});
$('landBtn').addEventListener('click', () => {
  sounds.ensure();
  if (screen === 'play') input.pressed.add('land');
});
$('pauseBtn').addEventListener('click', () => {
  if (screen === 'play') { pausedFrom = 'play'; setScreen('paused'); }
  else if (screen === 'paused') setScreen('play');
});
$('soundBtn').addEventListener('click', () => {
  sounds.ensure();
  sounds.setMuted(!sounds.muted);
  $('soundBtn').textContent = sounds.muted ? '♪ Muted (M)' : '♪ Sound (M)';
});
$('helpBtn').addEventListener('click', () => {
  if (screen === 'play') { pausedFrom = 'play'; setScreen('help'); }
});
$('titleScreen').addEventListener('click', () => { if (screen === 'title') launch(); });
$('pauseScreen').addEventListener('click', () => { if (screen === 'paused') setScreen('play'); });
$('helpScreen').addEventListener('click', () => { if (screen === 'help') setScreen(pausedFrom); });
$('endScreen').addEventListener('click', () => { if (screen === 'over' || screen === 'win') restart(); });
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && screen === 'title') launch();
  if (e.code === 'KeyR' && (screen === 'over' || screen === 'win')) restart();
});

// ---- screenshot staging: ?shot=title|explore|planets|end ----
if (shotName) {
  const staged = stageShot(shotName, world);
  bestScore = staged.best;
  if (staged.screen === 'title') {
    world.logLine('Kestrel away from Meridian Station. Eight worlds to chart — good hunting, pilot.');
    setScreen('title');
  } else if (staged.screen === 'win' || staged.screen === 'over') {
    showEnd();
  } else {
    renderLog();
    setScreen('play');
  }
  // Freeze the staged frame: no live loop, just one painted frame.
  renderer.draw(world, { waypoint: null, hint: '' });
  updateHud();
} else {
  // ---- live game ----
  world.logLine('Kestrel away from Meridian Station. Eight worlds to chart — good hunting, pilot.');
  renderLog();
  setScreen('title');

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;

    if (input.wasPressed('pause') && (screen === 'play' || screen === 'paused')) {
      if (screen === 'play') { pausedFrom = 'play'; setScreen('paused'); }
      else setScreen('play');
    }
    if (input.wasPressed('help') && (screen === 'play' || screen === 'help')) {
      if (screen === 'play') { pausedFrom = 'play'; setScreen('help'); }
      else setScreen(pausedFrom);
    }
    if (input.wasPressed('mute')) {
      sounds.ensure();
      sounds.setMuted(!sounds.muted);
      $('soundBtn').textContent = sounds.muted ? '♪ Muted (M)' : '♪ Sound (M)';
    }
    if (input.wasPressed('confirm') && screen === 'title') launch();
    if (input.wasPressed('restart') && (screen === 'over' || screen === 'win')) restart();

    if (screen === 'play') {
      acc += dt;
      while (acc >= STEP) {
        acc -= STEP;
        const frameInput = input.frame((sx, sy) => renderer.screenToWorld(sx, sy, renderer.cam ?? renderer.cameraFor(world.ship)));
        const ev = world.step(STEP, frameInput);
        handleEvents(ev);
        if (world.ship.thrusting) {
          renderer.addParticles(
            world.ship.x - Math.cos(world.ship.angle) * 16,
            world.ship.y - Math.sin(world.ship.angle) * 16,
            1, '#ffb84d', 40,
          );
        }
        if (world.ship.mining && now - mineSoundAt > 300) {
          mineSoundAt = now;
          sounds.mine();
        }
        if (frameInput.turn !== 0 || frameInput.thrust || frameInput.brake) input.clearWaypoint();
        if (world.over) break;
      }
      sounds.setThrust(world.ship.thrusting ? 1 : 0);
      renderer.stepParticles(dt);
    } else {
      sounds.setThrust(0);
    }

    const liveHint = performance.now() < hintUntil ? hint : '';
    renderer.draw(world, { waypoint: input.waypoint, hint: liveHint });
    if (screen !== 'title') updateHud();
  }
  requestAnimationFrame(frame);
}
