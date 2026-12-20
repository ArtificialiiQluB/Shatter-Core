import { SoundEngine } from './audio.js';
import { crazyGames } from './crazygames.js';
import { ShatterCoreEngine } from './engine.js';
import { LAB_UPGRADES, getLabCost } from './upgrades.js';

const STORAGE_KEY = 'shatter_core_save_v1';

const DEFAULT_SAVE = {
  gems: 0,
  bestWave: 0,
  bestScore: 0,
  bestCombo: 0,
  labOrbs: 0,
  labDamage: 0,
  labCrit: 0,
  labGems: 0,
  sound: true,
  reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false,
  highContrast: false,
};

function loadSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE };
    return { ...DEFAULT_SAVE, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SAVE };
  }
}

function persistSave(save) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // ignore storage errors
  }
}

const el = (id) => document.getElementById(id);

const ui = {
  canvas: el('game-canvas'),
  srStatus: el('sr-status'),
  wave: el('hud-wave'),
  bossTag: el('hud-boss-tag'),
  feverTag: el('hud-fever-tag'),
  score: el('hud-score'),
  orbCount: el('hud-orb-count'),
  combo: el('hud-combo'),
  feverFill: el('fever-fill'),
  gems: el('hud-gems'),
  synergyBar: el('synergy-bar'),
  liveHint: el('live-hint'),
  waveBanner: el('wave-banner'),
  waveBannerSub: el('wave-banner-sub'),
  waveBannerTitle: el('wave-banner-title'),

  btnFast: el('btn-fast'),
  btnAudio: el('btn-audio'),
  iconAudioOn: el('icon-audio-on'),
  iconAudioOff: el('icon-audio-off'),
  btnSettings: el('btn-settings'),
  btnSettingsClose: el('btn-settings-close'),
  settingsPanel: el('settings-panel'),
  btnPause: el('btn-pause'),

  overlayTitle: el('overlay-title'),
  overlayUpgrade: el('overlay-upgrade'),
  overlayWorkshop: el('overlay-workshop'),
  overlayPause: el('overlay-pause'),
  overlayGameOver: el('overlay-gameover'),

  btnPlay: el('btn-play'),
  btnWorkshop: el('btn-workshop'),
  btnWorkshopPlay: el('btn-workshop-play'),
  btnWorkshopClose: el('btn-workshop-close'),
  workshopGems: el('workshop-gems'),
  workshopList: el('workshop-list'),

  upgradeKicker: el('upgrade-kicker'),
  upgradeHeading: el('upgrade-heading'),
  upgradeCards: el('upgrade-cards'),

  statBestWave: el('stat-best-wave'),
  statBestScore: el('stat-best-score'),
  statBestCombo: el('stat-best-combo'),

  pauseWave: el('pause-wave'),
  btnResume: el('btn-resume'),
  btnPauseRestart: el('btn-pause-restart'),
  btnPauseMenu: el('btn-pause-menu'),

  goWave: el('go-wave'),
  goRecord: el('go-record'),
  goScore: el('go-score'),
  goBestWave: el('go-best-wave'),
  goCombo: el('go-combo'),
  goGems: el('go-gems'),
  btnRetry: el('btn-retry'),
  btnGoLab: el('btn-go-lab'),
  btnGoMenu: el('btn-go-menu'),

  optSound: el('opt-sound'),
  optReducedMotion: el('opt-reduced-motion'),
  optHighContrast: el('opt-high-contrast'),
  btnResetSave: el('btn-reset-save'),
};

const save = loadSave();
let bannerTimer = 0;
let lastCombo = 0;
let returnOverlayFromLab = 'title';
let platformMuted = false;
const heldKeys = new Set();

function announce(msg) {
  ui.srStatus.textContent = '';
  requestAnimationFrame(() => {
    ui.srStatus.textContent = msg;
  });
}

function showOverlay(name) {
  ui.overlayTitle.classList.toggle('hidden', name !== 'title');
  ui.overlayUpgrade.classList.toggle('hidden', name !== 'upgrade');
  ui.overlayWorkshop.classList.toggle('hidden', name !== 'workshop');
  ui.overlayPause.classList.toggle('hidden', name !== 'pause');
  ui.overlayGameOver.classList.toggle('hidden', name !== 'gameover');

  const inPlay = name === 'playing';
  ui.btnPause.classList.toggle('hidden', !inPlay);
  if (!inPlay) {
    ui.btnFast.classList.add('hidden');
    ui.liveHint.classList.add('hidden');
  }
}

function showWaveBanner(sub, title) {
  clearTimeout(bannerTimer);
  ui.waveBannerSub.textContent = sub;
  ui.waveBannerTitle.textContent = title;
  ui.waveBanner.classList.remove('hidden');
  ui.waveBanner.style.animation = 'none';
  void ui.waveBanner.offsetWidth;
  ui.waveBanner.style.animation = '';
  bannerTimer = setTimeout(() => {
    ui.waveBanner.classList.add('hidden');
  }, 1900);
}

function syncTitleStats() {
  ui.statBestWave.textContent = String(save.bestWave);
  ui.statBestScore.textContent = save.bestScore.toLocaleString();
  ui.statBestCombo.textContent = String(save.bestCombo);
  ui.gems.textContent = String(save.gems);
}

function syncSettingsUI() {
  const effectiveSound = save.sound && !platformMuted;
  sound.setEnabled(effectiveSound);
  ui.optSound.checked = save.sound;
  ui.optSound.disabled = platformMuted;
  ui.optReducedMotion.checked = save.reducedMotion;
  ui.optHighContrast.checked = save.highContrast;
  ui.btnAudio.setAttribute('aria-pressed', String(!effectiveSound));
  ui.btnAudio.disabled = platformMuted;
  ui.btnAudio.title = platformMuted ? 'Muted by platform' : 'Sound (M)';
  ui.iconAudioOn.classList.toggle('hidden', !effectiveSound);
  ui.iconAudioOff.classList.toggle('hidden', effectiveSound);
  document.body.classList.toggle('reduced-motion', save.reducedMotion);
  document.body.classList.toggle('high-contrast', save.highContrast);
  engine.setPreferences({
    reducedMotion: save.reducedMotion,
    highContrast: save.highContrast,
  });
}

function renderWorkshop() {
  ui.workshopGems.textContent = String(save.gems);
  ui.workshopList.innerHTML = '';
  for (const item of LAB_UPGRADES) {
    const level = save[item.id] || 0;
    const isMax = level >= item.max;
    const cost = getLabCost(item, level);
    const canAfford = !isMax && save.gems >= cost;

    const row = document.createElement('div');
    row.className = 'ws-row';

    const info = document.createElement('div');
    info.className = 'ws-info';
    const name = document.createElement('div');
    name.className = 'ws-name';
    name.textContent = `${item.name} · Lv ${level}/${item.max}`;
    const desc = document.createElement('div');
    desc.className = 'ws-desc';
    desc.textContent = item.desc;
    const pips = document.createElement('div');
    pips.className = 'ws-pips';
    for (let i = 0; i < item.max; i++) {
      const pip = document.createElement('span');
      pip.className = i < level ? 'ws-pip filled' : 'ws-pip';
      pips.appendChild(pip);
    }
    info.append(name, desc, pips);

    const buy = document.createElement('button');
    buy.type = 'button';
    buy.className = 'ws-buy';
    buy.disabled = !canAfford;
    buy.textContent = isMax ? 'MAX' : `◆ ${cost}`;
    buy.addEventListener('click', () => {
      if (save.gems < cost || level >= item.max) return;
      save.gems -= cost;
      save[item.id] = level + 1;
      persistSave(save);
      sound.unlock();
      sound.playUpgrade();
      engine.setLabStats(save);
      syncTitleStats();
      renderWorkshop();
    });

    row.append(info, buy);
    ui.workshopList.appendChild(row);
  }
}

function openWorkshop(from = 'title') {
  returnOverlayFromLab = from;
  renderWorkshop();
  showOverlay('workshop');
}

function renderUpgradeCards(choices, isBoss, waveNum) {
  ui.upgradeKicker.textContent = isBoss ? `BOSS CORE CLEARED · WAVE ${waveNum}` : `WAVE ${waveNum} CLEARED`;
  ui.upgradeHeading.textContent = isBoss ? 'LEGENDARY DRAFT' : 'CHOOSE AN UPGRADE';
  ui.upgradeCards.innerHTML = '';

  choices.forEach((u, idx) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `upg-card rarity-${u.rarity}`;
    card.innerHTML = `
      <span class="upg-key">${idx + 1}</span>
      <span class="upg-rarity">${u.rarity}</span>
      <div class="upg-icon" aria-hidden="true">${u.icon}</div>
      <div class="upg-name">${u.name}</div>
      <div class="upg-desc">${u.desc}</div>
    `;
    card.addEventListener('click', () => engine.chooseUpgrade(idx));
    ui.upgradeCards.appendChild(card);
  });

  showOverlay('upgrade');
  const firstCard = ui.upgradeCards.querySelector('.upg-card');
  firstCard?.focus({ preventScroll: true });
  announce(`${isBoss ? 'Boss cleared!' : 'Wave cleared!'} Choose an upgrade with keys 1, 2, or 3.`);
}

const sound = new SoundEngine();

const engine = new ShatterCoreEngine(ui.canvas, sound, {
  onHUD(data) {
    ui.wave.textContent = String(data.wave);
    ui.score.textContent = data.score.toLocaleString();
    ui.orbCount.textContent = String(data.orbCount);
    ui.gems.textContent = String(save.gems + data.runGems);
    ui.feverFill.style.width = `${Math.min(100, data.fever)}%`;

    ui.bossTag.classList.toggle('hidden', !data.isBoss);
    ui.feverTag.classList.toggle('hidden', !data.feverActive);

    if (data.state === 'firing') {
      ui.btnFast.classList.remove('hidden');
      ui.btnFast.classList.toggle('active', data.fastMode);
      ui.btnFast.firstElementChild.textContent = data.fastMode ? 'RECALL' : '2×';
    } else {
      ui.btnFast.classList.add('hidden');
    }

    if (data.combo >= 3) {
      ui.combo.textContent = `${data.combo} HITS`;
      ui.combo.classList.remove('hidden');
      if (data.combo > lastCombo + 4) {
        ui.combo.classList.remove('pop');
        void ui.combo.offsetWidth;
        ui.combo.classList.add('pop');
        setTimeout(() => ui.combo.classList.remove('pop'), 120);
      }
    } else {
      ui.combo.classList.add('hidden');
    }
    lastCombo = data.combo;

    if (data.state === 'aim' && data.shotsFired === 0) {
      ui.liveHint.classList.remove('hidden');
    } else {
      ui.liveHint.classList.add('hidden');
    }
  },
  onWaveBanner(sub, title) {
    showWaveBanner(sub, title);
  },
  onSynergies(list) {
    ui.synergyBar.innerHTML = '';
    for (const s of list) {
      const chip = document.createElement('span');
      chip.className = 'syn-chip';
      chip.textContent = s.count > 1 ? `${s.label} ×${s.count}` : s.label;
      ui.synergyBar.appendChild(chip);
    }
  },
  onUpgradeOffer(choices, isBoss, waveNum) {
    crazyGames.gameplayStop();
    if (isBoss) crazyGames.happytime();
    renderUpgradeCards(choices, isBoss, waveNum);
  },
  onUpgradeDone() {
    showOverlay('playing');
    crazyGames.gameplayStart();
    ui.canvas.focus({ preventScroll: true });
  },
  onPauseChange(paused, waveNum) {
    if (paused) {
      crazyGames.gameplayStop();
      ui.pauseWave.textContent = String(waveNum);
      showOverlay('pause');
      ui.btnResume.focus({ preventScroll: true });
    } else {
      showOverlay('playing');
      crazyGames.gameplayStart();
      ui.canvas.focus({ preventScroll: true });
    }
  },
  onGameOver(res) {
    crazyGames.gameplayStop();
    const isRecord = res.wave > save.bestWave || res.score > save.bestScore;
    if (isRecord && save.bestWave > 0) crazyGames.happytime();
    save.gems += res.gems;
    save.bestWave = Math.max(save.bestWave, res.wave);
    save.bestScore = Math.max(save.bestScore, res.score);
    save.bestCombo = Math.max(save.bestCombo, res.maxCombo);
    persistSave(save);

    ui.goWave.textContent = String(res.wave);
    ui.goRecord.classList.toggle('hidden', !isRecord);
    ui.goScore.textContent = res.score.toLocaleString();
    ui.goBestWave.textContent = String(save.bestWave);
    ui.goCombo.textContent = String(res.maxCombo);
    ui.goGems.textContent = `+${res.gems}`;

    syncTitleStats();
    showOverlay('gameover');
    ui.btnRetry.focus({ preventScroll: true });
    announce(`Game over on wave ${res.wave}. Earned ${res.gems} gems.`);
  },
});

function startRun() {
  ui.settingsPanel.classList.add('hidden');
  ui.btnSettings.setAttribute('aria-expanded', 'false');
  engine.setLabStats(save);
  engine.setRecords(save);
  showOverlay('playing');
  engine.startRun();
  crazyGames.gameplayStart();
  ui.canvas.focus({ preventScroll: true });
}

function toggleSettings(force) {
  const open = typeof force === 'boolean' ? force : ui.settingsPanel.classList.contains('hidden');
  if (open && (engine.state === 'aim' || engine.state === 'firing')) {
    engine.togglePause();
  }
  ui.settingsPanel.classList.toggle('hidden', !open);
  ui.btnSettings.setAttribute('aria-expanded', String(open));
}

// Canvas pointer aiming (drag & release OR tap-aim-fire)
ui.canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== undefined && e.button !== 0) return;
  ui.settingsPanel.classList.add('hidden');
  ui.btnSettings.setAttribute('aria-expanded', 'false');
  if (engine.state === 'firing') {
    engine.toggleFast();
    return;
  }
  if (engine.state !== 'aim') return;
  e.preventDefault();
  ui.canvas.setPointerCapture?.(e.pointerId);
  engine.beginAim(e.clientX, e.clientY);
});

ui.canvas.addEventListener('pointermove', (e) => {
  if (engine.state === 'aim' && engine.aiming) {
    engine.setAimFromClientPoint(e.clientX, e.clientY);
  }
});

const endPointer = (e) => {
  if (e.pointerId !== undefined && ui.canvas.hasPointerCapture?.(e.pointerId)) {
    ui.canvas.releasePointerCapture(e.pointerId);
  }
  if (engine.state === 'aim' && engine.aiming) {
    engine.endAim();
  }
};

window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', endPointer);

// Keyboard controls
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  heldKeys.add(e.code);

  if (e.code === 'KeyM') {
    save.sound = !save.sound;
    persistSave(save);
    syncSettingsUI();
    return;
  }

  if (engine.state === 'upgrade') {
    if (e.code === 'Digit1') { engine.chooseUpgrade(0); return; }
    if (e.code === 'Digit2') { engine.chooseUpgrade(1); return; }
    if (e.code === 'Digit3') { engine.chooseUpgrade(2); return; }
  }

  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (!ui.settingsPanel.classList.contains('hidden')) {
      toggleSettings(false);
      return;
    }
    if (engine.state === 'aim' || engine.state === 'firing' || engine.state === 'paused') {
      e.preventDefault();
      engine.togglePause();
    }
    return;
  }

  if (e.code === 'KeyR' && (engine.state === 'gameover' || engine.state === 'paused')) {
    e.preventDefault();
    startRun();
    return;
  }

  if (e.code === 'KeyF' && engine.state === 'firing') {
    engine.toggleFast();
    return;
  }

  if (e.code === 'Space' && !e.repeat) {
    if (e.target instanceof HTMLButtonElement) return;
    if (engine.state === 'aim') {
      e.preventDefault();
      sound.unlock();
      engine.fireVolley();
    } else if (engine.state === 'firing') {
      e.preventDefault();
      engine.toggleFast();
    } else if (engine.state === 'title') {
      e.preventDefault();
      startRun();
    }
  }
});

window.addEventListener('keyup', (e) => {
  heldKeys.delete(e.code);
});

// Smooth continuous keyboard aiming loop
let lastAimTick = performance.now();
function aimKeyLoop(now) {
  const dt = Math.min(0.05, (now - lastAimTick) / 1000);
  lastAimTick = now;
  if (engine.state === 'aim') {
    if (heldKeys.has('ArrowLeft') || heldKeys.has('KeyA')) {
      engine.adjustAimKeyboard(-1.8 * dt);
    }
    if (heldKeys.has('ArrowRight') || heldKeys.has('KeyD')) {
      engine.adjustAimKeyboard(1.8 * dt);
    }
  }
  requestAnimationFrame(aimKeyLoop);
}
requestAnimationFrame(aimKeyLoop);

// Buttons
ui.btnPlay.addEventListener('click', startRun);
ui.btnRetry.addEventListener('click', startRun);
ui.btnPauseRestart.addEventListener('click', startRun);
ui.btnResume.addEventListener('click', () => engine.togglePause());
ui.btnPause.addEventListener('click', () => engine.togglePause());
ui.btnFast.addEventListener('click', () => engine.toggleFast());

ui.btnWorkshop.addEventListener('click', () => openWorkshop('title'));
ui.btnGoLab.addEventListener('click', () => openWorkshop('gameover'));
ui.btnWorkshopPlay.addEventListener('click', startRun);
ui.btnWorkshopClose.addEventListener('click', () => showOverlay(returnOverlayFromLab));

ui.btnPauseMenu.addEventListener('click', () => {
  crazyGames.gameplayStop();
  engine.returnToTitle();
  showOverlay('title');
  syncTitleStats();
});
ui.btnGoMenu.addEventListener('click', () => {
  crazyGames.gameplayStop();
  engine.returnToTitle();
  showOverlay('title');
  syncTitleStats();
});

ui.btnAudio.addEventListener('click', () => {
  save.sound = !save.sound;
  persistSave(save);
  syncSettingsUI();
  if (save.sound) sound.unlock();
});

ui.btnSettings.addEventListener('click', () => toggleSettings());
ui.btnSettingsClose.addEventListener('click', () => toggleSettings(false));

ui.optSound.addEventListener('change', () => {
  save.sound = ui.optSound.checked;
  persistSave(save);
  syncSettingsUI();
  if (save.sound) sound.unlock();
});
ui.optReducedMotion.addEventListener('change', () => {
  save.reducedMotion = ui.optReducedMotion.checked;
  persistSave(save);
  syncSettingsUI();
});
ui.optHighContrast.addEventListener('change', () => {
  save.highContrast = ui.optHighContrast.checked;
  persistSave(save);
  syncSettingsUI();
});
ui.btnResetSave.addEventListener('click', () => {
  Object.assign(save, {
    gems: 0,
    bestWave: 0,
    bestScore: 0,
    bestCombo: 0,
    labOrbs: 0,
    labDamage: 0,
    labCrit: 0,
    labGems: 0,
  });
  persistSave(save);
  engine.setLabStats(save);
  engine.setRecords(save);
  syncTitleStats();
  renderWorkshop();
  announce('Progress and gems reset.');
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && (engine.state === 'aim' || engine.state === 'firing')) {
    engine.togglePause();
  }
});

window.addEventListener('resize', () => engine.resize());

// Expose lightweight read-only state hook
window.__SHATTER_CORE__ = {
  getSnapshot: () => engine.getSnapshot(),
};

// Boot
engine.setLabStats(save);
engine.setRecords(save);
syncSettingsUI();
syncTitleStats();
showOverlay('title');
engine.startLoop();

crazyGames
  .init({
    onMuteChange(muted) {
      platformMuted = Boolean(muted);
      syncSettingsUI();
    },
  })
  .then((ok) => {
    if (!ok) return;
    crazyGames.loadingStart();
    requestAnimationFrame(() => {
      crazyGames.loadingStop();
      if (engine.state === 'aim' || engine.state === 'firing') {
        crazyGames.gameplayStart();
      }
    });
  });
