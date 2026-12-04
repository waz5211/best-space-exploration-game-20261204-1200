// Everything the eye sees: the starfield, the nebulae, the eight worlds, the
// station, the rocks, the storms, the Kestrel herself, and the minimap.
// No game logic lives here — render.js only paints what world.js describes.
import { WORLD, SHIP, VIEW } from './config.js';

const TAU = Math.PI * 2;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.particles = [];
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.dpr = dpr;
    this.viewW = w;
    this.viewH = h;
  }

  /** Camera: follows the ship, clamped so the view never leaves the sector. */
  cameraFor(ship) {
    const cx = Math.max(this.viewW / 2, Math.min(WORLD.width - this.viewW / 2, ship.x));
    const cy = Math.max(this.viewH / 2, Math.min(WORLD.height - this.viewH / 2, ship.y));
    return { x: cx - this.viewW / 2, y: cy - this.viewH / 2 };
  }

  /** Map a screen point to world coordinates (for mouse waypoints). */
  screenToWorld(sx, sy, cam) {
    return { x: sx + cam.x, y: sy + cam.y };
  }

  addParticles(x, y, n, color, speed = 120) {
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * TAU;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: 0.5 + Math.random() * 0.5, max: 1, color, r: 1 + Math.random() * 2,
      });
    }
  }

  stepParticles(dt) {
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  draw(world, ui) {
    const ctx = this.ctx;
    const { ship } = world;
    const cam = this.cameraFor(ship);
    this.cam = cam;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // Deep space.
    const bg = ctx.createLinearGradient(0, 0, 0, this.viewH);
    bg.addColorStop(0, '#05070f');
    bg.addColorStop(0.5, '#0a0d1d');
    bg.addColorStop(1, '#04060c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    ctx.save();
    ctx.translate(-cam.x, -cam.y);

    this.drawNebulae(ctx, world, cam);
    this.drawStars(ctx, world, cam);
    this.drawStorms(ctx, world);
    this.drawPlanets(ctx, world);
    this.drawStation(ctx, world);
    this.drawAnomalies(ctx, world);
    this.drawCanisters(ctx, world);
    this.drawAsteroids(ctx, world);
    if (world.scanPulse) this.drawScanPulse(ctx, world);
    this.drawWaypoint(ctx, ui);
    this.drawShip(ctx, world);
    this.drawParticles(ctx);
    ctx.restore();

    this.drawMinimap(ctx, world, cam);
    if (ui.hint) this.drawHint(ctx, ui.hint);
  }

  drawNebulae(ctx, world) {
    for (const n of world.nebulae) {
      const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
      g.addColorStop(0, `${n.color}55`);
      g.addColorStop(1, `${n.color}00`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, TAU);
      ctx.fill();
    }
  }

  drawStars(ctx, world, cam) {
    for (const s of world.stars) {
      // Parallax: far layers move slower than the camera, wrapped so the
      // field stays uniform wherever the camera sits.
      const par = [0.25, 0.5, 0.8][s.layer];
      const spanX = this.viewW + 40;
      const spanY = this.viewH + 40;
      const sx = (((par * (s.x - cam.x)) % spanX) + spanX) % spanX - 20;
      const sy = (((par * (s.y - cam.y)) % spanY) + spanY) % spanY - 20;
      const tw = 0.55 + 0.45 * Math.sin(world.time * 1.5 + s.tw);
      ctx.globalAlpha = tw;
      ctx.fillStyle = s.warm ? '#ffe6b8' : '#dfe9ff';
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawStorms(ctx, world) {
    for (const s of world.storms) {
      const pulse = 0.5 + 0.5 * Math.sin(world.time * 2 + s.phase);
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
      g.addColorStop(0, `rgba(255, 90, 40, ${0.10 + 0.08 * pulse})`);
      g.addColorStop(0.8, `rgba(255, 90, 40, ${0.05 + 0.04 * pulse})`);
      g.addColorStop(1, 'rgba(255, 90, 40, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 140, 80, ${0.35 + 0.25 * pulse})`;
      ctx.setLineDash([10, 14]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  drawPlanets(ctx, world) {
    for (const p of world.planets) {
      // Atmosphere glow.
      const glow = ctx.createRadialGradient(p.x, p.y, p.radius * 0.8, p.x, p.y, p.radius * 1.5);
      glow.addColorStop(0, `${p.glow}33`);
      glow.addColorStop(1, `${p.glow}00`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 1.5, 0, TAU);
      ctx.fill();
      // Body.
      const body = ctx.createRadialGradient(
        p.x - p.radius * 0.35, p.y - p.radius * 0.35, p.radius * 0.1, p.x, p.y, p.radius,
      );
      body.addColorStop(0, p.glow);
      body.addColorStop(0.55, p.color);
      body.addColorStop(1, '#0a0a14');
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, TAU);
      ctx.fill();
      // Surface spots and bands, clipped to the disc.
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, TAU);
      ctx.clip();
      for (const b of p.bands) {
        ctx.fillStyle = b.shade < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.10)';
        ctx.fillRect(p.x - p.radius, p.y + b.y * p.radius - b.h / 2, p.radius * 2, b.h);
      }
      for (const s of p.spots) {
        const sx = p.x + Math.cos(s.a) * s.d * p.radius;
        const sy = p.y + Math.sin(s.a) * s.d * p.radius;
        ctx.fillStyle = s.shade < 0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.12)';
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, TAU);
        ctx.fill();
      }
      // Night side.
      const night = ctx.createLinearGradient(p.x - p.radius, p.y - p.radius, p.x + p.radius, p.y + p.radius);
      night.addColorStop(0, 'rgba(0,0,0,0)');
      night.addColorStop(1, 'rgba(0,0,10,0.45)');
      ctx.fillStyle = night;
      ctx.fillRect(p.x - p.radius, p.y - p.radius, p.radius * 2, p.radius * 2);
      ctx.restore();
      // Ring for the ringed world.
      if (p.ring) {
        ctx.strokeStyle = 'rgba(245, 238, 200, 0.55)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.radius * 1.55, p.radius * 0.42, -0.35, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(245, 238, 200, 0.25)';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.radius * 1.7, p.radius * 0.5, -0.35, 0, TAU);
        ctx.stroke();
      }
      // Labels: revealed worlds name themselves; the rest stay mysterious.
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      if (p.revealed || p.surveyed) {
        ctx.fillStyle = p.surveyed ? '#8fe08f' : '#e8ecff';
        const mark = p.surveyed ? ' ✓' : '';
        ctx.fillText(`${p.name}${mark}`, p.x, p.y - p.radius - 12);
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(232, 236, 255, 0.65)';
        ctx.fillText(p.surveyed ? 'charted' : p.kind, p.x, p.y - p.radius + 4);
        if (p.depot) {
          ctx.fillStyle = '#ffd166';
          ctx.fillText('⛽ fuel depot', p.x, p.y + p.radius + 18);
        }
      } else {
        ctx.fillStyle = 'rgba(232, 236, 255, 0.55)';
        ctx.fillText('? uncharted world', p.x, p.y - p.radius - 12);
      }
    }
  }

  drawStation(ctx, world) {
    const s = world.station;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(world.time * 0.15);
    ctx.strokeStyle = '#9fd8ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, s.radius, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s.radius - 26, 0);
    ctx.lineTo(-s.radius + 4, 0);
    ctx.moveTo(s.radius - 4, 0);
    ctx.lineTo(s.radius + 26, 0);
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#0a0d1d';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8ecff';
    ctx.fillText('Meridian Station', s.x, s.y - s.radius - 12);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(232, 236, 255, 0.65)';
    ctx.fillText('home port · refuel · sell ore', s.x, s.y - s.radius + 4);
  }

  drawAnomalies(ctx, world) {
    for (const a of world.anomalies) {
      if (a.solved) continue;
      const pulse = 0.6 + 0.4 * Math.sin(world.time * 3 + a.phase);
      const g = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, 42);
      g.addColorStop(0, `rgba(190, 140, 255, ${0.5 * pulse})`);
      g.addColorStop(1, 'rgba(190, 140, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(a.x, a.y, 42, 0, TAU);
      ctx.fill();
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(world.time * 0.8 + a.phase);
      ctx.strokeStyle = '#d9b8ff';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i += 1) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, -18);
        ctx.lineTo(0, -8);
        ctx.stroke();
      }
      ctx.restore();
      if (a.revealed) {
        ctx.font = '600 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#d9b8ff';
        ctx.fillText(a.name, a.x, a.y - 30);
      }
    }
  }

  drawCanisters(ctx, world) {
    for (const c of world.canisters) {
      if (c.taken) continue;
      const bob = Math.sin(world.time * 2 + c.phase) * 4;
      ctx.save();
      ctx.translate(c.x, c.y + bob);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(-7, -11, 14, 22);
      ctx.fillStyle = '#b8860b';
      ctx.fillRect(-7, -4, 14, 3);
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawAsteroids(ctx, world) {
    for (const a of world.asteroids) {
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(a.rot);
      ctx.beginPath();
      for (let i = 0; i < a.verts.length; i += 1) {
        const ang = (i / a.verts.length) * TAU;
        const r = a.r * a.verts[i];
        if (i === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
        else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
      }
      ctx.closePath();
      ctx.fillStyle = '#6b6258';
      ctx.fill();
      ctx.strokeStyle = '#8d8378';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      if (a.ore > 0 && a.ore < 12) {
        ctx.fillStyle = '#ffd166';
        ctx.font = '11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('ore', a.x, a.y - a.r - 6);
      }
    }
  }

  drawScanPulse(ctx, world) {
    const p = world.scanPulse;
    ctx.strokeStyle = `rgba(120, 220, 255, ${Math.max(0, 1 - p.r / p.max)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, TAU);
    ctx.stroke();
  }

  drawWaypoint(ctx, ui) {
    if (!ui.waypoint) return;
    const { x, y } = ui.waypoint;
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 300);
    ctx.strokeStyle = `rgba(255, 209, 102, ${0.5 + 0.4 * pulse})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 18, y);
    ctx.lineTo(x - 6, y);
    ctx.moveTo(x + 6, y);
    ctx.lineTo(x + 18, y);
    ctx.moveTo(x, y - 18);
    ctx.lineTo(x, y - 6);
    ctx.moveTo(x, y + 6);
    ctx.lineTo(x, y + 18);
    ctx.stroke();
  }

  drawShip(ctx, world) {
    const { ship } = world;
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    // Engine flame while thrusting.
    if (ship.thrusting && !ship.docked) {
      const flick = 14 + Math.random() * 12;
      const grad = ctx.createLinearGradient(-14, 0, -14 - flick - 12, 0);
      grad.addColorStop(0, 'rgba(255, 200, 90, 0.95)');
      grad.addColorStop(0.5, 'rgba(255, 110, 40, 0.7)');
      grad.addColorStop(1, 'rgba(255, 60, 20, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-12, -6);
      ctx.lineTo(-14 - flick - 10, 0);
      ctx.lineTo(-12, 6);
      ctx.closePath();
      ctx.fill();
    }
    // Mining beam.
    if (ship.mining) {
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.8)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      const dx = ship.mining.x - ship.x;
      const dy = ship.mining.y - ship.y;
      const ang = Math.atan2(dy, dx) - ship.angle;
      ctx.lineTo(Math.cos(ang) * 120, Math.sin(ang) * 120);
      ctx.stroke();
    }
    // Hull: a dart the player can read at a glance.
    ctx.fillStyle = '#e8ecff';
    ctx.strokeStyle = '#7fa8d8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 0);
    ctx.lineTo(-12, -11);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-12, 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2f7fc9';
    ctx.beginPath();
    ctx.arc(4, 0, 4.5, 0, TAU);
    ctx.fill();
    ctx.restore();
    // Docked ring.
    if (ship.docked) {
      ctx.strokeStyle = 'rgba(143, 224, 143, 0.7)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(ship.x, ship.y, SHIP.radius + 10, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawMinimap(ctx, world, cam) {
    const w = 190;
    const h = (w * WORLD.height) / WORLD.width;
    const x = this.viewW - w - 14;
    const y = this.viewH - h - 14;
    const sx = w / WORLD.width;
    const sy = h / WORLD.height;
    ctx.fillStyle = 'rgba(5, 8, 18, 0.72)';
    ctx.strokeStyle = 'rgba(140, 170, 220, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.fill();
    ctx.stroke();
    // Viewport rectangle.
    ctx.strokeStyle = 'rgba(232, 236, 255, 0.35)';
    ctx.strokeRect(x + cam.x * sx, y + cam.y * sy, this.viewW * sx, this.viewH * sy);
    // Station.
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(x + world.station.x * sx, y + world.station.y * sy, 3, 0, TAU);
    ctx.fill();
    for (const p of world.planets) {
      ctx.fillStyle = p.surveyed ? '#8fe08f' : p.revealed ? p.color : 'rgba(232,236,255,0.45)';
      ctx.beginPath();
      ctx.arc(x + p.x * sx, y + p.y * sy, p.surveyed ? 4 : 3, 0, TAU);
      ctx.fill();
    }
    for (const s of world.storms) {
      ctx.strokeStyle = 'rgba(255, 110, 60, 0.6)';
      ctx.beginPath();
      ctx.arc(x + s.x * sx, y + s.y * sy, s.r * sx, 0, TAU);
      ctx.stroke();
    }
    // The Kestrel.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x + world.ship.x * sx, y + world.ship.y * sy, 3.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath();
    ctx.arc(x + world.ship.x * sx, y + world.ship.y * sy, 6, 0, TAU);
    ctx.stroke();
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(232, 236, 255, 0.7)';
    ctx.textAlign = 'left';
    ctx.fillText('VEIL SECTOR', x + 4, y - 6);
  }

  drawHint(ctx, hint) {
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const w = ctx.measureText(hint).width + 28;
    const x = (this.viewW - w) / 2;
    const y = this.viewH - 92;
    ctx.fillStyle = 'rgba(5, 8, 18, 0.78)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, 30, 8);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.fillText(hint, this.viewW / 2, y + 20);
  }
}
