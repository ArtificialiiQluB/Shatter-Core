import { rollUpgradeChoices } from './upgrades.js';

// Fixed logical board coordinates scaled crisply to any viewport.
const BOARD_W = 420;
const BOARD_H = 600;
const COLS = 7;
const CELL_W = BOARD_W / COLS; // 60
const CELL_H = 48;
const TOP_PAD = 72;
const LAUNCH_Y = BOARD_H - 36;
const BREACH_ROW = 9; // row index where a block reaching bottom triggers Game Over
const ORB_R = 6.5;

const MAX_PARTICLES = 190;
const MAX_TEXTS = 18;
const MAX_ARCS = 14;
const MAX_BEAMS = 8;
const MAX_MINI_ORBS = 40;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export class ShatterCoreEngine {
  constructor(canvas, sound, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.sound = sound;
    this.cb = callbacks;

    this.dpr = 1;
    this.viewW = 800;
    this.viewH = 600;
    this.scale = 1;
    this.boardX = 0;
    this.boardY = 0;

    this.state = 'title'; // 'title' | 'aim' | 'firing' | 'upgrade' | 'paused' | 'gameover'
    this.reducedMotion = false;
    this.highContrast = false;

    this.labStats = { labOrbs: 0, labDamage: 0, labCrit: 0, labGems: 0 };
    this.bestWave = 0;
    this.bestScore = 0;
    this.bestCombo = 0;

    this.aimAngle = -Math.PI / 2 + 0.16;
    this.aiming = false;
    this.launchX = BOARD_W * 0.5;
    this.nextLaunchX = null;
    this.fastMode = false;
    this.demoTimer = 0;

    this.shake = 0;
    this.hitstop = 0;
    this.time = 0;
    this.rafId = 0;
    this.lastFrame = 0;

    this._resetRun('title');
    this.resize();
  }

  setPreferences({ reducedMotion, highContrast }) {
    if (typeof reducedMotion === 'boolean') this.reducedMotion = reducedMotion;
    if (typeof highContrast === 'boolean') this.highContrast = highContrast;
  }

  setLabStats(stats) {
    this.labStats = {
      labOrbs: stats.labOrbs || 0,
      labDamage: stats.labDamage || 0,
      labCrit: stats.labCrit || 0,
      labGems: stats.labGems || 0,
    };
  }

  setRecords({ bestWave, bestScore, bestCombo }) {
    this.bestWave = bestWave || 0;
    this.bestScore = bestScore || 0;
    this.bestCombo = bestCombo || 0;
  }

  _resetRun(targetState = 'aim') {
    this.state = targetState;
    this.wave = 1;
    this.score = 0;
    this.runGems = 0;
    this.volleyCombo = 0;
    this.maxCombo = 0;
    this.shotsFired = 0;

    // Run stats shaped by permanent Lab upgrades
    this.stats = {
      orbCount: 3 + this.labStats.labOrbs,
      damage: 1 + this.labStats.labDamage,
      critChance: 0.08 + this.labStats.labCrit * 0.06,
      orbSpeedMult: 1,
      blastLevel: 0,
      lightningLevel: 0,
      splitLevel: 0,
      pierceLevel: 0,
      feverGainMult: 1,
      gemMult: 1 + this.labStats.labGems * 0.2,
    };
    this.activeUpgradeCounts = new Map();
    this.pendingChoices = [];

    this.fever = 0; // 0..100
    this.feverActive = false;
    this.feverTimer = 0;

    this.launchX = BOARD_W * 0.5;
    this.nextLaunchX = null;
    this.aimAngle = -Math.PI / 2 + 0.14;
    this.fastMode = false;

    this.spawnQueue = 0;
    this.spawnTimer = 0;
    this.fireAngle = -Math.PI / 2;

    this.blocks = [];
    this.orbs = [];
    this.particles = [];
    this.texts = [];
    this.arcs = [];
    this.beams = [];
    this.rings = [];
    this.nextBlockId = 1;
    this.volleyTimer = 0;

    this._spawnWaveRow(1);
    this._spawnWaveRow(1, 1);
    if (targetState === 'title') {
      this._spawnWaveRow(2, 2);
      this.demoTimer = 0.25;
    }

    this._pushHUD();
  }

  startRun() {
    this.sound.unlock();
    this._resetRun('aim');
    this.cb.onWaveBanner?.('WAVE 1', 'READY');
    this.cb.onSynergies?.([]);
  }

  returnToTitle() {
    this.aiming = false;
    this._resetRun('title');
    this.cb.onSynergies?.([]);
  }

  togglePause() {
    if (this.state === 'aim' || this.state === 'firing') {
      this._prePauseState = this.state;
      this.state = 'paused';
      this.aiming = false;
      this.cb.onPauseChange?.(true, this.wave);
    } else if (this.state === 'paused') {
      this.state = this._prePauseState || 'aim';
      this.lastFrame = performance.now();
      this.cb.onPauseChange?.(false, this.wave);
    }
  }

  toggleFast() {
    if (this.state !== 'firing') return;
    if (!this.fastMode) {
      this.fastMode = true;
    } else {
      // Second tap immediately recalls straggling orbs!
      for (const o of this.orbs) {
        if (!o.recalling) {
          o.recalling = true;
        }
      }
    }
    this._pushHUD();
  }

  adjustAimKeyboard(delta) {
    if (this.state !== 'aim') return;
    this.aimAngle = clamp(this.aimAngle + delta, -Math.PI + 0.19, -0.19);
  }

  setAimFromClientPoint(clientX, clientY) {
    const { x, y } = this._clientToBoard(clientX, clientY);
    const dx = x - this.launchX;
    const dy = y - LAUNCH_Y;
    if (dy > -16) {
      // Keep aim pointing upward into the arena
      this.aimAngle = dx >= 0 ? -0.19 : -Math.PI + 0.19;
    } else {
      this.aimAngle = clamp(Math.atan2(dy, dx), -Math.PI + 0.19, -0.19);
    }
  }

  beginAim(clientX, clientY) {
    if (this.state !== 'aim') return;
    this.sound.unlock();
    this.aiming = true;
    this.setAimFromClientPoint(clientX, clientY);
  }

  endAim() {
    if (this.state !== 'aim' || !this.aiming) return;
    this.aiming = false;
    this.fireVolley();
  }

  fireVolley(forcedAngle = null) {
    if (this.state !== 'aim' && this.state !== 'title') return;
    if (forcedAngle !== null) this.aimAngle = forcedAngle;
    this.fireAngle = this.aimAngle;
    this.spawnQueue = this.state === 'title' ? 5 : this.stats.orbCount;
    this.spawnTimer = 0;
    this.nextLaunchX = null;
    this.volleyCombo = 0;
    this.volleyTimer = 0;
    this.fastMode = false;
    if (this.state === 'aim') {
      this.state = 'firing';
      this.shotsFired++;
      this.sound.playLaunch(this.spawnQueue);
    }
    this._pushHUD();
  }

  chooseUpgrade(index) {
    if (this.state !== 'upgrade') return;
    const chosen = this.pendingChoices[index];
    if (!chosen) return;
    chosen.apply(this.stats);
    const count = (this.activeUpgradeCounts.get(chosen.id) || 0) + 1;
    this.activeUpgradeCounts.set(chosen.id, count);
    this.pendingChoices = [];
    this.sound.playUpgrade();

    this.cb.onSynergies?.(this._getSynergyList());
    this.cb.onUpgradeDone?.();

    this.state = 'aim';
    this._advanceToNextWave(false);
    this._pushHUD();
  }

  _getSynergyList() {
    const out = [];
    const labels = {
      multiball: '● +3',
      damage: 'DMG',
      crit: 'CRIT',
      speed: 'SPD',
      blast: 'BOOM',
      lightning: 'ZAP',
      split: 'SPLIT',
      pierce: 'PIERCE',
      nova: 'NOVA',
      gem_rush: 'GEMS',
    };
    for (const [id, count] of this.activeUpgradeCounts.entries()) {
      out.push({ label: labels[id] || id, count });
    }
    return out;
  }

  resize() {
    const rect = this.canvas.parentElement
      ? this.canvas.parentElement.getBoundingClientRect()
      : { width: window.innerWidth, height: window.innerHeight };
    this.viewW = Math.max(320, Math.floor(rect.width));
    this.viewH = Math.max(420, Math.floor(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const padX = this.viewW < 520 ? 14 : 40;
    const padTop = this.viewW < 520 ? 86 : 92;
    const padBot = this.viewW < 520 ? 22 : 28;
    const availW = this.viewW - padX * 2;
    const availH = this.viewH - padTop - padBot;

    this.scale = clamp(Math.min(availW / BOARD_W, availH / BOARD_H), 0.52, 1.38);
    this.boardX = Math.floor((this.viewW - BOARD_W * this.scale) * 0.5);
    this.boardY = Math.floor(padTop + (availH - BOARD_H * this.scale) * 0.5);
  }

  _clientToBoard(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.boardX) / this.scale,
      y: (clientY - rect.top - this.boardY) / this.scale,
    };
  }

  startLoop() {
    if (this.rafId) return;
    this.lastFrame = performance.now();
    const tick = (now) => {
      const dt = clamp((now - this.lastFrame) / 1000, 0, 0.05);
      this.lastFrame = now;
      this._update(dt);
      this._render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  getSnapshot() {
    return {
      state: this.state,
      wave: this.wave,
      score: Math.round(this.score),
      runGems: this.runGems,
      orbCount: this.stats.orbCount,
      activeOrbs: this.orbs.length,
      blocks: this.blocks.length,
      combo: this.volleyCombo,
      maxCombo: this.maxCombo,
      fever: Math.round(this.fever),
      feverActive: this.feverActive,
      fastMode: this.fastMode,
    };
  }

  _spawnWaveRow(waveNum, rowIdx = 0) {
    const isBoss = waveNum > 0 && waveNum % 5 === 0 && rowIdx === 0;
    const baseHP = Math.round(
      Math.max(2, waveNum * 1.45 + Math.pow(waveNum, 1.38) * 0.72)
    );

    if (isBoss) {
      // Giant 2x2 armored Boss Core centered!
      const col = 2 + Math.floor(Math.random() * 2);
      const hp = Math.round(baseHP * 7.2);
      this.blocks.push({
        id: this.nextBlockId++,
        col,
        row: rowIdx,
        wCells: 2,
        hCells: 2,
        hp,
        maxHp: hp,
        type: 'boss',
        flash: 0,
        bounce: 0,
      });
      // Flanking minions
      for (const fc of [0, 6]) {
        const mhp = Math.round(baseHP * 1.2);
        this.blocks.push({
          id: this.nextBlockId++,
          col: fc,
          row: rowIdx,
          wCells: 1,
          hCells: 1,
          hp: mhp,
          maxHp: mhp,
          type: fc === 0 ? 'bomb' : 'laser',
          flash: 0,
          bounce: 0,
        });
      }
      if (this.state !== 'title') {
        this.sound.playBossSpawn();
        this.cb.onWaveBanner?.(`WAVE ${waveNum}`, 'BOSS CORE');
      }
      return;
    }

    const freeCols = [0, 1, 2, 3, 4, 5, 6];
    // Guarantee at least 1 open column & 1 special pickup/block frequently
    const fillCount = clamp(3 + Math.floor(Math.random() * 3) + (waveNum >= 6 ? 1 : 0), 3, 6);
    const chosen = [];
    while (chosen.length < fillCount && freeCols.length > 0) {
      const i = Math.floor(Math.random() * freeCols.length);
      chosen.push(freeCols.splice(i, 1)[0]);
    }

    let placedPickup = false;
    for (const c of chosen) {
      const r = Math.random();
      let type = 'normal';
      let hp = baseHP + Math.floor(Math.random() * Math.max(1, Math.round(baseHP * 0.32)));

      if (!placedPickup && waveNum >= 1 && r < 0.22) {
        type = 'orb_pickup';
        hp = 1;
        placedPickup = true;
      } else if (r < 0.32) {
        type = 'bomb';
        hp = Math.max(1, Math.round(baseHP * 0.78));
      } else if (waveNum >= 2 && r < 0.42) {
        type = 'laser';
        hp = Math.max(2, Math.round(baseHP * 0.85));
      } else if (waveNum >= 3 && r < 0.5) {
        type = 'prism';
        hp = Math.max(2, Math.round(baseHP * 0.75));
      } else if (waveNum >= 4 && r > 0.86) {
        type = 'armor';
        hp = Math.round(baseHP * 1.9);
      }

      this.blocks.push({
        id: this.nextBlockId++,
        col: c,
        row: rowIdx,
        wCells: 1,
        hCells: 1,
        hp,
        maxHp: hp,
        type,
        flash: 0,
        bounce: 0,
      });
    }
  }

  _blockRect(b) {
    const pad = 3.5;
    return {
      x: b.col * CELL_W + pad,
      y: TOP_PAD + b.row * CELL_H + pad,
      w: b.wCells * CELL_W - pad * 2,
      h: b.hCells * CELL_H - pad * 2,
    };
  }

  _update(dt) {
    this.time += dt;

    if (this.state === 'paused' || this.state === 'gameover' || this.state === 'upgrade') {
      this._updateFX(dt * 0.5);
      return;
    }

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
      return;
    }

    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 32);
    }

    // Decay block animations
    for (const b of this.blocks) {
      if (b.flash > 0) b.flash = Math.max(0, b.flash - dt * 8);
      if (b.bounce > 0) b.bounce = Math.max(0, b.bounce - dt * 7);
    }

    // Fever timer
    if (this.feverActive) {
      this.feverTimer -= dt;
      this.fever = clamp((this.feverTimer / (6.5 * this.stats.feverGainMult)) * 100, 0, 100);
      if (this.feverTimer <= 0) {
        this.feverActive = false;
        this.fever = 0;
      }
    }

    // Demo loop on title screen
    if (this.state === 'title') {
      if (this.orbs.length === 0 && this.spawnQueue === 0) {
        this.demoTimer -= dt;
        if (this.demoTimer <= 0) {
          this.aimAngle = -Math.PI / 2 + (Math.random() - 0.5) * 1.15;
          this.fireVolley(this.aimAngle);
          this.demoTimer = 0.6;
        }
      }
    }

    // Spawn volley orbs sequentially
    if (this.spawnQueue > 0) {
      this.spawnTimer -= dt * (this.fastMode ? 2.4 : 1);
      if (this.spawnTimer <= 0) {
        this._spawnOrb(this.launchX, LAUNCH_Y, this.fireAngle, false);
        this.spawnQueue--;
        this.spawnTimer = 0.058;
      }
    }

    // Physics sub-steps to prevent tunneling at high speed / fast mode
    if (this.orbs.length > 0) {
      this.volleyTimer += dt;
      // Gentle auto-speedup if volley lingers over 9 seconds
      if (this.state === 'firing' && this.volleyTimer > 9 && !this.fastMode) {
        this.fastMode = true;
      }
      const speedMult = (this.fastMode ? 2.5 : 1) * (this.feverActive ? 1.24 : 1);
      const subSteps = this.fastMode ? 4 : 2;
      const stepDt = (dt * speedMult) / subSteps;

      for (let s = 0; s < subSteps; s++) {
        this._stepOrbs(stepDt);
      }

      // Check volley completion
      if (this.orbs.length === 0 && this.spawnQueue === 0) {
        if (this.state === 'title') {
          if (this.blocks.length < 4) this._spawnWaveRow(Math.floor(Math.random() * 5) + 1);
        } else {
          this._onVolleyComplete();
        }
      }
    }

    this._updateFX(dt);

    if (this.state === 'firing' && Math.floor(this.time * 15) !== Math.floor((this.time - dt) * 15)) {
      this._pushHUD();
    }
  }

  _spawnOrb(x, y, angle, isMini = false) {
    const baseSpeed = 590 * this.stats.orbSpeedMult * (isMini ? 1.06 : 1);
    this.orbs.push({
      x,
      y,
      vx: Math.cos(angle) * baseSpeed,
      vy: Math.sin(angle) * baseSpeed,
      r: isMini ? 4.8 : ORB_R,
      mini: isMini,
      bounces: 0,
      recalling: false,
      trail: [],
      life: 0,
    });
  }

  _stepOrbs(dt) {
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.life += dt;

      if (o.recalling) {
        const tx = this.nextLaunchX ?? this.launchX;
        const dx = tx - o.x;
        const dy = LAUNCH_Y - o.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist < 24) {
          this.orbs.splice(i, 1);
          continue;
        }
        o.x += (dx / dist) * 1100 * dt;
        o.y += (dy / dist) * 1100 * dt;
        continue;
      }

      o.x += o.vx * dt;
      o.y += o.vy * dt;

      // Keep crisp trail
      o.trail.push([o.x, o.y]);
      if (o.trail.length > 7) o.trail.shift();

      // Arena walls
      if (o.x - o.r < 0) {
        o.x = o.r;
        o.vx = Math.abs(o.vx);
        this._onOrbBounce(o);
      } else if (o.x + o.r > BOARD_W) {
        o.x = BOARD_W - o.r;
        o.vx = -Math.abs(o.vx);
        this._onOrbBounce(o);
      }
      if (o.y - o.r < 0) {
        o.y = o.r;
        o.vy = Math.abs(o.vy);
        this._onOrbBounce(o);
      }

      // Bottom floor -> return orb & set next launch position
      if (o.y > LAUNCH_Y + 8) {
        if (!o.mini && this.nextLaunchX === null) {
          this.nextLaunchX = clamp(o.x, 26, BOARD_W - 26);
        }
        this.orbs.splice(i, 1);
        continue;
      }

      // Anti-stall: prevent infinite flat horizontal bounces
      const speed = Math.hypot(o.vx, o.vy) || 1;
      if (Math.abs(o.vy) < speed * 0.14 && o.life > 0.35) {
        o.vy += (o.vy >= 0 ? 1 : -1) * speed * 0.18;
        const ns = Math.hypot(o.vx, o.vy);
        o.vx = (o.vx / ns) * speed;
        o.vy = (o.vy / ns) * speed;
      }

      // Block collisions
      for (let j = this.blocks.length - 1; j >= 0; j--) {
        const b = this.blocks[j];
        if (!b) continue;
        if (b.type === 'orb_pickup') {
          const rect = this._blockRect(b);
          const cx = rect.x + rect.w * 0.5;
          const cy = rect.y + rect.h * 0.5;
          if (Math.hypot(o.x - cx, o.y - cy) <= o.r + 16) {
            this.blocks.splice(j, 1);
            if (this.state === 'firing') {
              this.stats.orbCount++;
              this.sound.playPickup();
              this._addText(cx, cy, '+1 ORB', '#4de2c2', 1.05);
              this._spawnBurst(cx, cy, '#4de2c2', 12, 160);
              this._pushHUD();
            }
          }
          continue;
        }

        const rect = this._blockRect(b);
        const closestX = clamp(o.x, rect.x, rect.x + rect.w);
        const closestY = clamp(o.y, rect.y, rect.y + rect.h);
        const dx = o.x - closestX;
        const dy = o.y - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq <= o.r * o.r) {
          const wasDead = this._damageBlock(b, this._rollHitDamage(o), o, true);

          // Phase Lance pierces right through destroyed blocks!
          const pierce = wasDead && this.stats.pierceLevel > 0;
          if (!pierce) {
            const dist = Math.sqrt(distSq);
            let nx = 0;
            let ny = 0;
            if (dist > 0.001) {
              nx = dx / dist;
              ny = dy / dist;
            } else {
              // Inside box fallback
              const dl = Math.abs(o.x - rect.x);
              const dr = Math.abs(rect.x + rect.w - o.x);
              const dt2 = Math.abs(o.y - rect.y);
              const db = Math.abs(rect.y + rect.h - o.y);
              const m = Math.min(dl, dr, dt2, db);
              if (m === dl) nx = -1;
              else if (m === dr) nx = 1;
              else if (m === dt2) ny = -1;
              else ny = 1;
            }
            const dot = o.vx * nx + o.vy * ny;
            if (dot < 0) {
              o.vx -= 2 * dot * nx;
              o.vy -= 2 * dot * ny;
            }
            o.x += nx * (o.r - dist + 0.8);
            o.y += ny * (o.r - dist + 0.8);
            this._onOrbBounce(o);
          }

          if (b.type === 'prism' && !wasDead && this.orbs.length < MAX_MINI_ORBS + this.stats.orbCount) {
            const ang = Math.atan2(o.vy, o.vx) + (Math.random() < 0.5 ? 0.35 : -0.35);
            this._spawnOrb(o.x, o.y, ang, true);
          }

          if (!pierce) break;
        }
      }
    }
  }

  _onOrbBounce(o) {
    o.bounces++;
    if (
      this.state === 'firing' &&
      !o.mini &&
      this.stats.splitLevel > 0 &&
      o.bounces % Math.max(4, 7 - this.stats.splitLevel) === 0 &&
      this.orbs.length < this.stats.orbCount + MAX_MINI_ORBS
    ) {
      const ang = Math.atan2(o.vy, o.vx) + (Math.random() < 0.5 ? 0.42 : -0.42);
      this._spawnOrb(o.x, o.y, ang, true);
    }
  }

  _rollHitDamage(orb) {
    const base = this.stats.damage * (orb.mini ? 0.7 : 1) * (this.feverActive ? 2 : 1);
    const isCrit = Math.random() < this.stats.critChance;
    return {
      amount: Math.max(1, Math.round(isCrit ? base * 3 : base)),
      isCrit,
    };
  }

  _damageBlock(block, dmgInfo, orb = null, allowProcs = false) {
    const idx = this.blocks.indexOf(block);
    if (idx === -1) return true;

    const amount = typeof dmgInfo === 'number' ? dmgInfo : dmgInfo.amount;
    const isCrit = typeof dmgInfo === 'object' ? dmgInfo.isCrit : false;

    block.hp -= amount;
    block.flash = 1;
    block.bounce = 1;

    const rect = this._blockRect(block);
    const cx = rect.x + rect.w * 0.5;
    const cy = rect.y + rect.h * 0.5;

    if (this.state === 'firing') {
      this.volleyCombo++;
      this.maxCombo = Math.max(this.maxCombo, this.volleyCombo);
      this.score += amount * (10 + Math.min(this.volleyCombo, 60));

      // Fill Fever bar
      if (!this.feverActive) {
        this.fever = Math.min(100, this.fever + 1.45 * this.stats.feverGainMult);
        if (this.fever >= 100) {
          this.feverActive = true;
          this.feverTimer = 6.5 * this.stats.feverGainMult;
          this.sound.playFever();
          this.shake = this.reducedMotion ? 0 : 9;
          this._addText(BOARD_W * 0.5, BOARD_H * 0.42, 'FEVER 2×!', '#ffe066', 1.5);
          this._spawnRing(BOARD_W * 0.5, BOARD_H * 0.42, '#ffe066', 180);
        }
      }

      if (isCrit) {
        this._addText(cx, cy - 8, `${amount}!`, '#ffe066', 1.05);
        this.shake = this.reducedMotion ? 0 : Math.max(this.shake, 3.2);
      }
      this.sound.playHit(this.volleyCombo, isCrit);

      // Storm Arc chain lightning!
      if (allowProcs && this.stats.lightningLevel > 0 && Math.random() < Math.min(0.55, 0.2 * this.stats.lightningLevel)) {
        this._triggerLightning(block, cx, cy, Math.max(1, Math.round(this.stats.damage * (0.9 + 0.35 * this.stats.lightningLevel))));
      }
    }

    this._spawnBurst(cx, cy, isCrit ? '#ffe066' : this._blockColor(block), isCrit ? 6 : 3, 120);

    if (block.hp <= 0) {
      this.blocks.splice(idx, 1);
      const isBoss = block.type === 'boss';

      if (this.state === 'firing') {
        const gemBase = isBoss ? 24 : block.type === 'armor' ? 4 : 1;
        const gems = Math.max(1, Math.round(gemBase * this.stats.gemMult));
        this.runGems += gems;
        this.score += (isBoss ? 1500 : 120) + this.wave * 20;

        if (isBoss) {
          this.sound.playBossKill();
          this.shake = this.reducedMotion ? 0 : 14;
          this.hitstop = this.reducedMotion ? 0 : 0.055;
          this._spawnRing(cx, cy, '#ffd166', 180);
          this._spawnBurst(cx, cy, '#ffd166', 32, 260);
          this._addText(cx, cy, `+${gems} GEMS`, '#ffe066', 1.35);
        } else {
          this.sound.playBreak(this.volleyCombo);
          this._spawnBurst(cx, cy, this._blockColor(block), 10, 175);
        }
      } else {
        this._spawnBurst(cx, cy, this._blockColor(block), 8, 150);
      }

      // Special block death effects!
      if (block.type === 'bomb' || (this.stats.blastLevel > 0 && this.state === 'firing')) {
        const radius = block.type === 'bomb' ? 112 : 76 + this.stats.blastLevel * 12;
        const splash = Math.max(2, Math.round(this.stats.damage * (block.type === 'bomb' ? 4.2 : 1.15 * this.stats.blastLevel)));
        this._triggerExplosion(cx, cy, radius, splash);
      }
      if (block.type === 'laser') {
        this._triggerCrossLaser(block.row, block.col, cx, cy, Math.max(3, this.stats.damage * 4));
      }
      return true;
    }

    return false;
  }

  _triggerExplosion(cx, cy, radius, dmg) {
    if (this.state === 'firing') {
      this.sound.playExplosion();
      this.shake = this.reducedMotion ? 0 : Math.max(this.shake, 7.5);
    }
    this._spawnRing(cx, cy, '#ff7b54', radius);
    this._spawnBurst(cx, cy, '#ff9f43', 14, 210);
    const targets = [...this.blocks];
    for (const b of targets) {
      if (b.type === 'orb_pickup') continue;
      const r = this._blockRect(b);
      const bx = r.x + r.w * 0.5;
      const by = r.y + r.h * 0.5;
      if (Math.hypot(bx - cx, by - cy) <= radius) {
        this._damageBlock(b, dmg, null, false);
      }
    }
  }

  _triggerLightning(source, sx, sy, dmg) {
    const candidates = this.blocks
      .filter((b) => b !== source && b.type !== 'orb_pickup')
      .map((b) => {
        const r = this._blockRect(b);
        return { b, x: r.x + r.w * 0.5, y: r.y + r.h * 0.5 };
      })
      .sort((a, b) => Math.hypot(a.x - sx, a.y - sy) - Math.hypot(b.x - sx, b.y - sy))
      .slice(0, 1 + this.stats.lightningLevel);

    if (candidates.length === 0) return;
    this.sound.playLightning();
    for (const c of candidates) {
      if (this.arcs.length >= MAX_ARCS) this.arcs.shift();
      this.arcs.push({ x1: sx, y1: sy, x2: c.x, y2: c.y, life: 0, maxLife: 0.16 });
      this._damageBlock(c.b, dmg, null, false);
    }
  }

  _triggerCrossLaser(row, col, cx, cy, dmg) {
    if (this.state === 'firing') {
      this.sound.playLaser();
      this.shake = this.reducedMotion ? 0 : Math.max(this.shake, 6);
    }
    if (this.beams.length >= MAX_BEAMS) this.beams.shift();
    this.beams.push({ x: cx, y: cy, life: 0, maxLife: 0.24 });

    const targets = [...this.blocks];
    for (const b of targets) {
      if (b.type === 'orb_pickup') continue;
      if (b.row === row || b.col === col) {
        this._damageBlock(b, dmg, null, false);
      }
    }
  }

  _onVolleyComplete() {
    this.fastMode = false;
    if (this.nextLaunchX !== null) {
      this.launchX = this.nextLaunchX;
      this.nextLaunchX = null;
    }

    // Check if the board was completely cleared!
    const remaining = this.blocks.filter((b) => b.type !== 'orb_pickup');
    const clearedBoss = this.wave % 5 === 0 && !remaining.some((b) => b.type === 'boss');
    const offerDraft = remaining.length === 0 || clearedBoss || this.wave % 2 === 0;

    if (remaining.length === 0) {
      this.score += 300 * this.wave;
      this.runGems += 5;
      this._addText(BOARD_W * 0.5, BOARD_H * 0.45, 'CLEAR! +5 GEMS', '#4de2c2', 1.3);
    }

    if (offerDraft) {
      const isBossDraft = clearedBoss;
      this.pendingChoices = rollUpgradeChoices(isBossDraft);
      this.state = 'upgrade';
      this.cb.onUpgradeOffer?.(this.pendingChoices, isBossDraft, this.wave);
      this._pushHUD();
      return;
    }

    this.state = 'aim';
    this._advanceToNextWave(true);
    this._pushHUD();
  }

  _advanceToNextWave(checkBreach = true) {
    // Shift all existing blocks down 1 row
    for (const b of this.blocks) {
      b.row += 1;
    }

    // Clean out orb pickups that pass the floor
    this.blocks = this.blocks.filter((b) => !(b.type === 'orb_pickup' && b.row >= BREACH_ROW));

    if (checkBreach) {
      const breached = this.blocks.some((b) => b.row + b.hCells - 1 >= BREACH_ROW);
      if (breached) {
        this._triggerGameOver();
        return;
      }
    }

    this.wave++;
    this._spawnWaveRow(this.wave);
    this._pushHUD();
  }

  _triggerGameOver() {
    this.state = 'gameover';
    this.aiming = false;
    this.sound.playGameOver();
    this.shake = this.reducedMotion ? 0 : 12;
    this.cb.onGameOver?.({
      wave: this.wave,
      score: Math.round(this.score),
      maxCombo: this.maxCombo,
      gems: this.runGems,
    });
    this._pushHUD();
  }

  _spawnBurst(x, y, color, count = 8, speed = 150) {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.8);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.2 + Math.random() * 3.4,
        life: 0,
        maxLife: 0.25 + Math.random() * 0.26,
        color,
      });
    }
  }

  _spawnRing(x, y, color, maxR = 80) {
    if (this.reducedMotion) return;
    this.rings.push({ x, y, color, maxR, life: 0, maxLife: 0.28 });
  }

  _addText(x, y, text, color = '#ffe066', scale = 1) {
    if (this.texts.length >= MAX_TEXTS) this.texts.shift();
    this.texts.push({ x, y, text, color, scale, life: 0, maxLife: 0.78 });
  }

  _updateFX(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - 3.2 * dt;
      p.vy *= 1 - 3.2 * dt;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) this.rings.splice(i, 1);
    }
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      this.arcs[i].life += dt;
      if (this.arcs[i].life >= this.arcs[i].maxLife) this.arcs.splice(i, 1);
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life += dt;
      if (this.beams[i].life >= this.beams[i].maxLife) this.beams.splice(i, 1);
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life += dt;
      t.y -= 36 * dt;
      if (t.life >= t.maxLife) this.texts.splice(i, 1);
    }
  }

  _pushHUD() {
    this.cb.onHUD?.({
      state: this.state,
      wave: this.wave,
      score: Math.round(this.score),
      orbCount: this.stats.orbCount,
      combo: this.volleyCombo,
      fever: this.fever,
      feverActive: this.feverActive,
      runGems: this.runGems,
      fastMode: this.fastMode,
      isBoss: this.blocks.some((b) => b.type === 'boss'),
      shotsFired: this.shotsFired,
    });
  }

  _blockColor(b) {
    if (b.type === 'boss') return '#ff4d6d';
    if (b.type === 'bomb') return '#ff6e54';
    if (b.type === 'laser') return '#ffd166';
    if (b.type === 'prism') return '#4de2c2';
    if (b.type === 'armor') return '#8e9aff';
    const ratio = clamp(b.hp / Math.max(4, this.wave * 2.2), 0, 1);
    if (ratio < 0.25) return '#ffd166';
    if (ratio < 0.52) return '#ff9457';
    if (ratio < 0.78) return '#ff5e6c';
    return '#b388ff';
  }

  _computeAimPreview() {
    // Simple step-march raycast showing path + first wall/block bounce!
    const dx = Math.cos(this.aimAngle);
    const dy = Math.sin(this.aimAngle);
    let x = this.launchX;
    let y = LAUNCH_Y;
    let vx = dx;
    let vy = dy;
    const pts = [];
    let bounces = 0;

    for (let step = 0; step < 68; step++) {
      x += vx * 8;
      y += vy * 8;
      let hit = false;

      if (x - ORB_R < 0) {
        x = ORB_R;
        vx = Math.abs(vx);
        hit = true;
      } else if (x + ORB_R > BOARD_W) {
        x = BOARD_W - ORB_R;
        vx = -Math.abs(vx);
        hit = true;
      } else if (y - ORB_R < 0) {
        y = ORB_R;
        vy = Math.abs(vy);
        hit = true;
      } else {
        for (const b of this.blocks) {
          if (b.type === 'orb_pickup') continue;
          const r = this._blockRect(b);
          if (x + ORB_R > r.x && x - ORB_R < r.x + r.w && y + ORB_R > r.y && y - ORB_R < r.y + r.h) {
            const cx = clamp(x, r.x, r.x + r.w);
            const cy = clamp(y, r.y, r.y + r.h);
            const nx = x - cx;
            const ny = y - cy;
            if (Math.abs(nx) > Math.abs(ny)) vx = -vx;
            else vy = -vy;
            hit = true;
            break;
          }
        }
      }

      if (step % 2 === 0 || hit) {
        pts.push({ x, y, hit });
      }
      if (hit) {
        bounces++;
        if (bounces >= 2) break;
      }
    }
    return pts;
  }

  _render() {
    const ctx = this.ctx;
    const w = this.viewW;
    const h = this.viewH;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Rich slate-indigo backdrop
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.35, 60, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    bg.addColorStop(0, this.feverActive ? '#261e34' : '#172038');
    bg.addColorStop(1, '#0b0f1b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Enter board space
    const shakeX = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const shakeY = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;

    ctx.save();
    ctx.translate(this.boardX + shakeX, this.boardY + shakeY);
    ctx.scale(this.scale, this.scale);

    // Arena chassis
    ctx.fillStyle = this.highContrast ? '#070a12' : 'rgba(13, 19, 34, 0.86)';
    ctx.beginPath();
    ctx.roundRect(0, 0, BOARD_W, BOARD_H, 20);
    ctx.fill();

    // Subtle dot matrix grid inside arena
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (let r = 0; r < 11; r++) {
      for (let c = 0; c < COLS; c++) {
        ctx.beginPath();
        ctx.arc(c * CELL_W + CELL_W * 0.5, TOP_PAD + r * CELL_H + CELL_H * 0.5, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Arena border (glows gold/teal during Fever!)
    ctx.strokeStyle = this.feverActive
      ? 'rgba(255, 209, 102, 0.8)'
      : this.highContrast
        ? 'rgba(255, 255, 255, 0.55)'
        : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = this.feverActive ? 2.8 : 1.6;
    ctx.beginPath();
    ctx.roundRect(0, 0, BOARD_W, BOARD_H, 20);
    ctx.stroke();

    // Danger breach line
    const breachY = TOP_PAD + BREACH_ROW * CELL_H;
    const dangerNear = this.blocks.some((b) => b.type !== 'orb_pickup' && b.row + b.hCells >= BREACH_ROW - 1);
    ctx.save();
    ctx.strokeStyle = dangerNear
      ? `rgba(255, 77, 109, ${0.55 + Math.sin(this.time * 10) * 0.35})`
      : 'rgba(255, 110, 84, 0.24)';
    ctx.lineWidth = dangerNear ? 2.4 : 1.4;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(12, breachY);
    ctx.lineTo(BOARD_W - 12, breachY);
    ctx.stroke();
    ctx.restore();

    // Cross laser beams
    for (const bm of this.beams) {
      const a = clamp(1 - bm.life / bm.maxLife, 0, 1);
      ctx.save();
      ctx.fillStyle = `rgba(255, 224, 102, ${a * 0.72})`;
      ctx.fillRect(0, bm.y - 10 * a, BOARD_W, 20 * a);
      ctx.fillRect(bm.x - 10 * a, 0, 20 * a, BOARD_H);
      ctx.restore();
    }

    // Blocks
    for (const b of this.blocks) {
      this._drawBlock(ctx, b);
    }

    // Lightning arcs
    for (const arc of this.arcs) {
      const a = clamp(1 - arc.life / arc.maxLife, 0, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(110, 240, 255, ${a})`;
      ctx.lineWidth = 3 * a + 1;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      const midX = (arc.x1 + arc.x2) * 0.5 + (Math.random() - 0.5) * 18;
      const midY = (arc.y1 + arc.y2) * 0.5 + (Math.random() - 0.5) * 18;
      ctx.lineTo(midX, midY);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();
      ctx.restore();
    }

    // Aim trajectory preview
    if (this.state === 'aim') {
      const pts = this._computeAimPreview();
      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const alpha = (1 - i / (pts.length + 2)) * (this.aiming ? 0.9 : 0.45);
        ctx.fillStyle = this.feverActive
          ? `rgba(255, 209, 102, ${alpha})`
          : `rgba(77, 226, 194, ${alpha})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.hit ? 4.4 : 2.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Launcher base + next landing marker
    const lx = this.nextLaunchX ?? this.launchX;
    ctx.save();
    ctx.fillStyle = 'rgba(77, 226, 194, 0.2)';
    ctx.beginPath();
    ctx.arc(lx, LAUNCH_Y, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = this.feverActive ? '#ffe066' : '#4de2c2';
    ctx.beginPath();
    ctx.arc(lx, LAUNCH_Y, 7.5, 0, Math.PI * 2);
    ctx.fill();
    if (this.state === 'aim' || this.state === 'firing') {
      ctx.fillStyle = 'rgba(247, 249, 255, 0.85)';
      ctx.font = '800 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      const remaining = this.state === 'aim' ? this.stats.orbCount : this.spawnQueue;
      if (remaining > 0) ctx.fillText(`×${remaining}`, lx, LAUNCH_Y + 23);
    }
    ctx.restore();

    // Orbs & Trails
    for (const o of this.orbs) {
      for (let i = 1; i < o.trail.length; i++) {
        const t = i / o.trail.length;
        ctx.strokeStyle = this.feverActive
          ? `rgba(255, 209, 102, ${t * 0.58})`
          : o.mini
            ? `rgba(179, 136, 255, ${t * 0.5})`
            : `rgba(77, 226, 194, ${t * 0.5})`;
        ctx.lineWidth = Math.max(1.5, t * o.r * 1.5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(o.trail[i - 1][0], o.trail[i - 1][1]);
        ctx.lineTo(o.trail[i][0], o.trail[i][1]);
        ctx.stroke();
      }
      ctx.fillStyle = this.feverActive ? '#fff3a1' : o.mini ? '#d8bfff' : '#f4fffd';
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Expanding shockwave rings
    for (const r of this.rings) {
      const t = r.life / r.maxLife;
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = clamp(1 - t, 0, 1) * 0.85;
      ctx.lineWidth = 5 * (1 - t) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.maxR * t, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (const p of this.particles) {
      const a = clamp(1 - p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.35 + 0.65 * a), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating callouts
    for (const ft of this.texts) {
      const a = clamp(1 - ft.life / ft.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = ft.color;
      ctx.font = `900 ${Math.round(13 * ft.scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();
    ctx.restore();
  }

  _drawBlock(ctx, b) {
    const r = this._blockRect(b);
    const cx = r.x + r.w * 0.5;
    const cy = r.y + r.h * 0.5;

    if (b.type === 'orb_pickup') {
      const pulse = Math.sin(this.time * 5 + b.id) * 2;
      ctx.save();
      ctx.strokeStyle = '#4de2c2';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 13 + pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#4de2c2';
      ctx.beginPath();
      ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '900 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('+1', cx, cy + 22);
      ctx.restore();
      return;
    }

    const baseColor = this._blockColor(b);
    const bounceOffset = b.bounce * 2.5;
    ctx.save();
    ctx.translate(cx, cy);
    const sc = 1 - b.bounce * 0.08;
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy + bounceOffset);

    // Tile base shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.beginPath();
    ctx.roundRect(r.x, r.y + 3, r.w, r.h, b.type === 'boss' ? 14 : 9);
    ctx.fill();

    // Tile body
    ctx.fillStyle = b.flash > 0.25 ? '#ffffff' : baseColor;
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, b.type === 'boss' ? 14 : 9);
    ctx.fill();

    // Glossy inner top highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.roundRect(r.x + 3, r.y + 3, r.w - 6, Math.min(10, r.h * 0.24), 5);
    ctx.fill();

    // Special block badges
    if (b.type === 'bomb') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 14, 0, Math.PI * 2);
      ctx.stroke();
    } else if (b.type === 'laser') {
      ctx.fillStyle = 'rgba(22, 17, 30, 0.25)';
      ctx.fillRect(r.x + 5, cy - 2, r.w - 10, 4);
      ctx.fillRect(cx - 2, r.y + 5, 4, r.h - 10);
    } else if (b.type === 'armor') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6, 7);
      ctx.stroke();
    } else if (b.type === 'boss') {
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.roundRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8, 12);
      ctx.stroke();
      // Boss HP bar
      const pct = clamp(b.hp / b.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.fillRect(r.x + 12, r.y + r.h - 16, r.w - 24, 6);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(r.x + 12, r.y + r.h - 16, (r.w - 24) * pct, 6);
    }

    // HP number
    ctx.fillStyle = b.flash > 0.25 ? '#16111c' : b.type === 'laser' || baseColor === '#ffd166' ? '#1b1624' : '#ffffff';
    ctx.font = `900 ${b.type === 'boss' ? 26 : b.hp >= 100 ? 14 : 16}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = b.type === 'bomb' ? `${b.hp}` : String(Math.max(0, Math.ceil(b.hp)));
    ctx.fillText(label, cx, b.type === 'boss' ? cy - 4 : cy + 1);

    if (b.type === 'bomb' || b.type === 'prism') {
      ctx.font = '800 8px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = 'rgba(20, 16, 26, 0.72)';
      ctx.fillText(b.type === 'bomb' ? 'BOOM' : 'SPLIT', cx, r.y + r.h - 7);
    }

    ctx.restore();
  }
}
