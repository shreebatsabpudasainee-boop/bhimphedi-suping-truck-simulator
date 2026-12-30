# Bhimphedi – Suping Truck Simulator 🚚⛰️

A mobile-friendly, zero-build-step **2.5D Nepali mountain highway truck simulator** inspired by the real winding road between **Suping Village**, **Suping Gorge Camp**, and **Bhimphedi Bazaar** in Makawanpur, Nepal.

Built with pure **HTML, CSS, and JavaScript** so it deploys directly to **GitHub Pages** over HTTPS with zero bundler or build step required.

---

## Features

- **Real-Location Interactive GPS Map (Leaflet.js)**
  - Centered on exact coordinates: **`27.5357249, 85.1284191`** (Suping, Bhimphedi, Makawanpur, Nepal).
  - Defaults to **ESRI World Imagery (Satellite View)** with a one-tap toggle to **OpenStreetMap Street View**.
  - Includes a direct **Google Maps** button centered on `27.5357249, 85.1284191`.
  - Plots custom checkpoint markers:
    1. **Suping Village** (`27.5357249, 85.1284191`)
    2. **Suping Gorge Camp** (`27.5426, 85.1269`)
    3. **Bhimphedi Bazaar** (`27.5500, 85.1250`)
  - Displays a **live rotating truck marker** moving along the route in real time as you drive (expandable map widget!).

- **2.5D Mountain Road Canvas Game**
  - Colorful **Nepali cargo truck** with marigold garland, `"HORN PLEASE"` plate, wooden cargo bed, arched tarpaulin, exhaust smoke, headlights, red brake lights, white reverse lights, and acoustic horn waves.
  - Scenic Makawanpur environment: terraced green hills, distant snow-capped Himalayan peaks, winding hairpin bends, steep cliffs, stone parapet bollards, pine & rhododendron trees, prayer flag arches, roadside warning signs, and traditional **red-mud / white-clay Nepali houses** near Suping Village, Suping Gorge Camp, and Bhimphedi Bazaar.
  - **Dynamic Weather Toggles**: Sunny, Foggy (mist + headlights), and Monsoon Rain (streaking rain, wet road sheen, animated windshield wipers, subtle lightning, rain ambience audio).
  - **Full HUD / Dashboard**: Speedometer (`km/h`), Gear indicator (`R`, `N`, `1`, `2`, `3`, `4`), Fuel meter (with collectible roadside fuel drums & camp refill), Cargo Health bar, Trip Distance, Timer, and Web Audio API **dual-tone Nepali air horn**.
  - **Oncoming Local Traffic**: Local Nepali buses and motorbikes around curves. Blowing the horn makes oncoming vehicles flash their lights, slow down, and yield safely toward the outer edge!
  - Play both directions: **Suping → Bhimphedi** and **Bhimphedi → Suping** return trips.

- **Driver Profile & Official-Style License Card**
  - Quick-select preset buttons: **Anush**, **Abhishek**, and **Ramkumar**.
  - Custom text input for any driver name.
  - **Upload Profile Picture** (`<input type="file" accept="image/*">`) supporting mobile camera and photo gallery, automatically resized & compressed into `localStorage` as a base64 portrait.
  - Live **In-Game Driver License Card** showing portrait, name, license number, route permit, total trips, and best time.

- **5 Control Methods (Simultaneous & Switchable)**
  1. **On-Screen Steering Wheel** — touch/mouse rotatable wheel with return-to-center spring.
  2. **Touch / Arrow Buttons** — Left, Right, Gas, Brake/Reverse pedals.
  3. **Swipe Controls** — drag left/right anywhere on the road canvas to steer.
  4. **Tilt / Gyroscope** — `DeviceOrientationEvent` with an explicit **"Enable Tilt Permission"** button for iOS Safari compatibility and a zero-angle calibration button.
  5. **Keyboard** — `WASD` or Arrow keys to drive, `Space` / `H` for horn, `L` for headlights, `M` to expand/collapse map, `P` to pause.

---

## Project Structure

```text
bhimphedi-suping-truck-simulator/
├── index.html          # Main markup, HUD, Leaflet map container, modals & controls
├── style.css           # Responsive Nepali-highway theme, gauges, mobile layout
├── js/
│   ├── audio.js        # Web Audio API engine (air horn, diesel engine, rain, SFX)
│   ├── route-map.js    # Leaflet.js satellite/OSM map & live GPS truck marker
│   ├── profile.js      # Driver presets, custom name, photo upload, localStorage
│   ├── controls.js     # Wheel, buttons, swipe, iOS tilt permission & keyboard
│   └── game.js         # 2.5D pseudo-3D road engine, physics, traffic & weather
└── README.md           # Setup & GitHub Pages deployment guide
```

---

## Run Locally

No build step or dependencies to install! Serve the folder with any static HTTP server (HTTPS or `localhost` is recommended so tilt sensors and camera permissions work smoothly):

```bash
# Option 1: Python 3
python3 -m http.server 8080

# Option 2: Node.js
npx serve .
```

Then open `http://localhost:8080` in your browser.

---

## Deploy to GitHub Pages (HTTPS)

1. **Create a new repository on GitHub** (for example: `bhimphedi-suping-truck-simulator`).
2. **Push the project files** to the `main` branch:
   ```bash
   git init
   git add .
   git commit -m "Initial release: Bhimphedi - Suping Truck Simulator"
   git branch -M main
   git remote add origin https://github.com/<your-username>/bhimphedi-suping-truck-simulator.git
   git push -u origin main
   ```
3. **Enable GitHub Pages**:
   - Open your repository on GitHub → **Settings** → **Pages**.
   - Under **Build and deployment**, set **Source** to **Deploy from a branch**.
   - Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
4. Wait ~1 minute and open your live HTTPS game URL:
   ```text
   https://<your-username>.github.io/bhimphedi-suping-truck-simulator/
   ```
   *(GitHub Pages serves over HTTPS automatically, which unlocks mobile Tilt/Gyroscope `DeviceOrientationEvent` permissions and phone Camera/Gallery photo uploads on iOS Safari and Android Chrome.)*
