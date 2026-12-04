// The Veil Sector: its planets, rocks, storms and stations, and the physics
// that moves the survey ship Kestrel through them. Pure simulation, no drawing:
// render.js paints whatever this file describes, and main.js reacts to the
// events step() returns.
import { WORLD, SHIP, RESOURCES, SCAN, HAZARDS, MISSION } from './config.js';
import { mulberry32, range, rangeInt, pick } from './random.js';

export const STEP = 1 / 60;

export const EVENT_NONE = 0;
export const EVENT_SURVEYED = 1 << 0;
export const EVENT_LANDED = 1 << 1;
export const EVENT_DOCKED = 1 << 2;
export const EVENT_DEPARTED = 1 << 3;
export const EVENT_MINED = 1 << 4;
export const EVENT_HIT = 1 << 5;
export const EVENT_ANOMALY = 1 << 6;
export const EVENT_PICKUP = 1 << 7;
export const EVENT_SCANNED = 1 << 8;
export const EVENT_STORM = 1 << 9;
export const EVENT_FUEL_LOW = 1 << 10;
export const EVENT_WIN = 1 << 11;
export const EVENT_LOSE = 1 << 12;
export const EVENT_REFUELED = 1 << 13;

// Eight original worlds, each with a colour, a size, a surface character and
// the flavour of what a survey crew finds there.
const PLANET_DEFS = [
  { name: 'Ember Prime', kind: 'Lava world', color: '#e2593a', glow: '#ff8a5c', radius: 74, ore: 46, text: 'Rivers of glass run between basalt plains. Old heat, no life — but the crust is thick with rare metals.' },
  { name: 'Tidewater', kind: 'Ocean world', color: '#2f7fc9', glow: '#6fc2ff', radius: 82, ore: 30, text: 'One endless sea under a pale sky. Sonar caught a reef of hollow stone singing back at the ping.' },
  { name: 'Dustfall', kind: 'Desert world', color: '#d9a45b', glow: '#f2cd8a', radius: 66, ore: 38, text: 'Dunes the colour of rusted copper. A buried relay, dead a century, still ticks once an hour.' },
  { name: 'Virelia', kind: 'Jungle world', color: '#4da34d', glow: '#8fe08f', radius: 78, ore: 34, text: 'Canopy from horizon to horizon, breathing in the dark. Spore-light drifts up at dusk like slow fireworks.' },
  { name: 'Glacier Reach', kind: 'Ice world', color: '#bfe3ea', glow: '#e8f7ff', radius: 70, ore: 42, text: 'Crevasses glow blue from inside. Under the ice, a black ocean moves — and something in it moves with it.' },
  { name: 'Cinder Hollow', kind: 'Ash world', color: '#8a7f8d', glow: '#c9b8cc', radius: 58, ore: 52, text: 'A world that burned and never cooled. The ash hides vein after vein of untouched ore.' },
  { name: 'Aurora Veil', kind: 'Gas giant', color: '#9a7fe0', glow: '#c9a8ff', radius: 96, ore: 24, text: 'Bands of violet storm wider than continents. The upper clouds rain crystals that chime as they fall.' },
  { name: 'Pale Meridian', kind: 'Ringed world', color: '#d8cfa8', glow: '#f5eec8', radius: 72, ore: 36, text: 'A thin bright ring, a quiet moon, and a plain of white stone carved by wind into impossible arches.' },
];

const ANOMALY_DEFS = [
  { name: 'Whisper Beacon', text: 'A beacon older than the sector charts, broadcasting a lullaby in prime numbers.' },
  { name: 'Derelict Ark', text: 'A hollowed ark-ship, crew long gone, seed vaults still warm and waiting.' },
  { name: 'Starlight Reef', text: 'A reef of frozen light. It hums when scanned, and the hum spells a star map.' },
];

const HOME = { x: 420, y: 1500, radius: 46 };

export class World {
  constructor(seed = 7) {
    this.seed = seed;
    this.reset();
  }

  reset() {
    const rng = mulberry32(this.seed);
    this.time = 0;
    this.events = [];
    this.log = [];
    this.surveyed = 0;
    this.credits = 0;
    this.ore = 0;
    this.data = 0;
    this.anomaliesSolved = 0;
    this.canistersTaken = 0;
    this.mined = 0;
    this.over = false;
    this.won = false;
    this.loseReason = '';
    this.scanCooldown = 0;
    this.scanPulse = null; // {x, y, r, max}
    this.lowFuelWarned = false;
    this.stormWarned = false;

    this.ship = {
      x: HOME.x + 140, y: HOME.y, vx: 0, vy: 0, angle: 0,
      fuel: RESOURCES.fuelMax, hull: RESOURCES.hullMax,
      docked: null, // planet or station object the ship rests on, else null
      surveyTimer: 0, thrusting: false, mining: null, invuln: 0,
    };

    // Planets on a loose ring around the sector, far enough apart to make
    // the route a decision and near enough that fuel is the constraint.
    // The ring is turned 22.5 degrees so no world sits on top of the home
    // station, which lies due west of the centre.
    this.planets = PLANET_DEFS.map((def, i) => {
      const angle = (i / PLANET_DEFS.length) * Math.PI * 2 - Math.PI / 2 + Math.PI / 8;
      const dist = range(rng, 950, 1350);
      const cx = WORLD.width / 2 + Math.cos(angle) * dist * 1.35;
      const cy = WORLD.height / 2 + Math.sin(angle) * dist * 0.95;
      const spots = [];
      for (let s = 0; s < 14; s += 1) {
        spots.push({ a: rng() * Math.PI * 2, d: rng() * 0.72, r: range(rng, 3, def.radius * 0.22), shade: rng() });
      }
      const bands = [];
      for (let b = 0; b < 4; b += 1) bands.push({ y: range(rng, -0.7, 0.7), h: range(rng, 4, 12), shade: rng() });
      return {
        ...def, x: Math.max(140, Math.min(WORLD.width - 140, cx)), y: Math.max(140, Math.min(WORLD.height - 140, cy)),
        surveyed: false, revealed: false, depot: i === 2 || i === 5, spots, bands,
        ring: def.name === 'Pale Meridian',
      };
    });

    this.station = { ...HOME, name: 'Meridian Station', kind: 'Home port' };

    // Asteroid belts: three loose clusters between the worlds.
    this.asteroids = [];
    this.beltCentres = [
      { x: 1500, y: 700 }, { x: 2900, y: 2100 }, { x: 2100, y: 1500 },
    ];
    for (const c of this.beltCentres) {
      const n = rangeInt(rng, 16, 20);
      for (let i = 0; i < n; i += 1) {
        const a = rng() * Math.PI * 2;
        const d = range(rng, 0, 420);
        const verts = [];
        const nv = rangeInt(rng, 7, 10);
        for (let v = 0; v < nv; v += 1) verts.push(range(rng, 0.7, 1.15));
        this.asteroids.push({
          x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d,
          r: range(rng, 12, 30), ore: RESOURCES.orePerAsteroid,
          verts, rot: rng() * Math.PI * 2, spin: range(rng, -0.3, 0.3),
          vx: range(rng, -6, 6), vy: range(rng, -6, 6),
        });
      }
    }

    // Solar storms: drifting hazard circles the pilot must route around.
    this.storms = [
      { x: 1300, y: 1900, r: 230, phase: rng() * 6 },
      { x: 3000, y: 900, r: 260, phase: rng() * 6 },
    ];

    // Three anomalies and three fuel canisters, scattered and hidden until scanned.
    this.anomalies = ANOMALY_DEFS.map((def) => ({
      ...def,
      x: range(rng, 500, WORLD.width - 500), y: range(rng, 400, WORLD.height - 400),
      solved: false, revealed: false, phase: rng() * 6,
    }));
    this.canisters = [];
    for (let i = 0; i < 3; i += 1) {
      this.canisters.push({ x: range(rng, 500, WORLD.width - 500), y: range(rng, 400, WORLD.height - 400), taken: false, phase: rng() * 6 });
    }

    // The background starfield: three parallax layers, fixed to the world.
    this.stars = [];
    for (let layer = 0; layer < 3; layer += 1) {
      const count = [340, 200, 100][layer];
      for (let i = 0; i < count; i += 1) {
        this.stars.push({
          x: rng() * WORLD.width, y: rng() * WORLD.height,
          layer, r: range(rng, 0.6, 1.6 + layer * 0.7),
          tw: rng() * Math.PI * 2, warm: rng() < 0.25,
        });
      }
    }
    // Soft nebula blobs for depth, painted behind everything.
    this.nebulae = [];
    const nebColors = ['#3b2a6b', '#173a5e', '#5e2a3a', '#1d4a3a'];
    for (let i = 0; i < 9; i += 1) {
      this.nebulae.push({
        x: rng() * WORLD.width, y: rng() * WORLD.height,
        r: range(rng, 260, 520), color: pick(rng, nebColors),
      });
    }
  }

  /** Distance from the ship to a point. */
  distTo(x, y) {
    const dx = this.ship.x - x;
    const dy = this.ship.y - y;
    return Math.hypot(dx, dy);
  }

  /** Nearest unsurveyed planet, for the autopilot and the HUD hint. */
  nearestUnsurveyed() {
    let best = null;
    let bestD = Infinity;
    for (const p of this.planets) {
      if (p.surveyed) continue;
      const d = this.distTo(p.x, p.y) - p.radius;
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  logLine(text) {
    const last = this.log[this.log.length - 1];
    if (last && last.text === text) return; // never spam the same line twice in a row
    this.log.push({ t: this.time, text });
    if (this.log.length > 60) this.log.shift();
  }

  /** One fixed step. `input` is {thrust, turn, brake, scan, land, mine, waypoint}. Returns event flags. */
  step(dt, input) {
    let ev = EVENT_NONE;
    if (this.over) return ev;
    this.time += dt;
    if (this.scanCooldown > 0) this.scanCooldown -= dt;
    if (this.ship.invuln > 0) this.ship.invuln -= dt;
    if (this.scanPulse) {
      this.scanPulse.r += dt * 900;
      if (this.scanPulse.r >= this.scanPulse.max) this.scanPulse = null;
    }
    const ship = this.ship;

    // ---- docked: survey, refuel, sell ore, wait for departure ----
    if (ship.docked) {
      const dock = ship.docked;
      ship.x = dock.x + Math.cos(dock.restAngle ?? 0) * (dock.radius + SHIP.radius + 6);
      ship.y = dock.y + Math.sin(dock.restAngle ?? 0) * (dock.radius + SHIP.radius + 6);
      ship.vx = 0; ship.vy = 0;
      if (dock === this.station) {
        if (ship.fuel < RESOURCES.fuelMax) {
          ship.fuel = Math.min(RESOURCES.fuelMax, ship.fuel + dt * 40);
          if (ship.fuel >= RESOURCES.fuelMax) ev |= EVENT_REFUELED;
        }
        if (this.ore > 0) {
          const paid = this.ore * RESOURCES.creditsPerOre;
          this.credits += paid;
          this.logLine(`Sold ${this.ore} ore at Meridian Station for ${paid} credits.`);
          this.ore = 0;
        }
        if (this.surveyed === MISSION.planetsToChart) {
          this.over = true; this.won = true;
          ev |= EVENT_WIN | EVENT_DOCKED;
          return ev;
        }
      } else if (dock.depot && ship.fuel < RESOURCES.fuelMax) {
        ship.fuel = Math.min(RESOURCES.fuelMax, ship.fuel + dt * 30);
        if (ship.fuel >= RESOURCES.fuelMax) ev |= EVENT_REFUELED;
      }
      if (dock.surveyed === false && dock !== this.station) {
        ship.surveyTimer += dt;
        if (ship.surveyTimer >= 1.5) {
          dock.surveyed = true;
          this.surveyed += 1;
          this.data += 1;
          const bonus = RESOURCES.surveyCredits + dock.ore;
          this.credits += bonus;
          ev |= EVENT_SURVEYED;
          this.logLine(`Charted ${dock.name} (${dock.kind}) — +${bonus} credits. ${dock.text}`);
        }
      }
      if (input.land) {
        ship.docked = null;
        ship.surveyTimer = 0;
        ev |= EVENT_DEPARTED;
      }
      return ev;
    }

    // ---- steering ----
    ship.angle += input.turn * SHIP.turn * dt;
    if (input.waypoint) {
      const dx = input.waypoint.x - ship.x;
      const dy = input.waypoint.y - ship.y;
      const want = Math.atan2(dy, dx);
      let diff = want - ship.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const maxTurn = SHIP.turn * dt;
      ship.angle += Math.max(-maxTurn, Math.min(maxTurn, diff));
    }
    ship.thrusting = false;
    if (input.thrust && ship.fuel > 0) {
      ship.vx += Math.cos(ship.angle) * SHIP.thrust * dt;
      ship.vy += Math.sin(ship.angle) * SHIP.thrust * dt;
      ship.fuel = Math.max(0, ship.fuel - RESOURCES.fuelThrustPerSec * dt);
      ship.thrusting = true;
    }
    if (input.brake) {
      ship.vx *= Math.pow(SHIP.brake, dt * 60);
      ship.vy *= Math.pow(SHIP.brake, dt * 60);
    }
    // Drag and speed cap.
    ship.vx *= Math.pow(1 - SHIP.drag * 0.1, dt * 60);
    ship.vy *= Math.pow(1 - SHIP.drag * 0.1, dt * 60);
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > SHIP.maxSpeed) {
      ship.vx = (ship.vx / speed) * SHIP.maxSpeed;
      ship.vy = (ship.vy / speed) * SHIP.maxSpeed;
    }
    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;
    ship.x = Math.max(40, Math.min(WORLD.width - 40, ship.x));
    ship.y = Math.max(40, Math.min(WORLD.height - 40, ship.y));

    // ---- scan ping ----
    if (input.scan && this.scanCooldown <= 0 && ship.fuel >= RESOURCES.fuelScan) {
      ship.fuel -= RESOURCES.fuelScan;
      this.scanCooldown = SCAN.cooldownSec;
      this.scanPulse = { x: ship.x, y: ship.y, r: 20, max: SCAN.radius };
      ev |= EVENT_SCANNED;
      let found = 0;
      for (const p of this.planets) {
        if (!p.revealed && this.distTo(p.x, p.y) < SCAN.radius + p.radius) { p.revealed = true; found += 1; }
      }
      for (const a of this.anomalies) {
        if (!a.revealed && this.distTo(a.x, a.y) < SCAN.radius) { a.revealed = true; found += 1; }
      }
      for (const c of this.canisters) {
        if (!c.taken && this.distTo(c.x, c.y) < SCAN.radius) found += 1;
      }
      if (found > 0) this.logLine(`Scan ping returned ${found} contact${found > 1 ? 's' : ''} in range.`);
    }

    // ---- planet / station contact: gentle touch docks, hard hit hurts ----
    const bodies = [this.station, ...this.planets];
    for (const b of bodies) {
      const d = this.distTo(b.x, b.y);
      if (d < b.radius + SHIP.radius + 2) {
        const sp = Math.hypot(ship.vx, ship.vy);
        if (sp < 130 || input.land) {
          ship.docked = b;
          b.restAngle = Math.atan2(ship.y - b.y, ship.x - b.x);
          ship.angle = b.restAngle;
          ev |= b === this.station ? EVENT_DOCKED : EVENT_LANDED;
          if (b === this.station) this.logLine('Docked at Meridian Station. Fuel topped up, ore sold.');
          else if (!b.surveyed) this.logLine(`Touchdown on ${b.name}. Survey array deploying…`);
          else this.logLine(`Landed on ${b.name} again.${b.depot ? ' Depot refuelling.' : ''}`);
        } else {
          // A hard hit hurts — but never twice in the same moment: after a
          // hit the ship is briefly invulnerable, so one rock cannot pin it
          // against a planet or the sector edge and chew the hull to zero.
          const dmg = Math.max(2, sp * HAZARDS.hitDamagePerSpeed);
          if (ship.invuln <= 0) {
            ship.hull -= dmg;
            ship.invuln = 0.6;
            ev |= EVENT_HIT;
            this.logLine(`Hull scrape on ${b.name} — ${dmg.toFixed(0)} damage. Come in slower.`);
          }
          const nx = (ship.x - b.x) / d;
          const ny = (ship.y - b.y) / d;
          const vn = ship.vx * nx + ship.vy * ny;
          ship.vx -= 2 * vn * nx * 0.9;
          ship.vy -= 2 * vn * ny * 0.9;
          ship.x = b.x + nx * (b.radius + SHIP.radius + 3);
          ship.y = b.y + ny * (b.radius + SHIP.radius + 3);
        }
        break;
      }
    }

    // ---- asteroids: bounce, damage, mine ----
    ship.mining = null;
    for (const a of this.asteroids) {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.rot += a.spin * dt;
      if (a.x < 30 || a.x > WORLD.width - 30) a.vx *= -1;
      if (a.y < 30 || a.y > WORLD.height - 30) a.vy *= -1;
      const d = this.distTo(a.x, a.y);
      if (d < a.r + SHIP.radius) {
        const sp = Math.hypot(ship.vx, ship.vy);
        const dmg = Math.max(1, sp * HAZARDS.hitDamagePerSpeed);
        if (ship.invuln <= 0) {
          ship.hull -= dmg;
          ship.invuln = 0.6;
          ev |= EVENT_HIT;
          this.logLine(`Struck an asteroid — ${dmg.toFixed(0)} hull damage.`);
        }
        const nx = (ship.x - a.x) / d;
        const ny = (ship.y - a.y) / d;
        const vn = ship.vx * nx + ship.vy * ny;
        ship.vx -= (1 + HAZARDS.hitBounce) * vn * nx;
        ship.vy -= (1 + HAZARDS.hitBounce) * vn * ny;
        ship.x = a.x + nx * (a.r + SHIP.radius + 2);
        ship.y = a.y + ny * (a.r + SHIP.radius + 2);
      } else if (input.mine && d < a.r + 130 && a.ore > 0 && ship.fuel > 0) {
        ship.mining = a;
        const take = Math.min(a.ore, RESOURCES.orePerAsteroid * dt * 0.5);
        a.ore -= take;
        this.ore += take;
        this.mined += take;
        ship.fuel = Math.max(0, ship.fuel - RESOURCES.fuelMinePerSec * dt);
        if (a.ore <= 0) {
          ev |= EVENT_MINED;
          this.logLine(`Asteroid mined out — ${RESOURCES.orePerAsteroid} ore in the hold.`);
        }
      }
    }

    // ---- anomalies: scan close to solve ----
    for (const a of this.anomalies) {
      if (!a.solved && this.distTo(a.x, a.y) < 120) {
        a.solved = true;
        this.anomaliesSolved += 1;
        this.credits += RESOURCES.anomalyCredits;
        ev |= EVENT_ANOMALY;
        this.logLine(`${a.name} solved — +${RESOURCES.anomalyCredits} credits. ${a.text}`);
      }
    }

    // ---- fuel canisters ----
    for (const c of this.canisters) {
      if (!c.taken && this.distTo(c.x, c.y) < 40) {
        c.taken = true;
        ship.fuel = Math.min(RESOURCES.fuelMax, ship.fuel + RESOURCES.canisterFuel);
        this.canistersTaken += 1;
        ev |= EVENT_PICKUP;
        this.logLine(`Picked up a drifting fuel canister — +${RESOURCES.canisterFuel} fuel.`);
      }
    }

    // ---- solar storms ----
    let inStorm = false;
    for (const s of this.storms) {
      if (this.distTo(s.x, s.y) < s.r) {
        inStorm = true;
        ship.hull -= HAZARDS.stormDrainPerSec * dt;
        if (!this.stormWarned) {
          this.stormWarned = true;
          this.logLine('Warning: solar storm — hull taking radiation damage. Get clear.');
        }
        ev |= EVENT_STORM;
      }
    }
    if (!inStorm) this.stormWarned = false;

    // ---- fuel and hull warnings / endings ----
    if (ship.fuel < 20 && !this.lowFuelWarned) {
      this.lowFuelWarned = true;
      ev |= EVENT_FUEL_LOW;
      this.logLine('Fuel low. Meridian Station and the depot worlds (Dustfall, Cinder Hollow) refuel.');
    }
    if (ship.fuel >= 25) this.lowFuelWarned = false;
    if (ship.hull <= 0) {
      ship.hull = 0;
      this.over = true;
      this.won = false;
      this.loseReason = 'The Kestrel broke apart. Hull at zero.';
      ev |= EVENT_LOSE;
    } else if (ship.fuel <= 0 && speed < 5 && !ship.docked) {
      this.over = true;
      this.won = false;
      this.loseReason = 'Out of fuel, adrift in the dark. The rescue beacon is already lit.';
      ev |= EVENT_LOSE;
    }
    if (this.time >= MISSION.timeLimitSec && !this.over) {
      this.over = true;
      this.won = false;
      this.loseReason = 'Mission clock ran out before the sector was charted.';
      ev |= EVENT_LOSE;
    }
    return ev;
  }

  /** Final score once the mission ends (win or lose). */
  finalScore() {
    const timeLeft = Math.max(0, MISSION.timeLimitSec - this.time);
    const timeBonus = this.won ? Math.round(timeLeft * MISSION.timeBonusPerSec) : 0;
    const hullBonus = this.won ? Math.round(this.ship.hull * MISSION.hullBonusPerPoint) : 0;
    const survey = this.surveyed * 250;
    const anomaly = this.anomaliesSolved * 150;
    return {
      credits: this.credits,
      survey, anomaly, timeBonus, hullBonus,
      total: this.credits + survey + anomaly + timeBonus + hullBonus,
    };
  }
}
