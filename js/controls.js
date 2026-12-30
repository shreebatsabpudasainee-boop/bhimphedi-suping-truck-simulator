/**
 * js/controls.js — Simultaneous & Switchable Control System
 * Supports:
 * 1. On-Screen Rotatable Steering Wheel (touch/mouse drag with auto-center spring)
 * 2. Touch / Arrow Buttons (Left, Right, Gas, Brake/Reverse)
 * 3. Swipe Controls (drag left/right anywhere on road canvas)
 * 4. Tilt / Gyroscope (DeviceOrientationEvent with explicit iOS Safari permission button)
 * 5. Keyboard (WASD / Arrow Keys, Space for Horn, L for Headlights, P for Pause, M for Map)
 */
(function (global) {
  'use strict';

  class ControlManager {
    constructor(canvas, callbacks) {
      this.canvas = canvas;
      this.callbacks = callbacks || {};
      this.mode = 'wheel';

      // Raw active input sources
      this.keys = {
        left: false,
        right: false,
        gas: false,
        brake: false,
        horn: false
      };

      this.touchButtons = {
        left: false,
        right: false,
        gas: false,
        brake: false
      };

      // Steering wheel state
      this.wheelDragging = false;
      this.wheelAngle = 0; // -120..+120 deg
      this.wheelPointerId = null;
      this.wheelPrevPointerAngle = 0;

      // Swipe steering state
      this.swipeActive = false;
      this.swipePointerId = null;
      this.swipeStartX = 0;
      this.swipeSteer = 0; // -1..1

      // Tilt / Gyroscope state
      this.tiltSupported = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
      const isTouchIOS =
        typeof navigator !== 'undefined' &&
        (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
      this.tiltPermissionNeeded =
        this.tiltSupported && isTouchIOS && typeof DeviceOrientationEvent.requestPermission === 'function';
      this.tiltGranted = this.tiltSupported && !this.tiltPermissionNeeded;
      this.tiltListening = false;
      this.tiltZeroGamma = 0;
      this.tiltRawAngle = 0;
      this.tiltSteer = 0;

      // Cached DOM
      this.wheelEl = document.getElementById('steeringWheel');
      this.wheelWrap = document.getElementById('ctrlWheelWrap');
      this.arrowsWrap = document.getElementById('ctrlArrowsWrap');
      this.swipeWrap = document.getElementById('ctrlSwipeWrap');
      this.tiltWrap = document.getElementById('ctrlTiltWrap');

      this.btnTiltPerm = document.getElementById('btnTiltPermission');
      this.btnModalTiltPerm = document.getElementById('btnModalTiltPerm');
      this.btnTiltCalibrate = document.getElementById('btnTiltCalibrate');
      this.tiltBubble = document.getElementById('tiltBubble');
      this.tiltStatus = document.getElementById('tiltStatus');

      this.swipeIndicator = document.getElementById('swipeIndicator');
      this.swipeValue = document.getElementById('swipeValue');

      this._bindKeyboard();
      this._bindWheel();
      this._bindTouchButtons();
      this._bindSwipe();
      this._bindTilt();
      this._bindSwitchTabs();
      this.setMode('wheel');
    }

    _bindSwitchTabs() {
      document.querySelectorAll('[data-ctrl]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextMode = btn.getAttribute('data-ctrl');
          this.setMode(nextMode);
          if (this.callbacks.onModeChange) this.callbacks.onModeChange(nextMode);
        });
      });
    }

    setMode(mode) {
      const valid = ['wheel', 'arrows', 'swipe', 'tilt'];
      this.mode = valid.includes(mode) ? mode : 'wheel';

      // Sync active tabs across HUD, Home, and Profile Modal
      document.querySelectorAll('[data-ctrl]').forEach((btn) => {
        const active = btn.getAttribute('data-ctrl') === this.mode;
        btn.classList.toggle('active', active);
        if (btn.getAttribute('role') === 'tab') {
          btn.setAttribute('aria-selected', String(active));
        }
      });

      if (this.wheelWrap) this.wheelWrap.classList.toggle('active', this.mode === 'wheel');
      if (this.arrowsWrap) this.arrowsWrap.classList.toggle('active', this.mode === 'arrows');
      if (this.swipeWrap) this.swipeWrap.classList.toggle('active', this.mode === 'swipe');
      if (this.tiltWrap) this.tiltWrap.classList.toggle('active', this.mode === 'tilt');

      // Show iOS Safari Tilt Permission button when needed
      const showPermBtn = this.mode === 'tilt' && this.tiltPermissionNeeded && !this.tiltGranted;
      if (this.btnTiltPerm) this.btnTiltPerm.classList.toggle('hidden', !showPermBtn);
      if (this.btnModalTiltPerm) {
        this.btnModalTiltPerm.classList.toggle('hidden', !(this.tiltPermissionNeeded && !this.tiltGranted));
      }

      if (this.mode === 'tilt') {
        if (this.tiltGranted) {
          this._startTiltListener();
        } else if (this.tiltStatus) {
          this.tiltStatus.textContent = this.tiltPermissionNeeded
            ? 'Tap Enable Tilt Permission'
            : 'Gyroscope unavailable on desktop';
        }
      }
    }

    _bindKeyboard() {
      window.addEventListener('keydown', (e) => {
        // Ignore keybinds while typing inside a text input
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;

        const code = e.code;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
          e.preventDefault();
        }

        if (code === 'ArrowLeft' || code === 'KeyA') this.keys.left = true;
        if (code === 'ArrowRight' || code === 'KeyD') this.keys.right = true;
        if (code === 'ArrowUp' || code === 'KeyW') this.keys.gas = true;
        if (code === 'ArrowDown' || code === 'KeyS') this.keys.brake = true;

        if (code === 'Space' || code === 'KeyH') {
          if (!this.keys.horn) {
            this.keys.horn = true;
            if (this.callbacks.onHornStart) this.callbacks.onHornStart();
          }
        }

        if (code === 'KeyL' && !e.repeat && this.callbacks.onToggleLights) {
          this.callbacks.onToggleLights();
        }
        if (code === 'KeyP' && !e.repeat && this.callbacks.onTogglePause) {
          this.callbacks.onTogglePause();
        }
        if (code === 'KeyM' && !e.repeat && this.callbacks.onToggleMap) {
          this.callbacks.onToggleMap();
        }
      });

      window.addEventListener('keyup', (e) => {
        const code = e.code;
        if (code === 'ArrowLeft' || code === 'KeyA') this.keys.left = false;
        if (code === 'ArrowRight' || code === 'KeyD') this.keys.right = false;
        if (code === 'ArrowUp' || code === 'KeyW') this.keys.gas = false;
        if (code === 'ArrowDown' || code === 'KeyS') this.keys.brake = false;

        if (code === 'Space' || code === 'KeyH') {
          this.keys.horn = false;
          if (this.callbacks.onHornStop) this.callbacks.onHornStop();
        }
      });

      window.addEventListener('blur', () => {
        Object.keys(this.keys).forEach((k) => {
          this.keys[k] = false;
        });
        Object.keys(this.touchButtons).forEach((k) => {
          this.touchButtons[k] = false;
        });
        if (this.callbacks.onHornStop) this.callbacks.onHornStop();
      });
    }

    _bindHoldButton(el, onDown, onUp) {
      if (!el) return;
      const start = (e) => {
        e.preventDefault();
        el.classList.add('pressed');
        if (el.setPointerCapture && e.pointerId !== undefined) {
          try { el.setPointerCapture(e.pointerId); } catch (_) {}
        }
        onDown();
      };
      const end = (e) => {
        e.preventDefault();
        el.classList.remove('pressed');
        onUp();
      };
      el.addEventListener('pointerdown', start);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', end);
    }

    _bindTouchButtons() {
      this._bindHoldButton(
        document.getElementById('btnSteerLeft'),
        () => { this.touchButtons.left = true; },
        () => { this.touchButtons.left = false; }
      );
      this._bindHoldButton(
        document.getElementById('btnSteerRight'),
        () => { this.touchButtons.right = true; },
        () => { this.touchButtons.right = false; }
      );
      this._bindHoldButton(
        document.getElementById('btnGas'),
        () => { this.touchButtons.gas = true; },
        () => { this.touchButtons.gas = false; }
      );
      this._bindHoldButton(
        document.getElementById('btnBrake'),
        () => { this.touchButtons.brake = true; },
        () => { this.touchButtons.brake = false; }
      );
      this._bindHoldButton(
        document.getElementById('btnHorn'),
        () => { if (this.callbacks.onHornStart) this.callbacks.onHornStart(); },
        () => { if (this.callbacks.onHornStop) this.callbacks.onHornStop(); }
      );
    }

    _bindWheel() {
      const wheel = this.wheelEl;
      if (!wheel) return;

      const getPointerAngle = (e) => {
        const rect = wheel.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        return (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
      };

      wheel.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.wheelDragging = true;
        this.wheelPointerId = e.pointerId;
        this.wheelPrevPointerAngle = getPointerAngle(e);
        if (wheel.setPointerCapture) {
          try { wheel.setPointerCapture(e.pointerId); } catch (_) {}
        }
      });

      wheel.addEventListener('pointermove', (e) => {
        if (!this.wheelDragging || e.pointerId !== this.wheelPointerId) return;
        e.preventDefault();
        const curr = getPointerAngle(e);
        let delta = curr - this.wheelPrevPointerAngle;
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;
        this.wheelPrevPointerAngle = curr;
        this.wheelAngle = Math.max(-120, Math.min(120, this.wheelAngle + delta * 1.15));
      });

      const release = (e) => {
        if (e.pointerId !== this.wheelPointerId && this.wheelPointerId !== null) return;
        this.wheelDragging = false;
        this.wheelPointerId = null;
      };

      wheel.addEventListener('pointerup', release);
      wheel.addEventListener('pointercancel', release);
      wheel.addEventListener('lostpointercapture', release);
    }

    _bindSwipe() {
      if (!this.canvas) return;

      this.canvas.addEventListener('pointerdown', (e) => {
        // Swipe steering works anytime the user drags directly on the road canvas
        this.swipeActive = true;
        this.swipePointerId = e.pointerId;
        this.swipeStartX = e.clientX;
        this.swipeSteer = 0;
        if (this.swipeIndicator && this.mode === 'swipe') {
          this.swipeIndicator.classList.add('show');
        }
      });

      this.canvas.addEventListener('pointermove', (e) => {
        if (!this.swipeActive || e.pointerId !== this.swipePointerId) return;
        const dx = e.clientX - this.swipeStartX;
        const range = Math.max(70, Math.min(130, window.innerWidth * 0.22));
        this.swipeSteer = Math.max(-1, Math.min(1, dx / range));
        if (this.swipeIndicator && this.swipeValue) {
          this.swipeIndicator.classList.add('show');
          const pct = Math.round(this.swipeSteer * 100);
          this.swipeValue.textContent = pct < -5 ? `LEFT ${Math.abs(pct)}%` : pct > 5 ? `RIGHT ${pct}%` : 'CENTER';
        }
      });

      const endSwipe = (e) => {
        if (e.pointerId !== this.swipePointerId && this.swipePointerId !== null) return;
        this.swipeActive = false;
        this.swipePointerId = null;
        this.swipeSteer = 0;
        if (this.swipeIndicator) this.swipeIndicator.classList.remove('show');
      };

      this.canvas.addEventListener('pointerup', endSwipe);
      this.canvas.addEventListener('pointercancel', endSwipe);
    }

    _bindTilt() {
      const requestPerm = async () => {
        if (!this.tiltSupported) return;
        if (typeof DeviceOrientationEvent.requestPermission === 'function') {
          try {
            const res = await DeviceOrientationEvent.requestPermission();
            if (res === 'granted') {
              this.tiltGranted = true;
              this.tiltPermissionNeeded = false;
              this._startTiltListener();
              if (this.btnTiltPerm) this.btnTiltPerm.classList.add('hidden');
              if (this.btnModalTiltPerm) this.btnModalTiltPerm.classList.add('hidden');
              if (this.tiltStatus) this.tiltStatus.textContent = 'Tilt active! Tilt gently to steer';
            } else if (this.tiltStatus) {
              this.tiltStatus.textContent = 'Permission denied. Use Wheel/Buttons';
            }
          } catch (err) {
            if (this.tiltStatus) this.tiltStatus.textContent = 'Tilt permission failed';
          }
        } else {
          this.tiltGranted = true;
          this._startTiltListener();
        }
      };

      if (this.btnTiltPerm) this.btnTiltPerm.addEventListener('click', requestPerm);
      if (this.btnModalTiltPerm) this.btnModalTiltPerm.addEventListener('click', requestPerm);

      if (this.btnTiltCalibrate) {
        this.btnTiltCalibrate.addEventListener('click', () => {
          this.tiltZeroGamma = this.tiltRawAngle;
          if (this.tiltStatus) this.tiltStatus.textContent = 'Zero angle centered!';
        });
      }
    }

    _startTiltListener() {
      if (this.tiltListening || !this.tiltSupported) return;
      this.tiltListening = true;

      window.addEventListener('deviceorientation', (e) => {
        const isLandscape = window.innerWidth > window.innerHeight;
        let angle = 0;
        if (isLandscape) {
          // Handle flipped landscape nicely
          const orient = (screen.orientation && screen.orientation.angle) || window.orientation || 90;
          angle = orient === -90 || orient === 270 ? -(e.beta || 0) : e.beta || 0;
        } else {
          angle = e.gamma || 0;
        }

        this.tiltRawAngle = angle;
        const rel = angle - this.tiltZeroGamma;
        const deadzone = 2.5;
        let norm = 0;
        if (Math.abs(rel) > deadzone) {
          norm = (rel - Math.sign(rel) * deadzone) / 26;
        }
        this.tiltSteer = Math.max(-1, Math.min(1, norm));

        if (this.tiltBubble) {
          const pct = 50 + this.tiltSteer * 44;
          this.tiltBubble.style.left = `${pct}%`;
        }
        if (this.mode === 'tilt' && this.tiltStatus && (e.gamma !== null || e.beta !== null)) {
          this.tiltStatus.textContent = `Tilt ${rel >= 0 ? '+' : ''}${Math.round(rel)}°`;
        }
      });
    }

    /**
     * Returns unified control snapshot every animation frame
     */
    sample(dt) {
      // Auto-return steering wheel smoothly when not actively dragging
      if (!this.wheelDragging) {
        const returnSpeed = 320;
        if (Math.abs(this.wheelAngle) <= returnSpeed * dt) {
          this.wheelAngle = 0;
        } else {
          this.wheelAngle -= Math.sign(this.wheelAngle) * returnSpeed * dt;
        }
      }

      // Keyboard / Arrow steering always available simultaneously
      let steer = 0;
      const keySteer = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
      const btnSteer = (this.touchButtons.right ? 1 : 0) - (this.touchButtons.left ? 1 : 0);

      if (keySteer !== 0) {
        steer = keySteer;
        // Visually turn the steering wheel too when using keys!
        this.wheelAngle = Math.max(-110, Math.min(110, this.wheelAngle + keySteer * 280 * dt));
      } else if (btnSteer !== 0) {
        steer = btnSteer;
      } else if (this.swipeActive && Math.abs(this.swipeSteer) > 0.02) {
        steer = this.swipeSteer;
      } else if (this.mode === 'wheel' && Math.abs(this.wheelAngle) > 2) {
        steer = this.wheelAngle / 120;
      } else if (this.mode === 'tilt' && this.tiltGranted) {
        steer = this.tiltSteer;
      }

      // Update steering wheel graphic transform
      if (this.wheelEl) {
        this.wheelEl.style.transform = `rotate(${this.wheelAngle.toFixed(1)}deg)`;
        this.wheelEl.setAttribute('aria-valuenow', String(Math.round((this.wheelAngle / 120) * 100)));
      }

      return {
        steer: Math.max(-1, Math.min(1, steer)),
        gas: this.keys.gas || this.touchButtons.gas,
        brake: this.keys.brake || this.touchButtons.brake
      };
    }
  }

  global.ControlManager = ControlManager;
})(window);
