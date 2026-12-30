/**
 * js/game.js — Bhimphedi - Suping Truck Simulator (2.5D Mountain Road Engine)
 * Zero-build-step pure HTML5 Canvas pseudo-3D highway simulator featuring:
 *  - Winding hairpin bends & elevation inspired by Bhimphedi ↔ Suping, Makawanpur
 *  - Colorful Nepali cargo truck with headlights, brake lights, reverse lights, horn waves
 *  - Traditional red-mud & white-clay Nepali houses, terraced hills, prayer flags, cliffs
 *  - Weather modes: Sunny, Foggy, Monsoon Rain (rain streaks + wipers + lightning)
 *  - Oncoming local buses & motorbikes that yield when you honk on curves
 *  - Live Leaflet GPS sync, Web Audio API SFX, Driver Profile & 5 control modes
 */
(function (global) {
  'use strict';

  const ROAD_CONST = {
    SEGMENT_LENGTH: 200,
    RUMBLE_LENGTH: 3,
    ROAD_WIDTH: 2050,
    LANES: 2,
    DRAW_DISTANCE: 165,
    CAMERA_HEIGHT: 1120,
    CAMERA_DEPTH: 0.84,
    TOTAL_SEGMENTS: 620,
    DISPLAY_DISTANCE_KM: 2.40
  };

  const MAX_WORLD_SPEED = 11200; // units/s (~72 km/h top mountain cargo speed)
  const MAX_DISPLAY_KMH = 72;
  const MAX_REVERSE_SPEED = -3400;

  class TruckGame {
    constructor() {
      this.canvas = document.getElementById('gameCanvas');
      this.ctx = this.canvas.getContext('2d');

      this.width = 1280;
      this.height = 720;
      this.dpr = 1;

      // Core modules
      this.audio = new global.SoundEngine();
      this.routeMap = new global.RouteMap();
      this.profile = new global.ProfileManager((state) => this._onProfileChange(state));
      this.controls = new global.ControlManager(this.canvas, {
        onModeChange: (m) => this.profile.setSetting('controlMode', m),
        onHornStart: () => this.triggerHorn(true),
        onHornStop: () => this.triggerHorn(false),
        onToggleLights: () => this.toggleHeadlights(),
        onTogglePause: () => this.togglePause(),
        onToggleMap: () => this.routeMap.toggleExpand()
      });

      // Game state
      this.state = 'title'; // 'title' | 'playing' | 'paused' | 'result'
      this.direction = this.profile.state.direction || 'uphill';
      this.weather = this.profile.state.weather || 'sunny';
      this.headlightsOn = false;

      // Physics / player
      this.position = 0;
      this.playerX = -0.32; // Drive on LEFT side (Nepal left-hand traffic!)
      this.speed = 0;
      this.fuel = 100;
      this.cargoHealth = 100;
      this.elapsedSec = 0;
      this.gear = 'N';
      this.steerInput = 0;
      this.isBraking = false;
      this.isHonking = false;
      this.hornTimer = 0;
      this.hornRipplePhase = 0;
      this.safeHornsCount = 0;
      this.screenShake = 0;
      this.hitCooldown = 0;
      this.gorgePassed = false;
      this.lightningAlpha = 0;
      this.demoCruiseTime = 0;

      // Track & world entities
      this.segments = [];
      this.trackLength = 0;
      this.traffic = [];
      this.rainDrops = [];
      this.exhaustPuffs = [];
      this.skyOffset = 0;

      // Cached HUD elements
      this._cacheDOM();
      this._initRain();
      this._buildRoad();
      this._spawnTraffic();
      this._bindUI();
      this._applyInitialSettings();
      this._handleResize();

      window.addEventListener('resize', () => this._handleResize());

      // Start render loop
      this.lastTime = performance.now();
      this._rafId = requestAnimationFrame((t) => this._loop(t));
    }

    _cacheDOM() {
      this.titleScreen = document.getElementById('titleScreen');
      this.hudTop = document.getElementById('hudTop');
      this.hudBottom = document.getElementById('hudBottom');
      this.mapWidget = document.getElementById('mapWidget');
      this.wiperOverlay = document.getElementById('wiperOverlay');
      this.screenBanner = document.getElementById('screenBanner');
      this.damageFlash = document.getElementById('damageFlash');
      this.hornPrompt = document.getElementById('hornPrompt');

      this.pauseModal = document.getElementById('pauseModal');
      this.resultModal = document.getElementById('resultModal');

      this.hudRouteLabel = document.getElementById('hudRouteLabel');
      this.hudDistance = document.getElementById('hudDistance');
      this.hudTimer = document.getElementById('hudTimer');
      this.hudProgressFill = document.getElementById('hudProgressFill');
      this.hudNextCheckpoint = document.getElementById('hudNextCheckpoint');

      this.hudSpeed = document.getElementById('hudSpeed');
      this.hudGear = document.getElementById('hudGear');
      this.hudFuelFill = document.getElementById('hudFuelFill');
      this.hudFuelText = document.getElementById('hudFuelText');
      this.hudCargoFill = document.getElementById('hudCargoFill');
      this.hudCargoText = document.getElementById('hudCargoText');

      this.btnHeadlights = document.getElementById('btnHeadlights');
      this.btnAudio = document.getElementById('btnAudio');
    }

    _applyInitialSettings() {
      this.setWeather(this.profile.state.weather || 'sunny', false);
      this.setDirection(this.profile.state.direction || 'uphill', false);
      this.controls.setMode(this.profile.state.controlMode || 'wheel');
      this.audio.setEnabled(this.profile.state.soundEnabled !== false);
      this._syncAudioIcon();
    }

    _onProfileChange(state) {
      if (state.controlMode && this.controls.mode !== state.controlMode) {
        this.controls.setMode(state.controlMode);
      }
    }

    _bindUI() {
      // Start button
      document.getElementById('btnStartDrive').addEventListener('click', () => {
        this.audio.unlock();
        this.startTrip();
      });

      // Open profile menu from home, HUD, or pause menu
      document.getElementById('btnOpenProfileFromHome').addEventListener('click', () => {
        this.profile.openModal();
      });
      document.getElementById('hudDriverBtn').addEventListener('click', () => {
        if (this.state === 'playing') this.pauseGame();
        this.profile.openModal();
      });
      document.getElementById('btnPauseProfile').addEventListener('click', () => {
        this.profile.openModal();
      });

      // Direction selector on home
      document.querySelectorAll('#homeDirectionGroup [data-dir]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setDirection(btn.getAttribute('data-dir'), true);
        });
      });

      // Weather selector on home & HUD
      document.querySelectorAll('[data-weather]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setWeather(btn.getAttribute('data-weather'), true);
        });
      });

      // Utility HUD buttons
      this.btnHeadlights.addEventListener('click', () => this.toggleHeadlights());
      this.btnAudio.addEventListener('click', () => this.toggleAudio());
      document.getElementById('btnPause').addEventListener('click', () => this.togglePause());

      // Pause modal buttons
      document.getElementById('btnResume').addEventListener('click', () => this.resumeGame());
      document.getElementById('btnResumeClose').addEventListener('click', () => this.resumeGame());
      document.getElementById('btnRestart').addEventListener('click', () => {
        this.pauseModal.classList.add('hidden');
        this.startTrip();
      });
      document.getElementById('btnExitHome').addEventListener('click', () => this.goHome());

      // Result modal buttons
      document.getElementById('btnReturnTrip').addEventListener('click', () => {
        const nextDir = this.direction === 'uphill' ? 'downhill' : 'uphill';
        this.setDirection(nextDir, true);
        this.resultModal.classList.add('hidden');
        this.startTrip();
      });
      document.getElementById('btnDriveAgain').addEventListener('click', () => {
        this.resultModal.classList.add('hidden');
        this.startTrip();
      });
      document.getElementById('btnResultHome').addEventListener('click', () => {
        this.resultModal.classList.add('hidden');
        this.goHome();
      });
    }

    _handleResize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    setDirection(dir, save = false) {
      this.direction = dir === 'downhill' ? 'downhill' : 'uphill';
      document.querySelectorAll('#homeDirectionGroup [data-dir]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-dir') === this.direction);
      });
      if (this.hudRouteLabel) {
        this.hudRouteLabel.textContent =
          this.direction === 'uphill' ? 'Suping → Bhimphedi' : 'Bhimphedi → Suping';
      }
      if (save) this.profile.setSetting('direction', this.direction);
    }

    setWeather(weather, save = false) {
      const valid = ['sunny', 'foggy', 'rain'];
      this.weather = valid.includes(weather) ? weather : 'sunny';
      document.querySelectorAll('[data-weather]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-weather') === this.weather);
      });

      if (this.wiperOverlay) {
        this.wiperOverlay.classList.toggle('active', this.weather === 'rain' && this.state === 'playing');
      }

      // Auto-turn on headlights in foggy/rainy conditions for authentic highway realism
      if (this.weather === 'foggy' || this.weather === 'rain') {
        this.headlightsOn = true;
        if (this.btnHeadlights) this.btnHeadlights.classList.add('active');
      }

      this.audio.setWeatherAudio(this.weather, this.state === 'playing');
      if (save) this.profile.setSetting('weather', this.weather);
    }

    toggleHeadlights() {
      this.headlightsOn = !this.headlightsOn;
      if (this.btnHeadlights) this.btnHeadlights.classList.toggle('active', this.headlightsOn);
    }

    toggleAudio() {
      this.audio.unlock();
      const next = !this.audio.enabled;
      this.audio.setEnabled(next);
      this.audio.setWeatherAudio(this.weather, this.state === 'playing');
      this.profile.setSetting('soundEnabled', next);
      this._syncAudioIcon();
    }

    _syncAudioIcon() {
      if (!this.btnAudio) return;
      this.btnAudio.textContent = this.audio.enabled ? '🔊' : '🔇';
      this.btnAudio.classList.toggle('active', this.audio.enabled);
    }

    triggerHorn(active) {
      if (this.state !== 'playing') return;
      if (active) {
        this.isHonking = true;
        this.hornTimer = 0.45;
        this.audio.startHorn();
        this._checkHornYield();
      } else {
        this.isHonking = false;
        this.audio.stopHorn();
      }
    }

    _checkHornYield() {
      // Find approaching oncoming traffic and make them yield to the outer edge!
      let yieldedAny = false;
      this.traffic.forEach((car) => {
        const dz = car.z - this.position;
        if (dz > 200 && dz < 16000 && !car.yielded) {
          car.yielded = true;
          car.flashTimer = 0.65;
          // Push oncoming vehicle neatly toward its right lane edge (Nepal opposite side)
          car.targetOffset = 0.72;
          car.speed *= 0.62;
          this.safeHornsCount += 1;
          yieldedAny = true;
        }
      });
      if (yieldedAny) {
        this.showBanner('🙏 Safe Horn! Traffic Yielding');
      }
    }

    showBanner(text, duration = 2200) {
      if (!this.screenBanner) return;
      this.screenBanner.textContent = text;
      this.screenBanner.classList.add('show');
      clearTimeout(this._bannerTimeout);
      this._bannerTimeout = setTimeout(() => {
        this.screenBanner.classList.remove('show');
      }, duration);
    }

    startTrip() {
      this.state = 'playing';
      this.position = 0;
      this.playerX = -0.32;
      this.speed = 0;
      this.fuel = 100;
      this.cargoHealth = 100;
      this.elapsedSec = 0;
      this.safeHornsCount = 0;
      this.gear = 'N';
      this.gorgePassed = false;
      this.hitCooldown = 0;
      this.screenShake = 0;
      this.exhaustPuffs = [];

      this._buildRoad();
      this._spawnTraffic();

      this.titleScreen.classList.add('hidden');
      this.pauseModal.classList.add('hidden');
      this.resultModal.classList.add('hidden');
      this.hudTop.classList.remove('hidden');
      this.hudBottom.classList.remove('hidden');
      this.mapWidget.classList.remove('hidden');

      this.setWeather(this.weather, false);
      this.routeMap.init();
      this.routeMap.updateTruck(0, this.direction);
      this.audio.setWeatherAudio(this.weather, true);

      const startName = this.direction === 'uphill' ? 'Suping Village' : 'Bhimphedi Bazaar';
      this.showBanner(`Departing ${startName}`, 2400);
    }

    pauseGame() {
      if (this.state !== 'playing') return;
      this.state = 'paused';
      this.audio.stopHorn();
      this.audio.updateEngine(0, false, false);
      this.audio.setWeatherAudio(this.weather, false);
      this.pauseModal.classList.remove('hidden');
    }

    resumeGame() {
      if (this.state !== 'paused') return;
      this.state = 'playing';
      this.pauseModal.classList.add('hidden');
      this.audio.setWeatherAudio(this.weather, true);
      this.lastTime = performance.now();
    }

    togglePause() {
      if (this.state === 'playing') this.pauseGame();
      else if (this.state === 'paused') this.resumeGame();
    }

    goHome() {
      this.state = 'title';
      this.audio.stopHorn();
      this.audio.updateEngine(0, false, false);
      this.audio.setWeatherAudio(this.weather, false);
      this.pauseModal.classList.add('hidden');
      this.resultModal.classList.add('hidden');
      this.hudTop.classList.add('hidden');
      this.hudBottom.classList.add('hidden');
      this.mapWidget.classList.add('hidden');
      if (this.wiperOverlay) this.wiperOverlay.classList.remove('active');
      if (this.hornPrompt) this.hornPrompt.classList.add('hidden');
      this.titleScreen.classList.remove('hidden');
    }

    _finishTrip(outcome) {
      this.state = 'result';
      this.audio.stopHorn();
      this.audio.updateEngine(0, false, false);
      this.audio.setWeatherAudio(this.weather, false);
      if (this.hornPrompt) this.hornPrompt.classList.add('hidden');

      const badge = document.getElementById('resultBadge');
      const title = document.getElementById('resultTitle');
      const sub = document.getElementById('resultSub');
      const starsEl = document.getElementById('resultStars');
      const rankEl = document.getElementById('resRank');

      const destName = this.direction === 'uphill' ? 'Bhimphedi Bazaar' : 'Suping Village';
      const origName = this.direction === 'uphill' ? 'Suping Village' : 'Bhimphedi Bazaar';
      const progress = Math.min(1, this.position / this.trackLength);
      const distKm = (progress * ROAD_CONST.DISPLAY_DISTANCE_KM).toFixed(2);

      if (outcome === 'arrived') {
        this.audio.playVictory();
        this.profile.recordTripCompletion(Math.round(this.elapsedSec));
        badge.textContent = 'ARRIVED SAFELY!';
        badge.classList.remove('fail');
        title.textContent = `Welcome to ${destName}`;
        sub.textContent = `Cargo delivered from ${origName} through Suping Gorge Camp.`;

        let stars = 1;
        if (this.cargoHealth >= 65) stars = 2;
        if (this.cargoHealth >= 88 && this.fuel >= 15) stars = 3;
        starsEl.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        rankEl.textContent =
          stars === 3 ? 'Makawanpur Highway Ustaad' : stars === 2 ? 'Steady Mountain Hauler' : 'Rookie Hill Driver';
      } else if (outcome === 'fuel') {
        badge.textContent = 'OUT OF FUEL';
        badge.classList.add('fail');
        title.textContent = 'Tank Empty on the Climb!';
        sub.textContent = 'Look for red fuel drums near Suping Gorge Camp next run.';
        starsEl.textContent = '☆☆☆';
        rankEl.textContent = 'Stranded Near Gorge';
      } else {
        badge.textContent = 'CARGO DAMAGED';
        badge.classList.add('fail');
        title.textContent = 'Too Many Hard Hits!';
        sub.textContent = 'Slow down on hairpin bends and honk for oncoming buses.';
        starsEl.textContent = '☆☆☆';
        rankEl.textContent = 'Needs Gentle Braking';
      }

      document.getElementById('resTime').textContent = this.profile.formatTime(this.elapsedSec);
      document.getElementById('resBest').textContent = this.profile.formatTime(this.profile.state.bestTimeSec);
      document.getElementById('resCargo').textContent = `${Math.round(this.cargoHealth)}%`;
      document.getElementById('resFuel').textContent = `${Math.round(this.fuel)}%`;
      document.getElementById('resHorns').textContent = String(this.safeHornsCount);
      document.getElementById('resDist').textContent = `${distKm} km`;

      this.resultModal.classList.remove('hidden');
    }

    _initRain() {
      this.rainDrops = [];
      for (let i = 0; i < 150; i++) {
        this.rainDrops.push({
          x: Math.random(),
          y: Math.random(),
          len: 12 + Math.random() * 18,
          speed: 0.9 + Math.random() * 0.7
        });
      }
    }

    _buildRoad() {
      this.segments = [];
      const total = ROAD_CONST.TOTAL_SEGMENTS;
      let lastY = 0;

      // Curated mountain road sections inspired by Suping → Gorge Camp → Bhimphedi
      for (let n = 0; n < total; n++) {
        const p = n / total;
        let curve = 0;
        let slope = 0;

        // Hairpin bends & scenic mountain geometry
        if (n > 20 && n < 75) { curve = 2.1; slope = 18; }
        else if (n >= 90 && n < 145) { curve = -2.8; slope = 26; }
        else if (n >= 165 && n < 215) { curve = 3.6; slope = 14; }
        else if (n >= 235 && n < 285) { curve = -2.1; slope = -16; }
        else if (n >= 295 && n < 340) { curve = 1.1; slope = 4; } // Suping Gorge Camp straighter village stretch
        else if (n >= 355 && n < 415) { curve = -3.9; slope = 28; } // Dramatic gorge hairpin
        else if (n >= 430 && n < 490) { curve = 3.3; slope = 20; }
        else if (n >= 505 && n < 555) { curve = -2.5; slope = -12; }
        else if (n >= 565 && n < 600) { curve = 1.4; slope = 6; }

        if (this.direction === 'downhill') {
          curve = -curve;
          slope = -slope * 0.85;
        }

        // Smooth sine blending for road undulation
        const nextY = lastY + slope * Math.sin((n / 18) * Math.PI * 0.25 + 0.65);

        const sprites = [];
        const isSupingStart = n >= 4 && n <= 26;
        const isGorgeCamp = n >= 292 && n <= 338;
        const isBhimphediEnd = n >= total - 38 && n <= total - 4;

        // Traditional red-mud / white-clay Nepali houses near villages & Suping Gorge Camp
        if ((isSupingStart || isGorgeCamp || isBhimphediEnd) && n % 6 === 0) {
          sprites.push({ source: 'house', offset: -1.48 - Math.random() * 0.35, scale: 1.0 + Math.random() * 0.2 });
          if (n % 12 === 0) {
            sprites.push({ source: 'house', offset: 1.52 + Math.random() * 0.35, scale: 0.95 + Math.random() * 0.2 });
          }
        }

        // Prayer flag arches spanning across the mountain highway at landmarks
        if (n === 14 || n === 296 || n === 334 || n === total - 18) {
          sprites.push({ source: 'prayerFlags', offset: 0, scale: 1 });
        }

        // Yellow Nepali roadside warning signs on approaching bends
        if (n === 16 || n === 158 || n === 348 || n === 424) {
          sprites.push({ source: 'sign', offset: -1.16, scale: 1, label: 'HORN PLEASE' });
        } else if (n === 84 || n === 228 || n === 498) {
          sprites.push({ source: 'sign', offset: 1.18, scale: 1, label: 'HAIRPIN' });
        } else if (n === 286) {
          sprites.push({ source: 'sign', offset: -1.18, scale: 1, label: 'GORGE CAMP' });
        } else if (n === total - 44) {
          sprites.push({
            source: 'sign',
            offset: -1.18,
            scale: 1,
            label: this.direction === 'uphill' ? 'BHIMPHEDI' : 'SUPING'
          });
        }

        // Refillable fuel drums placed along the road (especially Suping Gorge Camp)
        if (n === 160 || n === 314 || n === 465) {
          sprites.push({ source: 'fuelDrum', offset: -0.62, scale: 1, collected: false });
        }

        // Mileposts & stone parapet guardrails on hairpin cliffs
        if (Math.abs(curve) > 2.2 && n % 3 === 0) {
          sprites.push({ source: 'bollard', offset: curve > 0 ? -1.07 : 1.07, scale: 1 });
        }

        // Lush pines, rhododendron trees, & cliff boulders
        if (n % 2 === 0) {
          const leftKind = Math.random() < 0.78 ? 'tree' : 'boulder';
          sprites.push({
            source: leftKind,
            offset: -1.24 - Math.random() * 0.9,
            scale: 0.85 + Math.random() * 0.55,
            variant: Math.floor(Math.random() * 3)
          });
        }
        if (n % 2 === 1) {
          const rightKind = Math.random() < 0.7 ? 'tree' : 'boulder';
          sprites.push({
            source: rightKind,
            offset: 1.28 + Math.random() * 0.95,
            scale: 0.8 + Math.random() * 0.5,
            variant: Math.floor(Math.random() * 3)
          });
        }

        this.segments.push({
          index: n,
          p1: { world: { y: lastY, z: n * ROAD_CONST.SEGMENT_LENGTH }, camera: {}, screen: {} },
          p2: { world: { y: nextY, z: (n + 1) * ROAD_CONST.SEGMENT_LENGTH }, camera: {}, screen: {} },
          curve,
          sprites,
          isCamp: isGorgeCamp || isSupingStart || isBhimphediEnd,
          isHairpin: Math.abs(curve) > 2.5,
          progress: p,
          color: Math.floor(n / ROAD_CONST.RUMBLE_LENGTH) % 2 ? 'dark' : 'light'
        });

        lastY = nextY;
      }

      this.trackLength = this.segments.length * ROAD_CONST.SEGMENT_LENGTH;
    }

    _spawnTraffic() {
      this.traffic = [];
      const count = 13;
      const spacing = this.trackLength / (count + 2);
      for (let i = 1; i <= count; i++) {
        const isBus = i % 2 === 0;
        this.traffic.push({
          id: i,
          type: isBus ? 'bus' : 'bike',
          z: i * spacing + Math.random() * (spacing * 0.4),
          offset: isBus ? 0.42 : 0.48,
          targetOffset: isBus ? 0.42 : 0.48,
          speed: isBus ? 1750 + Math.random() * 600 : 2400 + Math.random() * 800,
          yielded: false,
          flashTimer: 0,
          color: ['#1f5f8b', '#1b7a53', '#c85b18', '#b52b27'][i % 4]
        });
      }
    }

    _findSegment(z) {
      const idx = Math.floor(z / ROAD_CONST.SEGMENT_LENGTH) % this.segments.length;
      return this.segments[(idx + this.segments.length) % this.segments.length];
    }

    _loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      this._update(dt);
      this._render();

      this._rafId = requestAnimationFrame((t) => this._loop(t));
    }

    _update(dt) {
      // Animate rain & subtle lightning even on title screen
      if (this.weather === 'rain') {
        this.rainDrops.forEach((d) => {
          d.y += d.speed * dt * 2.1;
          d.x -= dt * 0.28;
          if (d.y > 1.05 || d.x < -0.05) {
            d.y = -0.05;
            d.x = Math.random() * 1.15;
          }
        });
        if (this.lightningAlpha > 0) {
          this.lightningAlpha = Math.max(0, this.lightningAlpha - dt * 2.8);
        } else if (Math.random() < dt * 0.09) {
          this.lightningAlpha = 0.35;
        }
      } else {
        this.lightningAlpha = 0;
      }

      // Live scenic auto-cruise behind the title screen
      if (this.state === 'title') {
        this.demoCruiseTime += dt;
        this.speed = 3200;
        this.position = (this.position + this.speed * dt) % (this.trackLength * 0.85);
        const seg = this._findSegment(this.position);
        this.skyOffset += seg.curve * 0.14 * dt * 2;
        this.playerX = -0.25 + Math.sin(this.demoCruiseTime * 0.7) * 0.14;
        return;
      }

      if (this.state !== 'playing') return;

      // Read unified inputs from all 5 control methods
      const inp = this.controls.sample(dt);
      this.steerInput = inp.steer;
      this.isBraking = inp.brake;

      const playerSegment = this._findSegment(this.position);
      const speedRatio = this.speed / MAX_WORLD_SPEED;

      // Wet monsoon road slightly lowers grip & braking efficiency
      const grip = this.weather === 'rain' ? 0.82 : 1.0;

      // Acceleration / Braking / Reverse physics
      const accel = 4200 * (this.weather === 'rain' ? 0.92 : 1.0);
      const decel = 1900;
      const brakePower = 7200 * grip;

      if (inp.gas && this.fuel > 0) {
        this.speed += accel * dt;
      } else if (inp.brake) {
        if (this.speed > 120) {
          this.speed -= brakePower * dt;
        } else {
          // Engage reverse when stopped or nearly stopped
          this.speed = Math.max(MAX_REVERSE_SPEED, this.speed - 2800 * dt);
        }
      } else {
        // Engine braking / rolling drag
        if (this.speed > 0) this.speed = Math.max(0, this.speed - decel * dt);
        else if (this.speed < 0) this.speed = Math.min(0, this.speed + decel * 1.4 * dt);
      }

      // Slight uphill gravity resistance when climbing
      if (this.direction === 'uphill' && this.speed > 0) {
        this.speed = Math.max(0, this.speed - 320 * dt);
      }

      // Off-road gravel shoulder drag
      const offRoad = Math.abs(this.playerX) > 1.02;
      if (offRoad) {
        this.speed *= Math.pow(0.55, dt);
        if (Math.abs(this.speed) > 2200) {
          this.screenShake = Math.max(this.screenShake, 0.25);
        }
      }

      this.speed = Math.max(MAX_REVERSE_SPEED, Math.min(MAX_WORLD_SPEED, this.speed));

      // Compute Gear Indicator (R, N, 1, 2, 3, 4)
      const kmhSigned = (this.speed / MAX_WORLD_SPEED) * MAX_DISPLAY_KMH;
      if (kmhSigned < -2) this.gear = 'R';
      else if (Math.abs(kmhSigned) <= 2) this.gear = 'N';
      else if (kmhSigned < 19) this.gear = '1';
      else if (kmhSigned < 36) this.gear = '2';
      else if (kmhSigned < 54) this.gear = '3';
      else this.gear = '4';

      // Steering + centrifugal pull on mountain hairpin bends
      const steerDir = this.speed < -50 ? -1 : 1;
      const steerStrength = 1.95 * grip * Math.max(0.25, Math.min(1, Math.abs(this.speed) / 2600));
      this.playerX += inp.steer * steerStrength * steerDir * dt;
      this.playerX -= (playerSegment.curve * speedRatio * speedRatio) * 1.15 * dt;

      // Cliff / guardrail boundary collision
      if (this.playerX < -1.32 || this.playerX > 1.32) {
        this.playerX = Math.max(-1.32, Math.min(1.32, this.playerX));
        if (Math.abs(this.speed) > 1800 && this.hitCooldown <= 0) {
          this._applyImpact(6, 'Guardrail Scrape!');
          this.speed *= 0.62;
        }
      }

      // Advance truck position along road
      this.position = Math.max(0, this.position + this.speed * dt);
      this.skyOffset += playerSegment.curve * speedRatio * dt * 2.2;
      this.elapsedSec += dt;

      // Fuel consumption (faster under heavy throttle, gentle idling)
      if (inp.gas && this.fuel > 0) {
        this.fuel = Math.max(0, this.fuel - (0.72 + Math.abs(speedRatio) * 0.45) * dt);
      } else {
        this.fuel = Math.max(0, this.fuel - 0.1 * dt);
      }

      // Exhaust puffs
      if (Math.random() < (inp.gas ? 0.5 : 0.18)) {
        this.exhaustPuffs.push({
          x: -22 + (Math.random() - 0.5) * 6,
          y: -14,
          r: 4 + Math.random() * 5,
          life: 0.75
        });
      }
      this.exhaustPuffs.forEach((p) => {
        p.y -= 42 * dt;
        p.x -= this.steerInput * 28 * dt;
        p.r += 14 * dt;
        p.life -= dt * 1.35;
      });
      this.exhaustPuffs = this.exhaustPuffs.filter((p) => p.life > 0);

      // Update horn wave ripples & cooldowns
      if (this.isHonking) {
        this.hornRipplePhase += dt * 5;
        this.hornTimer = Math.max(this.hornTimer, 0.25);
      } else if (this.hornTimer > 0) {
        this.hornTimer = Math.max(0, this.hornTimer - dt);
        this.hornRipplePhase += dt * 5;
      }

      if (this.hitCooldown > 0) this.hitCooldown = Math.max(0, this.hitCooldown - dt);
      if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt * 2.4);

      // Collect fuel drums placed on the highway
      for (let i = 0; i < 4; i++) {
        const seg = this.segments[(playerSegment.index + i) % this.segments.length];
        if (!seg) continue;
        seg.sprites.forEach((sp) => {
          if (sp.source === 'fuelDrum' && !sp.collected) {
            if (Math.abs(this.playerX - sp.offset) < 0.48) {
              sp.collected = true;
              this.fuel = Math.min(100, this.fuel + 28);
              this.audio.playCheckpoint();
              this.showBanner('⛽ Fuel Drum Collected! +28%');
            }
          }
        });
      }

      // Update oncoming local traffic & check horn prompt / collisions
      let showHornAdvice = false;
      this.traffic.forEach((car) => {
        car.z -= car.speed * dt;
        if (car.z < 0) {
          car.z += this.trackLength;
          car.yielded = false;
          car.targetOffset = car.type === 'bus' ? 0.42 : 0.48;
          car.speed = car.type === 'bus' ? 1850 + Math.random() * 500 : 2500 + Math.random() * 700;
        }
        car.offset += (car.targetOffset - car.offset) * Math.min(1, dt * 4.5);
        if (car.flashTimer > 0) car.flashTimer = Math.max(0, car.flashTimer - dt);

        const dz = car.z - this.position;
        if (dz > 600 && dz < 10000 && !car.yielded) {
          showHornAdvice = true;
        }

        // Collision check with oncoming bus/bike
        if (dz > -140 && dz < 230 && this.hitCooldown <= 0) {
          const hitDist = car.type === 'bus' ? 0.56 : 0.36;
          if (Math.abs(this.playerX - car.offset) < hitDist) {
            const dmg = car.type === 'bus' ? 22 : 12;
            this._applyImpact(dmg, car.type === 'bus' ? 'Oncoming Bus Hit!' : 'Grazed Motorbike!');
            this.speed *= 0.25;
            this.playerX = Math.max(-1.15, this.playerX - 0.35);
          }
        }
      });

      if (this.hornPrompt) {
        this.hornPrompt.classList.toggle('hidden', !showHornAdvice);
      }

      // Midpoint checkpoint celebration: Suping Gorge Camp
      const progress = Math.min(1, this.position / this.trackLength);
      if (!this.gorgePassed && progress >= 0.48) {
        this.gorgePassed = true;
        this.fuel = Math.min(100, this.fuel + 22);
        this.audio.playCheckpoint();
        this.showBanner('⛺ Suping Gorge Camp • Fuel +22%', 2800);
      }

      // Audio engine RPM sync
      this.audio.updateEngine(speedRatio, inp.gas && this.fuel > 0, true);

      // Update HUD + live Leaflet GPS truck marker
      this._updateHUD(progress);
      this.routeMap.updateTruck(progress, this.direction);

      // Check end conditions
      if (progress >= 0.992) {
        this._finishTrip('arrived');
      } else if (this.cargoHealth <= 0) {
        this._finishTrip('wrecked');
      } else if (this.fuel <= 0 && Math.abs(this.speed) < 80) {
        this._finishTrip('fuel');
      }
    }

    _applyImpact(damage, msg) {
      this.cargoHealth = Math.max(0, this.cargoHealth - damage);
      this.hitCooldown = 1.1;
      this.screenShake = 0.85;
      this.audio.playImpact(damage / 22);
      if (this.damageFlash) {
        this.damageFlash.classList.add('show');
        setTimeout(() => this.damageFlash.classList.remove('show'), 180);
      }
      this.showBanner(`⚠️ ${msg} -${damage}% Cargo`, 1500);
    }

    _updateHUD(progress) {
      const kmh = Math.round(Math.abs(this.speed / MAX_WORLD_SPEED) * MAX_DISPLAY_KMH);
      const distKm = (progress * ROAD_CONST.DISPLAY_DISTANCE_KM).toFixed(2);

      if (this.hudSpeed) this.hudSpeed.textContent = String(kmh);
      if (this.hudGear) this.hudGear.textContent = this.gear;
      if (this.hudDistance) this.hudDistance.textContent = distKm;
      if (this.hudTimer) this.hudTimer.textContent = this.profile.formatTime(this.elapsedSec);
      if (this.hudProgressFill) this.hudProgressFill.style.width = `${(progress * 100).toFixed(1)}%`;

      if (this.hudNextCheckpoint) {
        const dest = this.direction === 'uphill' ? 'Bhimphedi Bazaar' : 'Suping Village';
        this.hudNextCheckpoint.textContent =
          progress < 0.48 ? 'Next: Suping Gorge Camp' : `Next: ${dest}`;
      }

      if (this.hudFuelFill) {
        this.hudFuelFill.style.width = `${Math.round(this.fuel)}%`;
        this.hudFuelFill.classList.toggle('low', this.fuel < 22);
      }
      if (this.hudFuelText) this.hudFuelText.textContent = `${Math.round(this.fuel)}%`;

      if (this.hudCargoFill) {
        this.hudCargoFill.style.width = `${Math.round(this.cargoHealth)}%`;
        this.hudCargoFill.classList.toggle('low', this.cargoHealth < 30);
      }
      if (this.hudCargoText) this.hudCargoText.textContent = `${Math.round(this.cargoHealth)}%`;
    }

    /* ========================================================================
       2.5D Rendering Pipeline
       ======================================================================== */
    _render() {
      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;

      ctx.save();
      if (this.screenShake > 0.01) {
        const sx = (Math.random() - 0.5) * 14 * this.screenShake;
        const sy = (Math.random() - 0.5) * 10 * this.screenShake;
        ctx.translate(sx, sy);
      }

      this._drawSkyAndMountains(ctx, w, h);
      this._drawRoad(ctx, w, h);
      this._drawHeadlightCones(ctx, w, h);
      this._drawHeroTruck(ctx, w, h);
      this._drawWeatherOverlay(ctx, w, h);

      ctx.restore();
    }

    _drawSkyAndMountains(ctx, w, h) {
      const horizonY = h * 0.47;

      // Sky gradient tailored to weather
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      if (this.weather === 'rain') {
        sky.addColorStop(0, '#1e2c36');
        sky.addColorStop(0.55, '#3b4f5c');
        sky.addColorStop(1, '#5d7078');
      } else if (this.weather === 'foggy') {
        sky.addColorStop(0, '#6a7f86');
        sky.addColorStop(0.55, '#9cb0b2');
        sky.addColorStop(1, '#cfd9d5');
      } else {
        sky.addColorStop(0, '#1e5c8a');
        sky.addColorStop(0.5, '#59a5c7');
        sky.addColorStop(1, '#e8e0b8');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY + 40);

      // Sun disc in sunny weather
      if (this.weather === 'sunny') {
        const sunX = w * 0.72 - ((this.skyOffset * 18) % (w * 0.4));
        const sunY = horizonY * 0.36;
        const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 96);
        glow.addColorStop(0, 'rgba(255, 246, 200, 0.95)');
        glow.addColorStop(0.3, 'rgba(255, 214, 120, 0.42)');
        glow.addColorStop(1, 'rgba(255, 214, 120, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(sunX, sunY, 96, 0, Math.PI * 2);
        ctx.fill();
      }

      // Far snow-dusted Himalayan silhouettes (subtle in fog/rain)
      const shiftFar = (this.skyOffset * 28) % w;
      ctx.save();
      ctx.fillStyle =
        this.weather === 'sunny'
          ? 'rgba(232, 241, 248, 0.85)'
          : this.weather === 'foggy'
            ? 'rgba(182, 198, 200, 0.48)'
            : 'rgba(68, 86, 98, 0.55)';
      this._drawRidge(ctx, w, horizonY - 26, shiftFar, 78, 0.0045, 1.2);
      ctx.restore();

      // Mid-ground Makawanpur green terraced foothills
      const shiftMid = (this.skyOffset * 58) % w;
      ctx.fillStyle =
        this.weather === 'sunny' ? '#2c6540' : this.weather === 'foggy' ? '#5e7e73' : '#254239';
      this._drawRidge(ctx, w, horizonY + 8, shiftMid, 52, 0.0068, 2.4);

      // Subtle terraced agriculture stripes on foothills
      ctx.save();
      ctx.strokeStyle =
        this.weather === 'sunny' ? 'rgba(154, 196, 98, 0.24)' : 'rgba(210, 224, 215, 0.1)';
      ctx.lineWidth = 2;
      for (let t = 0; t < 4; t++) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 28) {
          const y =
            horizonY -
            6 +
            t * 9 +
            Math.sin((x + shiftMid) * 0.0068 + 2.4) * 14;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Lower valley base fill below horizon
      ctx.fillStyle =
        this.weather === 'sunny' ? '#244d31' : this.weather === 'foggy' ? '#657d75' : '#1b3029';
      ctx.fillRect(0, horizonY, w, h - horizonY);
    }

    _drawRidge(ctx, w, baseY, offset, amp, freq, phase) {
      ctx.beginPath();
      ctx.moveTo(0, baseY + 120);
      for (let x = 0; x <= w + 20; x += 18) {
        const px = x + offset;
        const y =
          baseY -
          Math.abs(Math.sin(px * freq + phase)) * amp -
          Math.abs(Math.cos(px * freq * 2.1)) * (amp * 0.35);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, baseY + 120);
      ctx.closePath();
      ctx.fill();
    }

    _project(p, cameraX, cameraY, cameraZ, width, height) {
      p.camera.x = (p.world.x || 0) - cameraX;
      p.camera.y = (p.world.y || 0) - cameraY;
      p.camera.z = (p.world.z || 0) - cameraZ;
      const denom = Math.max(1, p.camera.z);
      p.screen.scale = ROAD_CONST.CAMERA_DEPTH / denom;
      p.screen.x = Math.round(width / 2 + (p.screen.scale * p.camera.x * width) / 2);
      p.screen.y = Math.round(height * 0.48 - (p.screen.scale * p.camera.y * height) / 2);
      p.screen.w = Math.round((p.screen.scale * ROAD_CONST.ROAD_WIDTH * width) / 2);
    }

    _drawRoad(ctx, w, h) {
      const baseSegment = this._findSegment(this.position);
      const basePercent = (this.position % ROAD_CONST.SEGMENT_LENGTH) / ROAD_CONST.SEGMENT_LENGTH;
      const playerY =
        baseSegment.p1.world.y +
        (baseSegment.p2.world.y - baseSegment.p1.world.y) * basePercent;

      let maxY = h;
      let x = 0;
      let dx = -(baseSegment.curve * basePercent);

      const drawList = [];

      // Forward pass: project & draw road polygons from near to far
      for (let n = 0; n < ROAD_CONST.DRAW_DISTANCE; n++) {
        const segIdx = baseSegment.index + n;
        if (segIdx >= this.segments.length) break;
        const seg = this.segments[segIdx];
        seg.clip = maxY;

        this._project(
          seg.p1,
          this.playerX * ROAD_CONST.ROAD_WIDTH - x,
          playerY + ROAD_CONST.CAMERA_HEIGHT,
          this.position,
          w,
          h
        );
        this._project(
          seg.p2,
          this.playerX * ROAD_CONST.ROAD_WIDTH - x - dx,
          playerY + ROAD_CONST.CAMERA_HEIGHT,
          this.position,
          w,
          h
        );

        x += dx;
        dx += seg.curve;

        if (seg.p1.camera.z <= ROAD_CONST.CAMERA_DEPTH || seg.p2.screen.y >= maxY || seg.p2.screen.y >= seg.p1.screen.y) {
          continue;
        }

        this._drawSegmentPolygon(ctx, w, seg);
        maxY = seg.p2.screen.y;
        drawList.push(seg);
      }

      // Bucket traffic onto matching visible segments
      const trafficBySeg = new Map();
      this.traffic.forEach((car) => {
        const sIdx = Math.floor(car.z / ROAD_CONST.SEGMENT_LENGTH);
        if (!trafficBySeg.has(sIdx)) trafficBySeg.set(sIdx, []);
        trafficBySeg.get(sIdx).push(car);
      });

      // Back-to-front pass for sprites & oncoming vehicles
      for (let i = drawList.length - 1; i >= 0; i--) {
        const seg = drawList[i];
        const scale = seg.p1.screen.scale;
        const roadHalfW = seg.p1.screen.w;
        const fogFactor = this._fogFactor(i / ROAD_CONST.DRAW_DISTANCE);
        // Scale sprites/traffic proportionally to projected road half-width (true perspective size)
        const objBase = roadHalfW * 1.05;

        // Roadside scenery sprites
        seg.sprites.forEach((sp) => {
          if (sp.collected) return;
          const sx = seg.p1.screen.x + scale * sp.offset * ROAD_CONST.ROAD_WIDTH * (w / 2);
          const sy = seg.p1.screen.y;
          const spBase = sp.source === 'prayerFlags' ? roadHalfW * 1.18 : objBase;
          this._drawSprite(ctx, sp, sx, sy, spBase, seg.clip, fogFactor);
        });

        // Traffic vehicles
        const carsHere = trafficBySeg.get(seg.index);
        if (carsHere) {
          carsHere.forEach((car) => {
            const cx = seg.p1.screen.x + scale * car.offset * ROAD_CONST.ROAD_WIDTH * (w / 2);
            const cy = seg.p1.screen.y;
            this._drawOncomingVehicle(ctx, car, cx, cy, objBase * 0.92, seg.clip, fogFactor);
          });
        }
      }
    }

    _fogFactor(distRatio) {
      const density = this.weather === 'foggy' ? 4.4 : this.weather === 'rain' ? 2.5 : 1.15;
      return Math.max(0, Math.min(1, 1 - Math.exp(-Math.pow(distRatio * density, 2))));
    }

    _drawSegmentPolygon(ctx, w, seg) {
      const p1 = seg.p1.screen;
      const p2 = seg.p2.screen;
      const isDark = seg.color === 'dark';

      // Lush terraced grass / hillside colors
      const grassCol =
        this.weather === 'sunny'
          ? isDark ? '#2a6b3b' : '#327b44'
          : this.weather === 'foggy'
            ? isDark ? '#4d6f5d' : '#577b67'
            : isDark ? '#1e4232' : '#254e3c';

      const roadCol =
        this.weather === 'rain'
          ? isDark ? '#2d3236' : '#353b40'
          : isDark ? '#444647' : '#4e5051';

      const rumbleCol = isDark ? '#d94e28' : '#f1e8d6';

      // Terrain band
      ctx.fillStyle = grassCol;
      ctx.fillRect(0, p2.y, w, p1.y - p2.y + 1);

      // Stone cliff terrace edge accent on left mountain side
      ctx.fillStyle = isDark ? 'rgba(92, 74, 52, 0.35)' : 'rgba(116, 94, 66, 0.25)';
      ctx.fillRect(0, p2.y, Math.max(0, p2.x - p2.w * 1.15), p1.y - p2.y + 1);

      // Gravel shoulder / rumble strips
      const r1 = p1.w * 1.12;
      const r2 = p2.w * 1.12;
      this._fillTrap(ctx, p1.x, p1.y, r1, p2.x, p2.y, r2, rumbleCol);

      // Asphalt surface
      this._fillTrap(ctx, p1.x, p1.y, p1.w, p2.x, p2.y, p2.w, roadCol);

      // Subtle wet sheen in Monsoon Rain
      if (this.weather === 'rain' && isDark) {
        this._fillTrap(ctx, p1.x, p1.y, p1.w * 0.72, p2.x, p2.y, p2.w * 0.72, 'rgba(160, 200, 220, 0.08)');
      }

      // Dashed yellow center divider (mountain road marking)
      if (isDark) {
        const lw1 = Math.max(1.5, p1.w * 0.025);
        const lw2 = Math.max(1.2, p2.w * 0.025);
        this._fillTrap(ctx, p1.x, p1.y, lw1, p2.x, p2.y, lw2, '#f4a623');
      }

      // Distance fog tint blended over each segment
      const distRatio = (seg.p1.camera.z / (ROAD_CONST.DRAW_DISTANCE * ROAD_CONST.SEGMENT_LENGTH));
      const fog = this._fogFactor(distRatio);
      if (fog > 0.04) {
        const fogRGB =
          this.weather === 'foggy'
            ? `rgba(204, 214, 210, ${(fog * 0.92).toFixed(2)})`
            : this.weather === 'rain'
              ? `rgba(74, 92, 102, ${(fog * 0.72).toFixed(2)})`
              : `rgba(216, 226, 222, ${(fog * 0.34).toFixed(2)})`;
        ctx.fillStyle = fogRGB;
        ctx.fillRect(0, p2.y, w, p1.y - p2.y + 1);
      }
    }

    _fillTrap(ctx, x1, y1, w1, x2, y2, w2, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x1 - w1, y1 + 0.8);
      ctx.lineTo(x2 - w2, y2 - 0.8);
      ctx.lineTo(x2 + w2, y2 - 0.8);
      ctx.lineTo(x1 + w1, y1 + 0.8);
      ctx.closePath();
      ctx.fill();
    }

    _drawSprite(ctx, sp, sx, sy, sBase, clipY, fog) {
      if (sBase < 4 || sy > clipY + 180) return;
      const scale = sBase * (sp.scale || 1);
      if (scale > 3400) return;

      ctx.save();
      if (clipY < this.height - 2) {
        ctx.beginPath();
        ctx.rect(0, 0, this.width, clipY + 6);
        ctx.clip();
      }
      ctx.translate(sx, sy);
      ctx.globalAlpha = Math.max(0.2, 1 - fog * 0.72);

      switch (sp.source) {
        case 'house':
          this._drawNepaliHouse(ctx, scale);
          break;
        case 'tree':
          this._drawHillTree(ctx, scale, sp.variant || 0);
          break;
        case 'boulder':
          this._drawBoulder(ctx, scale);
          break;
        case 'bollard':
          this._drawBollard(ctx, scale);
          break;
        case 'sign':
          this._drawRoadSign(ctx, scale, sp.label || 'HORN');
          break;
        case 'prayerFlags':
          this._drawPrayerFlags(ctx, scale);
          break;
        case 'fuelDrum':
          this._drawFuelDrum(ctx, scale);
          break;
      }
      ctx.restore();
    }

    /**
     * Traditional Nepali red-mud / white-clay house (Makawanpur / Suping Gorge style)
     */
    _drawNepaliHouse(ctx, s) {
      const w = s * 0.56;
      const h = s * 0.42;
      // Upper white-clay plastered wall
      ctx.fillStyle = '#efe6d2';
      ctx.fillRect(-w / 2, -h, w, h);
      // Lower iconic red-mud (rato mato) dado band
      ctx.fillStyle = '#a8432b';
      ctx.fillRect(-w / 2, -h * 0.4, w, h * 0.4);
      // Pitched slate / corrugated tin roof
      ctx.fillStyle = '#4c575e';
      ctx.beginPath();
      ctx.moveTo(-w * 0.62, -h + 2);
      ctx.lineTo(0, -h * 1.48);
      ctx.lineTo(w * 0.62, -h + 2);
      ctx.closePath();
      ctx.fill();
      // Roof highlight ridge
      ctx.strokeStyle = '#7b878f';
      ctx.lineWidth = Math.max(1, s * 0.015);
      ctx.beginPath();
      ctx.moveTo(-w * 0.6, -h + 2);
      ctx.lineTo(0, -h * 1.46);
      ctx.lineTo(w * 0.6, -h + 2);
      ctx.stroke();
      // Carved wooden doorway & windows
      ctx.fillStyle = '#4a2e1a';
      ctx.fillRect(-w * 0.1, -h * 0.34, w * 0.2, h * 0.34);
      ctx.fillStyle = '#332014';
      ctx.fillRect(-w * 0.35, -h * 0.72, w * 0.16, h * 0.18);
      ctx.fillRect(w * 0.19, -h * 0.72, w * 0.16, h * 0.18);
      // Warm interior window glow in foggy/rainy weather
      if (this.weather !== 'sunny') {
        ctx.fillStyle = 'rgba(255, 204, 102, 0.78)';
        ctx.fillRect(-w * 0.33, -h * 0.7, w * 0.12, h * 0.14);
        ctx.fillRect(w * 0.21, -h * 0.7, w * 0.12, h * 0.14);
      }
    }

    _drawHillTree(ctx, s, variant) {
      const trunkW = Math.max(2, s * 0.05);
      const trunkH = s * 0.22;
      ctx.fillStyle = '#4a3525';
      ctx.fillRect(-trunkW / 2, -trunkH, trunkW, trunkH);

      const foliage = variant === 2 ? '#235e37' : variant === 1 ? '#2f7242' : '#1e5230';
      ctx.fillStyle = foliage;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.88);
      ctx.lineTo(-s * 0.28, -s * 0.2);
      ctx.lineTo(s * 0.28, -s * 0.2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#357e49';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.96);
      ctx.lineTo(-s * 0.2, -s * 0.45);
      ctx.lineTo(s * 0.2, -s * 0.45);
      ctx.closePath();
      ctx.fill();

      // Occasional Nepali rhododendron (Laliguras) crimson blossoms
      if (variant === 1 && s > 18) {
        ctx.fillStyle = '#d9382e';
        ctx.beginPath();
        ctx.arc(-s * 0.07, -s * 0.56, Math.max(1.5, s * 0.032), 0, Math.PI * 2);
        ctx.arc(s * 0.08, -s * 0.48, Math.max(1.5, s * 0.028), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawBoulder(ctx, s) {
      ctx.fillStyle = '#6c6861';
      ctx.beginPath();
      ctx.moveTo(-s * 0.24, 0);
      ctx.lineTo(-s * 0.2, -s * 0.19);
      ctx.lineTo(0, -s * 0.26);
      ctx.lineTo(s * 0.24, -s * 0.15);
      ctx.lineTo(s * 0.26, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8b857b';
      ctx.beginPath();
      ctx.moveTo(-s * 0.12, -s * 0.21);
      ctx.lineTo(0, -s * 0.26);
      ctx.lineTo(s * 0.12, -s * 0.15);
      ctx.lineTo(-s * 0.08, -s * 0.1);
      ctx.closePath();
      ctx.fill();
    }

    _drawBollard(ctx, s) {
      const bw = Math.max(2, s * 0.07);
      const bh = Math.max(4, s * 0.18);
      ctx.fillStyle = '#ebe6d8';
      ctx.fillRect(-bw / 2, -bh, bw, bh);
      ctx.fillStyle = '#d94e28';
      ctx.fillRect(-bw / 2, -bh, bw, bh * 0.38);
    }

    _drawRoadSign(ctx, s, label) {
      const poleW = Math.max(1.5, s * 0.026);
      ctx.fillStyle = '#5c5c5c';
      ctx.fillRect(-poleW / 2, -s * 0.46, poleW, s * 0.46);

      const bw = s * 0.34;
      const bh = s * 0.17;
      ctx.fillStyle = '#f4b41a';
      ctx.strokeStyle = '#1b1a16';
      ctx.lineWidth = Math.max(1, s * 0.016);
      ctx.fillRect(-bw / 2, -s * 0.62, bw, bh);
      ctx.strokeRect(-bw / 2, -s * 0.62, bw, bh);

      if (s > 36) {
        ctx.fillStyle = '#1b1a16';
        ctx.font = `800 ${Math.max(7, Math.round(s * 0.048))}px "Barlow Condensed", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, -s * 0.535);
      }
    }

    _drawPrayerFlags(ctx, s) {
      const half = s * 0.95;
      const topY = -s * 0.68;
      // Bamboo poles
      ctx.fillStyle = '#6c5132';
      ctx.fillRect(-half, topY, Math.max(2, s * 0.03), -topY);
      ctx.fillRect(half - Math.max(2, s * 0.03), topY, Math.max(2, s * 0.03), -topY);

      const colors = ['#1e66b8', '#f7f3e9', '#d94e28', '#2f9b53', '#f4c223'];
      const count = 12;
      ctx.strokeStyle = 'rgba(247, 243, 233, 0.7)';
      ctx.lineWidth = Math.max(1, s * 0.01);
      ctx.beginPath();
      ctx.moveTo(-half, topY + s * 0.04);
      ctx.quadraticCurveTo(0, topY + s * 0.19, half, topY + s * 0.04);
      ctx.stroke();

      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const fx = -half + t * half * 2;
        const sag = 4 * t * (1 - t) * s * 0.15;
        const fy = topY + s * 0.04 + sag;
        const fw = (half * 2) / (count * 1.45);
        const fh = s * 0.085;
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(fx - fw / 2, fy, fw, fh);
      }
    }

    _drawFuelDrum(ctx, s) {
      const dw = Math.max(5, s * 0.13);
      const dh = Math.max(7, s * 0.19);
      ctx.fillStyle = '#d9382e';
      ctx.fillRect(-dw / 2, -dh, dw, dh);
      ctx.fillStyle = '#f4c223';
      ctx.fillRect(-dw / 2, -dh * 0.65, dw, dh * 0.25);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1, s * 0.01);
      ctx.strokeRect(-dw / 2, -dh, dw, dh);
    }

    _drawOncomingVehicle(ctx, car, cx, cy, sBase, clipY, fog) {
      if (sBase < 2 || cy > clipY + 80) return;
      ctx.save();
      if (clipY < this.height) {
        ctx.beginPath();
        ctx.rect(0, 0, this.width, clipY);
        ctx.clip();
      }
      ctx.translate(cx, cy);
      ctx.globalAlpha = Math.max(0.22, 1 - fog * 0.7);

      if (car.type === 'bus') {
        const bw = sBase * 0.42;
        const bh = sBase * 0.42;
        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(-bw * 0.54, -bh * 0.06, bw * 1.08, bh * 0.12);
        // Wheels
        ctx.fillStyle = '#141414';
        ctx.fillRect(-bw * 0.44, -bh * 0.14, bw * 0.18, bh * 0.14);
        ctx.fillRect(bw * 0.26, -bh * 0.14, bw * 0.18, bh * 0.14);
        // Body (local Nepali bus)
        ctx.fillStyle = car.color;
        ctx.fillRect(-bw / 2, -bh * 0.96, bw, bh * 0.84);
        // Yellow stripe
        ctx.fillStyle = '#f4a623';
        ctx.fillRect(-bw / 2, -bh * 0.48, bw, bh * 0.1);
        // Roof luggage rack
        ctx.fillStyle = '#c89b54';
        ctx.fillRect(-bw * 0.36, -bh * 1.08, bw * 0.72, bh * 0.12);
        // Windshield
        ctx.fillStyle = '#a8d5e5';
        ctx.fillRect(-bw * 0.42, -bh * 0.86, bw * 0.84, bh * 0.28);
        // Headlights (brighter when yielding flash!)
        const lampCol = car.flashTimer > 0 ? '#fffbe0' : '#ffe082';
        ctx.fillStyle = lampCol;
        ctx.beginPath();
        ctx.arc(-bw * 0.34, -bh * 0.26, Math.max(2, bw * 0.09), 0, Math.PI * 2);
        ctx.arc(bw * 0.34, -bh * 0.26, Math.max(2, bw * 0.09), 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Local mountain motorbike
        const mw = sBase * 0.14;
        const mh = sBase * 0.26;
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(-mw * 0.2, -mh * 0.45, mw * 0.4, mh * 0.45);
        ctx.fillStyle = '#d94e28';
        ctx.fillRect(-mw * 0.4, -mh * 0.78, mw * 0.8, mh * 0.42);
        // Rider helmet
        ctx.fillStyle = '#f7f3e9';
        ctx.beginPath();
        ctx.arc(0, -mh * 0.92, Math.max(2.5, mw * 0.36), 0, Math.PI * 2);
        ctx.fill();
        // Round headlamp
        ctx.fillStyle = car.flashTimer > 0 ? '#ffffff' : '#ffe27a';
        ctx.beginPath();
        ctx.arc(0, -mh * 0.56, Math.max(2, mw * 0.26), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawHeadlightCones(ctx, w, h) {
      if (!this.headlightsOn) return;
      const baseX = w / 2;
      const baseY = h * 0.79;
      const alpha = this.weather === 'sunny' ? 0.11 : this.weather === 'foggy' ? 0.28 : 0.24;

      ctx.save();
      const grad = ctx.createLinearGradient(baseX, baseY, baseX, h * 0.45);
      grad.addColorStop(0, `rgba(255, 240, 178, ${alpha})`);
      grad.addColorStop(1, 'rgba(255, 240, 178, 0)');
      ctx.fillStyle = grad;

      // Left beam
      ctx.beginPath();
      ctx.moveTo(baseX - 48, baseY);
      ctx.lineTo(baseX - 180, h * 0.46);
      ctx.lineTo(baseX - 12, h * 0.46);
      ctx.closePath();
      ctx.fill();

      // Right beam
      ctx.beginPath();
      ctx.moveTo(baseX + 48, baseY);
      ctx.lineTo(baseX + 12, h * 0.46);
      ctx.lineTo(baseX + 180, h * 0.46);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    /**
     * Render iconic colorful Nepali Cargo Truck (rear 3/4 view)
     */
    _drawHeroTruck(ctx, w, h) {
      const mobileScale = Math.min(1, w / 520);
      const scale = 0.78 + mobileScale * 0.28;
      const bounce =
        Math.sin(this.position * 0.018) * (Math.abs(this.speed) > 120 ? 3.2 : 0.6);
      const tx = w / 2;
      const ty = h - (w < 780 ? 228 : 202) + bounce;

      ctx.save();
      ctx.translate(tx, ty);
      ctx.scale(scale, scale);

      // Gentle roll lean when steering around mountain curves
      ctx.rotate(this.steerInput * 0.065);

      // Horn acoustic wave ripples
      if (this.hornTimer > 0) {
        for (let r = 0; r < 2; r++) {
          const ph = (this.hornRipplePhase + r * 0.5) % 1;
          ctx.strokeStyle = `rgba(244, 166, 35, ${(1 - ph) * 0.75})`;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(0, -108, 42 + ph * 85, Math.PI * 1.15, Math.PI * 1.85);
          ctx.stroke();
        }
      }

      // Ground contact shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.ellipse(0, 12, 92, 18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Exhaust smoke puffs
      this.exhaustPuffs.forEach((p) => {
        ctx.fillStyle = `rgba(180, 185, 182, ${(p.life * 0.36).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x - 42, p.y + 8, p.r, 0, Math.PI * 2);
        ctx.fill();
      });

      // Heavy dual rear tires
      ctx.fillStyle = '#141615';
      ctx.fillRect(-76, -24, 30, 34);
      ctx.fillRect(46, -24, 30, 34);

      // Nepali painted mudflaps
      ctx.fillStyle = '#1f2321';
      ctx.fillRect(-74, 0, 26, 12);
      ctx.fillRect(48, 0, 26, 12);
      ctx.fillStyle = '#f4a623';
      ctx.fillRect(-70, 5, 18, 3);
      ctx.fillRect(52, 5, 18, 3);

      // Main chassis & lower vermilion bumper
      ctx.fillStyle = '#c43e1d';
      ctx.fillRect(-82, -24, 164, 24);
      ctx.fillStyle = '#f4a623';
      ctx.fillRect(-82, -24, 164, 5);

      // Arched wooden Nepali cargo bed
      ctx.fillStyle = '#2d7a47'; // Emerald base panel
      ctx.fillRect(-78, -112, 156, 88);
      // Saffron & vermilion decorative frame bands
      ctx.fillStyle = '#e58e1f';
      ctx.fillRect(-78, -112, 156, 14);
      ctx.fillRect(-78, -46, 156, 14);
      ctx.fillStyle = '#d94e28';
      ctx.fillRect(-78, -112, 10, 88);
      ctx.fillRect(68, -112, 10, 88);

      // Iconic arched tarpaulin cargo dome
      ctx.fillStyle = '#245d8f';
      ctx.beginPath();
      ctx.moveTo(-74, -112);
      ctx.quadraticCurveTo(0, -162, 74, -112);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f4a623';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-58, -112);
      ctx.quadraticCurveTo(0, -148, 58, -112);
      ctx.stroke();

      // Rear marigold garland (toran) decoration across tailgate
      const garlandColors = ['#f4a623', '#ff6e1f', '#ffd24c'];
      for (let i = -5; i <= 5; i++) {
        ctx.fillStyle = garlandColors[Math.abs(i) % garlandColors.length];
        const gx = i * 12;
        const gy = -98 + Math.abs(i) * -0.4 + Math.cos(i * 0.5) * 4;
        ctx.beginPath();
        ctx.arc(gx, gy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Traditional "HORN PLEASE" folk-art plate
      ctx.fillStyle = '#f7ebd0';
      ctx.fillRect(-48, -82, 96, 22);
      ctx.strokeStyle = '#9c2b17';
      ctx.lineWidth = 2;
      ctx.strokeRect(-48, -82, 96, 22);
      ctx.fillStyle = '#9c2b17';
      ctx.font = '800 12px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('HORN PLEASE', 0, -70);

      // License plate (Bagmati / Makawanpur)
      ctx.fillStyle = '#181818';
      ctx.fillRect(-28, -19, 56, 14);
      ctx.fillStyle = '#f7f3e9';
      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.fillText('BA 2 KHA', 0, -12);

      // Side mirrors peeking out from cab
      ctx.fillStyle = '#1d1e1d';
      ctx.fillRect(-94, -106, 12, 22);
      ctx.fillRect(82, -106, 12, 22);

      // Brake lights (glow bright red when braking!)
      const brakeGlow = this.isBraking || this.speed < -50;
      ctx.fillStyle = brakeGlow ? '#ff2a2a' : '#801717';
      ctx.fillRect(-74, -20, 22, 10);
      ctx.fillRect(52, -20, 22, 10);
      if (brakeGlow) {
        ctx.shadowColor = '#ff2a2a';
        ctx.shadowBlur = 16;
        ctx.fillRect(-74, -20, 22, 10);
        ctx.fillRect(52, -20, 22, 10);
        ctx.shadowBlur = 0;
      }

      // White reverse lights
      if (this.speed < -50) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-50, -20, 12, 10);
        ctx.fillRect(38, -20, 12, 10);
      }

      ctx.restore();
    }

    _drawWeatherOverlay(ctx, w, h) {
      if (this.weather === 'rain') {
        ctx.save();
        ctx.strokeStyle = 'rgba(205, 226, 240, 0.5)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        this.rainDrops.forEach((d) => {
          const x = d.x * w;
          const y = d.y * h;
          ctx.moveTo(x, y);
          ctx.lineTo(x - 6, y + d.len);
        });
        ctx.stroke();

        if (this.lightningAlpha > 0) {
          ctx.fillStyle = `rgba(230, 242, 255, ${this.lightningAlpha.toFixed(2)})`;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.restore();
      } else if (this.weather === 'foggy') {
        const mist = ctx.createLinearGradient(0, h * 0.28, 0, h * 0.72);
        mist.addColorStop(0, 'rgba(205, 216, 212, 0.36)');
        mist.addColorStop(0.5, 'rgba(205, 216, 212, 0.14)');
        mist.addColorStop(1, 'rgba(205, 216, 212, 0)');
        ctx.fillStyle = mist;
        ctx.fillRect(0, h * 0.2, w, h * 0.52);
      }
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    global.truckGame = new TruckGame();
  });
})(window);
