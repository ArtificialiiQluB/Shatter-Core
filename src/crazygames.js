// Full CrazyGames HTML5 SDK v3 bridge for Shatter Core.
// Gracefully no-ops locally, offline, on Vercel, or when blocked by an ad blocker.

class CrazyGamesBridge {
  constructor() {
    this.sdk = null;
    this.ready = false;
    this.playing = false;
    this.loadingActive = false;
    this.platformMuted = false;
    this._onMuteChange = null;
    this._settingsListener = null;
  }

  async init({ onMuteChange } = {}) {
    if (typeof onMuteChange === 'function') {
      this._onMuteChange = onMuteChange;
    }
    if (this.ready) return true;

    const sdk = window.CrazyGames?.SDK;
    if (!sdk || typeof sdk.init !== 'function') return false;

    try {
      await sdk.init();
      this.sdk = sdk;
      this.ready = true;

      const initial = sdk.game?.settings;
      if (initial && typeof initial.muteAudio === 'boolean') {
        this._setPlatformMuted(initial.muteAudio);
      }

      if (typeof sdk.game?.addSettingsChangeListener === 'function') {
        this._settingsListener = (next) => {
          if (next && typeof next.muteAudio === 'boolean') {
            this._setPlatformMuted(next.muteAudio);
          }
        };
        sdk.game.addSettingsChangeListener(this._settingsListener);
      }

      if (this.playing) {
        try {
          this.sdk?.game?.gameplayStart?.();
        } catch {
          // ignore host errors
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  _setPlatformMuted(muted) {
    this.platformMuted = Boolean(muted);
    this._onMuteChange?.(this.platformMuted);
  }

  loadingStart() {
    if (this.loadingActive) return;
    this.loadingActive = true;
    try {
      this.sdk?.game?.loadingStart?.();
    } catch {
      // ignore host errors
    }
  }

  loadingStop() {
    if (!this.loadingActive) return;
    this.loadingActive = false;
    try {
      this.sdk?.game?.loadingStop?.();
    } catch {
      // ignore host errors
    }
  }

  gameplayStart() {
    if (this.playing) return;
    this.playing = true;
    try {
      this.sdk?.game?.gameplayStart?.();
    } catch {
      // ignore host errors
    }
  }

  gameplayStop() {
    if (!this.playing) return;
    this.playing = false;
    try {
      this.sdk?.game?.gameplayStop?.();
    } catch {
      // ignore host errors
    }
  }

  happytime() {
    try {
      this.sdk?.game?.happytime?.();
    } catch {
      // ignore host errors
    }
  }
}

export const crazyGames = new CrazyGamesBridge();
