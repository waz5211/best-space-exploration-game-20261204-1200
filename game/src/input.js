// Keyboard and mouse, read fresh every frame. Keys held down are `held`;
// keys pressed since the last frame are `pressed` (consumed by main.js),
// so landing, scanning and pausing never fire twice from one keypress.
const KEYMAP = {
  ArrowUp: 'thrust', KeyW: 'thrust',
  ArrowLeft: 'turnLeft', KeyA: 'turnLeft',
  ArrowRight: 'turnRight', KeyD: 'turnRight',
  ArrowDown: 'brake', KeyS: 'brake',
  KeyE: 'scan', Space: 'mine',
  KeyF: 'land', KeyP: 'pause', KeyH: 'help', KeyM: 'mute',
  Enter: 'confirm', KeyR: 'restart', Escape: 'pause',
};

export class Input {
  constructor(canvas) {
    this.held = new Set();
    this.pressed = new Set();
    this.mouse = { x: 0, y: 0, clicked: false, down: false };
    this.waypoint = null; // world-space point the ship steers toward, or null
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      const action = KEYMAP[e.code];
      if (!action) return;
      if (action === 'scan' || action === 'mine') e.preventDefault();
      if (!e.repeat) this.pressed.add(action);
      this.held.add(action);
    });
    window.addEventListener('keyup', (e) => {
      const action = KEYMAP[e.code];
      if (action) this.held.delete(action);
    });
    window.addEventListener('blur', () => {
      this.held.clear();
    });

    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left;
      this.mouse.y = e.clientY - r.top;
    });
    canvas.addEventListener('mousedown', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left;
      this.mouse.y = e.clientY - r.top;
      this.mouse.down = true;
      this.mouse.clicked = true;
    });
    window.addEventListener('mouseup', () => { this.mouse.down = false; });
  }

  /** Snapshot for this frame's world step. `toWorld` maps screen px to world px. */
  frame(toWorld) {
    const turn = (this.held.has('turnLeft') ? -1 : 0) + (this.held.has('turnRight') ? 1 : 0);
    let waypoint = null;
    if (this.mouse.clicked && toWorld) {
      waypoint = toWorld(this.mouse.x, this.mouse.y);
      this.waypoint = waypoint;
    }
    const out = {
      thrust: this.held.has('thrust'),
      turn,
      brake: this.held.has('brake'),
      scan: this.pressed.has('scan'),
      mine: this.held.has('mine'),
      land: this.pressed.has('land'),
      waypoint: this.waypoint,
    };
    this.pressed.clear();
    this.mouse.clicked = false;
    return out;
  }

  /** Was `action` pressed since the last frame? Consumes it. */
  wasPressed(action) {
    const hit = this.pressed.has(action);
    if (hit) this.pressed.delete(action);
    return hit;
  }

  /** Clear any pending presses (used when switching screens). */
  clearPresses() {
    this.pressed.clear();
    this.mouse.clicked = false;
  }

  /** Clear the mouse waypoint (arrived, or the player took manual control). */
  clearWaypoint() {
    this.waypoint = null;
  }
}
