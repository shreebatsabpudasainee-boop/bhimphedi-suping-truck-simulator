/**
 * js/profile.js — Driver Profile, Photo Upload (Base64 compressed), & localStorage Persistence
 * Presets: Anush, Abhishek, Ramkumar + any custom name + camera/gallery image upload.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'bhimphedi_suping_truck_sim_v1';

  const DEFAULT_STATE = {
    driverName: 'Anush',
    photoDataUrl: '',
    controlMode: 'wheel',
    weather: 'sunny',
    direction: 'uphill',
    soundEnabled: true,
    bestTimeSec: null,
    totalTrips: 0
  };

  class ProfileManager {
    constructor(onChange) {
      this.onChange = typeof onChange === 'function' ? onChange : () => {};
      this.state = this._load();
      this._cacheDOM();
      this._bindEvents();
      this.render();
    }

    _load() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return { ...DEFAULT_STATE };
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_STATE,
          ...parsed,
          driverName: (parsed.driverName || DEFAULT_STATE.driverName).toString().slice(0, 24)
        };
      } catch (err) {
        return { ...DEFAULT_STATE };
      }
    }

    _save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (err) {
        // If quota exceeded due to large base64 photo, drop photo gracefully
        if (this.state.photoDataUrl) {
          this.state.photoDataUrl = '';
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
          } catch (_) {}
        }
      }
    }

    _cacheDOM() {
      this.modal = document.getElementById('profileModal');
      this.homeNameInput = document.getElementById('homeCustomName');
      this.modalNameInput = document.getElementById('profileCustomName');
      this.homePhotoInput = document.getElementById('homePhotoUpload');
      this.modalPhotoInput = document.getElementById('profilePhotoUpload');
      this.btnRemovePhoto = document.getElementById('btnRemovePhoto');
      this.btnSave = document.getElementById('btnSaveProfile');
      this.btnClose = document.getElementById('btnCloseProfile');

      this.homeBestTime = document.getElementById('homeBestTime');

      this.avatars = [
        { img: document.getElementById('hudDriverPhoto'), init: document.getElementById('hudDriverInitials') },
        { img: document.getElementById('homeDriverPhoto'), init: document.getElementById('homeDriverInitials') },
        { img: document.getElementById('licPhoto'), init: document.getElementById('licInitials') },
        { img: document.getElementById('resDriverPhoto'), init: document.getElementById('resDriverInitials') }
      ];

      this.hudName = document.getElementById('hudDriverName');
      this.licName = document.getElementById('licName');
      this.licNumber = document.getElementById('licNumber');
      this.licTrips = document.getElementById('licTrips');
      this.licBest = document.getElementById('licBest');
      this.resName = document.getElementById('resDriverName');
    }

    _bindEvents() {
      // Preset driver chips (both home and modal)
      document.querySelectorAll('.driver-chip[data-driver]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const name = btn.getAttribute('data-driver');
          this.setDriverName(name);
        });
      });

      // Custom text inputs
      [this.homeNameInput, this.modalNameInput].forEach((input) => {
        if (!input) return;
        input.addEventListener('input', () => {
          const val = input.value.trim().slice(0, 24);
          this.state.driverName = val || 'Driver';
          this._save();
          this.render(input);
          this.onChange(this.state);
        });
      });

      // Photo uploads (resizes cleanly to 160x160 JPEG base64 for localStorage)
      [this.homePhotoInput, this.modalPhotoInput].forEach((input) => {
        if (!input) return;
        input.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          this._processImageFile(file);
          input.value = '';
        });
      });

      if (this.btnRemovePhoto) {
        this.btnRemovePhoto.addEventListener('click', () => {
          this.state.photoDataUrl = '';
          this._save();
          this.render();
          this.onChange(this.state);
        });
      }

      if (this.btnClose) {
        this.btnClose.addEventListener('click', () => this.closeModal());
      }
      if (this.btnSave) {
        this.btnSave.addEventListener('click', () => this.closeModal());
      }
      if (this.modal) {
        this.modal.addEventListener('click', (e) => {
          if (e.target === this.modal) this.closeModal();
        });
      }
    }

    _processImageFile(file) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const size = 160;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');

          // Center-crop square portrait
          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

          let dataUrl = '';
          try {
            dataUrl = canvas.toDataURL('image/jpeg', 0.78);
          } catch (err) {
            dataUrl = '';
          }

          if (dataUrl) {
            this.state.photoDataUrl = dataUrl;
            this._save();
            this.render();
            this.onChange(this.state);
          }
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    }

    setDriverName(name) {
      const cleaned = (name || 'Driver').toString().trim().slice(0, 24) || 'Driver';
      this.state.driverName = cleaned;
      this._save();
      this.render();
      this.onChange(this.state);
    }

    setSetting(key, value) {
      this.state[key] = value;
      this._save();
      this.render();
      this.onChange(this.state);
    }

    recordTripCompletion(timeSec) {
      this.state.totalTrips = (this.state.totalTrips || 0) + 1;
      if (this.state.bestTimeSec === null || timeSec < this.state.bestTimeSec) {
        this.state.bestTimeSec = timeSec;
      }
      this._save();
      this.render();
    }

    formatTime(sec) {
      if (sec === null || sec === undefined || Number.isNaN(sec)) return '--:--';
      const s = Math.max(0, Math.floor(sec));
      const mm = String(Math.floor(s / 60)).padStart(2, '0');
      const ss = String(s % 60).padStart(2, '0');
      return `${mm}:${ss}`;
    }

    _licenseCode(name) {
      let hash = 0;
      for (let i = 0; i < name.length; i++) {
        hash = (hash * 31 + name.charCodeAt(i)) % 9999;
      }
      return `MKW-027-${String(5357 + (hash % 4000)).padStart(4, '0')}`;
    }

    openModal() {
      this.render();
      if (this.modal) this.modal.classList.remove('hidden');
    }

    closeModal() {
      if (this.modal) this.modal.classList.add('hidden');
    }

    render(skipInput = null) {
      const name = this.state.driverName || 'Anush';
      const initials = name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0] || '')
        .join('')
        .toUpperCase() || 'D';

      // Sync preset buttons active state
      document.querySelectorAll('.driver-chip[data-driver]').forEach((btn) => {
        const isMatch = btn.getAttribute('data-driver').toLowerCase() === name.toLowerCase();
        btn.classList.toggle('active', isMatch);
      });

      // Sync inputs without stealing cursor position
      if (this.homeNameInput && skipInput !== this.homeNameInput) {
        this.homeNameInput.value = name;
      }
      if (this.modalNameInput && skipInput !== this.modalNameInput) {
        this.modalNameInput.value = name;
      }

      // Sync avatars
      this.avatars.forEach(({ img, init }) => {
        if (this.state.photoDataUrl) {
          if (img) {
            img.src = this.state.photoDataUrl;
            img.classList.remove('hidden');
          }
          if (init) init.classList.add('hidden');
        } else {
          if (img) {
            img.removeAttribute('src');
            img.classList.add('hidden');
          }
          if (init) {
            init.textContent = initials;
            init.classList.remove('hidden');
          }
        }
      });

      if (this.hudName) this.hudName.textContent = name;
      if (this.licName) this.licName.textContent = name.toUpperCase();
      if (this.licNumber) this.licNumber.textContent = this._licenseCode(name);
      if (this.licTrips) this.licTrips.textContent = String(this.state.totalTrips || 0);
      if (this.licBest) this.licBest.textContent = this.formatTime(this.state.bestTimeSec);
      if (this.resName) this.resName.textContent = name;

      if (this.homeBestTime) {
        if (this.state.bestTimeSec !== null) {
          this.homeBestTime.textContent = `Best Time: ${this.formatTime(this.state.bestTimeSec)} • Completed Trips: ${this.state.totalTrips}`;
        } else {
          this.homeBestTime.textContent = 'Exact route anchored at Suping Village (27.5357249, 85.1284191) • Progress saves locally';
        }
      }
    }
  }

  global.ProfileManager = ProfileManager;
})(window);
