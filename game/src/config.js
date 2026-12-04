// Tunables for STARFALL SURVEY: one place for every number the game balances on,
// so a tweak here retunes thrust, fuel, damage and scoring together.
export const WORLD = { width: 4200, height: 3000 };

export const SHIP = {
  radius: 14,
  thrust: 300,        // px/s^2 of acceleration while the engine burns
  turn: 3.6,          // rad/s of rotation
  maxSpeed: 340,      // px/s
  drag: 0.05,         // gentle space drag per second, keeps drift readable
  brake: 0.86,        // velocity kept per second while braking
};

export const RESOURCES = {
  fuelMax: 120,
  fuelThrustPerSec: 3.5,   // burning the engine is the fuel decision
  fuelScan: 3,             // one scan ping
  fuelMinePerSec: 1.5,     // running the mining beam
  hullMax: 100,
  orePerAsteroid: 12,      // ore a single asteroid yields before it is spent
  creditsPerOre: 6,        // what the station pays per unit of ore
  surveyCredits: 40,       // credits for charting a new world
  anomalyCredits: 150,     // credits for a solved anomaly
  canisterFuel: 30,        // fuel in a drifting canister
};

export const SCAN = {
  radius: 520,        // how far one ping reaches
  cooldownSec: 4,
};

export const HAZARDS = {
  stormDrainPerSec: 6,     // hull lost per second inside a solar storm
  hitDamagePerSpeed: 0.06, // hull lost per px/s of impact speed
  hitBounce: 0.55,         // velocity kept after bouncing off a rock
};

export const MISSION = {
  planetsToChart: 8,
  timeLimitSec: 900,       // 15 minutes on the mission clock
  timeBonusPerSec: 2,      // credits per unused second when the mission ends
  hullBonusPerPoint: 5,    // credits per hull point left at the end
};

export const VIEW = { width: 1280, height: 720 };
