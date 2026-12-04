// Screenshot scenes behind ?shot=title|explore|planets|end. Each one plays the
// real rules forward from a fresh world, steered by an autopilot that flies
// a sweep of the sector, lands, surveys, refuels at a depot or the station
// when the tanks run low, and comes home — so every frame is what a short
// game really looks like, and the same seed always gives the same frame.
import { STEP, EVENT_WIN, EVENT_LOSE } from './world.js';
import { MISSION, WORLD } from './config.js';

const SAMPLE = STEP;
const TITLE_SECONDS = 6;
const EXPLORE_SECONDS = 60;
const PLANETS_SECONDS = 300;
const PLANETS_TARGET = 4;
const END_LIMIT_SECONDS = 920; // past the 900 s mission clock, so a timeout loss lands inside the loop

/** Shortest distance from point (px, py) to the segment (x1,y1)-(x2,y2). */
function distToSegment(x1, y1, x2, y2, px, py) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** A point kept inside the sector with room to spare — well clear of the
 * edges, where drifting rocks pile up and a ship can get pinned. */
function clampPoint(x, y) {
  return {
    x: Math.max(220, Math.min(WORLD.width - 220, x)),
    y: Math.max(220, Math.min(WORLD.height - 220, y)),
  };
}

/** Next world on a sweep around the sector: the unsurveyed planet with the
 * smallest angular advance past the arc already charted, starting from the
 * station due west of the centre. A sweep flies a far shorter route than
 * hopping to whatever is nearest, and the tanks notice the difference. */
function sweepTarget(world) {
  const cx = 2100;
  const cy = 1500;
  const angleOf = (p) => Math.atan2(p.y - cy, p.x - cx);
  let progress = Math.PI; // the station's bearing from the centre
  for (const p of world.planets) {
    if (!p.surveyed) continue;
    const adv = (angleOf(p) - Math.PI + Math.PI * 4) % (Math.PI * 2);
    const prog = (progress - Math.PI + Math.PI * 4) % (Math.PI * 2);
    if (adv > prog) progress = angleOf(p);
  }
  let best = null;
  let bestAdv = Infinity;
  for (const p of world.planets) {
    if (p.surveyed) continue;
    const adv = (angleOf(p) - progress + Math.PI * 4) % (Math.PI * 2);
    if (adv < bestAdv) { bestAdv = adv; best = p; }
  }
  return best;
}

/**
 * Steer toward `target` and return this step's input. Exported for testing.
 * Three phases, in order: clear the body just left (fly radially away from
 * it until well clear, so the ship never drives back into the world it
 * just surveyed), then cruise toward the target, detouring around belts,
 * storms and worlds that are not the target, then land when close and slow.
 */
export function autopilot(world) {
  const ship = world.ship;
  const input = { thrust: false, turn: 0, brake: false, scan: false, land: false, mine: false, waypoint: null };
  const auto = world._auto ?? (world._auto = { detour: null, departed: null, prevDocked: null });

  // A departure is the step the ship stops being docked: remember the body
  // it just left, so the clearing phase below can fly away from it.
  if (auto.prevDocked && !ship.docked) auto.departed = auto.prevDocked;
  auto.prevDocked = ship.docked;

  if (ship.docked) {
    // Leave only once the stop has done its job: a survey finished on a
    // world (and the tanks full on a depot world), or the tanks full at home.
    // Leaving early would strand the survey half done.
    const dock = ship.docked;
    const done = dock === world.station
      ? ship.fuel >= 99
      : dock.surveyed && (dock.depot ? ship.fuel >= 99 : true);
    if (done) input.land = true;
    return input;
  }

  let target = null;
  let refuelling = false;
  if (ship.fuel < 55) {
    // Route to the nearest refuel: home port or a depot world.
    const stops = [world.station, ...world.planets.filter((p) => p.depot)];
    let bestD = Infinity;
    for (const s of stops) {
      const d = world.distTo(s.x, s.y) - s.radius;
      if (d < bestD) { bestD = d; target = s; }
    }
    refuelling = true;
  } else if (world.surveyed < MISSION.planetsToChart) {
    target = sweepTarget(world);
  } else {
    target = world.station;
  }
  if (!target) return input;
  auto.targetName = target.name ?? 'station';
  auto.refuelling = refuelling;

  let nearestBody = null;
  let nearestD = Infinity;
  for (const b of [world.station, ...world.planets]) {
    const d = world.distTo(b.x, b.y) - b.radius;
    if (d < nearestD) { nearestD = d; nearestBody = b; }
  }

  let steer = { x: target.x, y: target.y };
  let detouring = false;

  // Phase 1 — clear the departed body. A detour point beyond it would make
  // the ship drive straight back into the world it just left, docking
  // again and again while it creeps around the edge. So first fly radially
  // away from it until well clear of its surface, rotating the escape
  // direction if another world lies in the way.
  if (auto.departed) {
    const d = world.distTo(auto.departed.x, auto.departed.y);
    if (d > auto.departed.radius + 160) auto.departed = null;
  }
  if (auto.departed) {
    let away = Math.atan2(ship.y - auto.departed.y, ship.x - auto.departed.x);
    const bodies = [world.station, ...world.planets];
    const blocked = (ang) => {
      const px = ship.x + Math.cos(ang) * 240;
      const py = ship.y + Math.sin(ang) * 240;
      return bodies.some((b) => b !== auto.departed && Math.hypot(px - b.x, py - b.y) < b.radius + 120);
    };
    if (blocked(away)) {
      const a1 = away + Math.PI / 2;
      const a2 = away - Math.PI / 2;
      if (!blocked(a1)) away = a1;
      else if (!blocked(a2)) away = a2;
    }
    steer = clampPoint(ship.x + Math.cos(away) * 240, ship.y + Math.sin(away) * 240);
    detouring = true;
  } else {
    // Phase 2 — cruise, detouring around the asteroid belts, the solar
    // storms and every world that is not the target. A detour point is
    // picked on the side that makes the shorter total run, frozen once
    // picked, and only dropped when the ship reaches it or the direct run
    // is clear again. A point that slides every step makes the ship weave
    // and burn fuel going nowhere, and a point whose own approach crosses
    // a hazard is never picked.
    const hazards = [
      ...world.beltCentres.map((c) => ({ x: c.x, y: c.y, near: 620, far: 680 })),
      ...world.storms.map((s) => ({ x: s.x, y: s.y, near: s.r + 110, far: s.r + 170 })),
      ...[world.station, ...world.planets]
        .filter((b) => b !== target)
        .map((b) => ({ x: b.x, y: b.y, near: b.radius + 90, far: b.radius + 150 })),
    ];
    const pathClear = (fromX, fromY, toX, toY) => {
      for (const h of hazards) {
        if (distToSegment(fromX, fromY, toX, toY, h.x, h.y) < h.near) return false;
      }
      return true;
    };
    // Escape first: inside a hazard's keep-out circle the detour points sit
    // on the circle around it and the ship creeps along that edge instead of
    // getting out, so fly radially away from the centre until clear, then
    // navigate normally. A detour picked from inside never makes progress.
    const inside = hazards.find((h) => Math.hypot(ship.x - h.x, ship.y - h.y) < h.near);
    if (inside) {
      const away = Math.atan2(ship.y - inside.y, ship.x - inside.x);
      steer = clampPoint(ship.x + Math.cos(away) * 300, ship.y + Math.sin(away) * 300);
      detouring = true;
      auto.detour = null;
    } else {
    const detour = auto.detour;
    if (detour) {
      const dPoint = Math.hypot(ship.x - detour.px, ship.y - detour.py);
      const seg = distToSegment(ship.x, ship.y, target.x, target.y, detour.hx, detour.hy);
      if (detour.target !== target || dPoint < 150 || seg > detour.near + 200) auto.detour = null;
    }
    if (!auto.detour) {
      for (const c of hazards) {
        const seg = distToSegment(ship.x, ship.y, target.x, target.y, c.x, c.y);
        if (seg < c.near) {
          const dx = target.x - ship.x;
          const dy = target.y - ship.y;
          const len = Math.hypot(dx, dy) || 1;
          const px = -dy / len;
          const py = dx / len;
          const c1 = clampPoint(c.x + px * c.far, c.y + py * c.far);
          const c2 = clampPoint(c.x - px * c.far, c.y - py * c.far);
          const d1 = Math.hypot(c1.x - ship.x, c1.y - ship.y) + Math.hypot(target.x - c1.x, target.y - c1.y);
          const d2 = Math.hypot(c2.x - ship.x, c2.y - ship.y) + Math.hypot(target.x - c2.x, target.y - c2.y);
          // Prefer the shorter run whose own approach does not cross a hazard.
          const clear1 = pathClear(ship.x, ship.y, c1.x, c1.y);
          const clear2 = pathClear(ship.x, ship.y, c2.x, c2.y);
          // The side is remembered per hazard and target: the detour point
          // is recomputed from the ship's current position, so without this
          // the two sides tie and the pick flips every step — the ship then
          // slides along the hazard's edge and burns its tanks going
          // nowhere. A remembered side always rounds the same way.
          const sideKey = `${c.x},${c.y}|${target.name ?? 'station'}`;
          let point;
          if (auto.sideKey === sideKey) {
            point = auto.side > 0 ? c1 : c2;
          } else {
            point = (clear1 && !clear2) || (clear1 && clear2 && d1 <= d2) || (!clear1 && !clear2 && d1 <= d2) ? c1 : c2;
            auto.sideKey = sideKey;
            auto.side = point === c1 ? 1 : -1;
          }
          auto.detour = { target, hx: c.x, hy: c.y, near: c.near, far: c.far, px: point.x, py: point.y };
          break;
        }
      }
    }
    if (auto.detour) {
      steer = { x: auto.detour.px, y: auto.detour.py };
      detouring = true;
    }
    }
  }
  auto.steer = { x: Math.round(steer.x), y: Math.round(steer.y) };
  auto.detouring = detouring;

  const dx = steer.x - ship.x;
  const dy = steer.y - ship.y;
  const want = Math.atan2(dy, dx);
  const distTarget = world.distTo(target.x, target.y);
  const distSteer = Math.hypot(dx, dy);
  let diff = want - ship.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  input.turn = Math.abs(diff) < 0.05 ? 0 : Math.sign(diff);
  const speed = Math.hypot(ship.vx, ship.vy);
  const stopDist = target.radius + 90;
  // Cruise at a survivable speed: a full-speed rock strike costs ~13 hull.
  // On a refuel run, cruise slower still — the tanks are the priority.
  const cruise = speed < (refuelling ? 130 : 200);
  // Brake for the target on final approach, and for a detour point before
  // overshooting it: a ship that blows past its waypoint keeps its speed
  // in the wrong direction and pays for it in fuel.
  if ((distTarget < stopDist && speed > 70) || (detouring && distSteer < 180 && speed > 90)) {
    input.brake = true;
  } else if (Math.abs(diff) < 0.35 && distTarget > stopDist * 0.6 && cruise) {
    input.thrust = true;
  }
  // Phase 3 — land only on the world we are aiming at: after departing a
  // depot the ship is still inside its reach, and pressing land there
  // re-docks at once.
  if (nearestBody === target && distTarget < target.radius + 60 && speed < 170) input.land = true;
  // Ping the scanner now and then so contacts show up on the map — never on
  // a refuel run, where every unit of fuel is spoken for, and never while
  // sitting still, where a ping buys nothing.
  if (!refuelling && speed > 30 && world.scanCooldown <= 0 && distTarget < 700) input.scan = true;
  return input;
}

/**
 * Set `world` to the named scene and return the screen to draw over it.
 * title: a few seconds of drift beside the station, title screen on top.
 * explore: mid-flight after some surveying, still hunting.
 * planets: four worlds charted, en route to the fifth.
 * end: the whole sector charted, docked home — mission complete.
 */
export function stageShot(name, world) {
  world.reset();
  world._auto = undefined; // fresh autopilot state for the staged run
  if (name !== 'explore' && name !== 'planets' && name !== 'end') {
    for (let i = 0; i < TITLE_SECONDS / SAMPLE; i += 1) {
      world.step(SAMPLE, { thrust: false, turn: 0, brake: false, scan: false, land: false, mine: false, waypoint: null });
    }
    return { screen: 'title', best: 0 };
  }
  const limit = name === 'end' ? END_LIMIT_SECONDS : name === 'planets' ? PLANETS_SECONDS : EXPLORE_SECONDS;
  const targetSurveyed = name === 'planets' ? PLANETS_TARGET : MISSION.planetsToChart;
  for (let i = 0; i < limit / SAMPLE; i += 1) {
    const ev = world.step(SAMPLE, autopilot(world));
    if (ev & EVENT_WIN) return { screen: 'win', best: world.finalScore().total };
    if (ev & EVENT_LOSE) return { screen: 'over', best: world.finalScore().total };
    if (name === 'planets' && world.surveyed >= PLANETS_TARGET && !world.ship.docked) {
      return { screen: 'play', best: world.finalScore().total };
    }
    if (name === 'explore' && world.surveyed >= 2 && !world.ship.docked) {
      return { screen: 'play', best: world.finalScore().total };
    }
  }
  return { screen: world.over ? (world.won ? 'win' : 'over') : 'play', best: world.finalScore().total };
}
