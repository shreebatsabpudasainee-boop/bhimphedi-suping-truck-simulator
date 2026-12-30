/**
 * js/route-map.js — Live Leaflet.js GPS Map Module
 * Centered on exact village coordinates: 27.5357249, 85.1284191 (Suping, Bhimphedi, Makawanpur)
 * Default layer: ESRI World Imagery (Satellite View) with toggle to OpenStreetMap Street View.
 */
(function (global) {
  'use strict';

  const CHECKPOINTS = [
    {
      id: 'suping',
      name: 'Suping Village',
      shortName: 'Suping',
      lat: 27.5357249,
      lng: 85.1284191,
      progress: 0.0,
      badgeClass: 'pin-suping',
      emoji: '🏠',
      note: 'Start Village • Makawanpur'
    },
    {
      id: 'gorge',
      name: 'Suping Gorge Camp',
      shortName: 'Gorge Camp',
      lat: 27.5426,
      lng: 85.1269,
      progress: 0.5,
      badgeClass: 'pin-gorge',
      emoji: '⛺',
      note: 'Midpoint • Traditional Houses & Fuel Stop'
    },
    {
      id: 'bhimphedi',
      name: 'Bhimphedi Bazaar',
      shortName: 'Bhimphedi',
      lat: 27.5500,
      lng: 85.1250,
      progress: 1.0,
      badgeClass: 'pin-bazaar',
      emoji: '🏁',
      note: 'Historic Market Town • Delivery Point'
    }
  ];

  // Realistic winding mountain road path connecting Suping Village → Suping Gorge Camp → Bhimphedi Bazaar
  const ROUTE_WAYPOINTS = [
    [27.5357249, 85.1284191],
    [27.5368, 85.1292],
    [27.5379, 85.1281],
    [27.5391, 85.1270],
    [27.5404, 85.1282],
    [27.5416, 85.1274],
    [27.5426, 85.1269], // Suping Gorge Camp
    [27.5439, 85.1258],
    [27.5453, 85.1266],
    [27.5467, 85.1254],
    [27.5480, 85.1261],
    [27.5491, 85.1253],
    [27.5500, 85.1250]  // Bhimphedi Bazaar
  ];

  class RouteMap {
    constructor() {
      this.map = null;
      this.satelliteLayer = null;
      this.streetLayer = null;
      this.activeLayer = 'satellite';
      this.truckMarker = null;
      this.routeLine = null;
      this.isExpanded = false;
      this.initialized = false;

      // DOM elements
      this.widget = document.getElementById('mapWidget');
      this.coordReadout = document.getElementById('mapCoordReadout');
      this.checkpointTag = document.getElementById('mapCheckpointTag');
      this.btnLayer = document.getElementById('btnMapLayer');
      this.btnExpand = document.getElementById('btnMapExpand');
      this.fallback = document.getElementById('mapFallback');

      // Precompute cumulative distances along waypoints for smooth interpolation
      this.segmentLengths = [];
      this.totalRouteDist = 0;
      for (let i = 0; i < ROUTE_WAYPOINTS.length - 1; i++) {
        const a = ROUTE_WAYPOINTS[i];
        const b = ROUTE_WAYPOINTS[i + 1];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        this.segmentLengths.push(d);
        this.totalRouteDist += d;
      }

      this._bindUI();
    }

    _bindUI() {
      if (this.btnLayer) {
        this.btnLayer.addEventListener('click', () => this.toggleLayer());
      }
      if (this.btnExpand) {
        this.btnExpand.addEventListener('click', () => this.toggleExpand());
      }
    }

    init() {
      if (this.initialized) {
        setTimeout(() => this.map && this.map.invalidateSize(), 120);
        return;
      }

      if (typeof L === 'undefined') {
        if (this.fallback) this.fallback.classList.remove('hidden');
        this.initialized = true;
        return;
      }

      try {
        this.map = L.map('liveMap', {
          center: [CHECKPOINTS[0].lat, CHECKPOINTS[0].lng],
          zoom: 15,
          zoomControl: false,
          attributionControl: false
        });

        // Default: ESRI World Imagery (Satellite View)
        this.satelliteLayer = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          {
            maxZoom: 19,
            attribution: 'ESRI World Imagery'
          }
        );

        // Toggle: OpenStreetMap Street View
        this.streetLayer = L.tileLayer(
          'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
          {
            maxZoom: 19,
            attribution: '© OpenStreetMap'
          }
        );

        this.satelliteLayer.addTo(this.map);

        // Draw mountain highway route line
        this.routeLine = L.polyline(ROUTE_WAYPOINTS, {
          color: '#f4a623',
          weight: 4,
          opacity: 0.9,
          dashArray: '8, 6'
        }).addTo(this.map);

        // Add custom checkpoint markers
        CHECKPOINTS.forEach((cp) => {
          const icon = L.divIcon({
            className: 'custom-cp-icon',
            html: `<div class="map-pin-badge ${cp.badgeClass}"><span>${cp.emoji}</span><span>${cp.shortName}</span></div>`,
            iconSize: null,
            iconAnchor: [94, 12]
          });
          L.marker([cp.lat, cp.lng], { icon })
            .addTo(this.map)
            .bindPopup(
              `<strong>${cp.name}</strong><br/><span style="font-family:monospace;font-size:11px">${cp.lat.toFixed(7)}, ${cp.lng.toFixed(7)}</span><br/><span>${cp.note}</span>`
            );
        });

        // Live moving truck marker
        const truckIcon = L.divIcon({
          className: 'custom-truck-icon',
          html: `<div class="map-truck-marker" id="mapTruckGlyph">
            <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
              <circle cx="14" cy="14" r="12" fill="#d94e28" stroke="#f7f3e9" stroke-width="2.5"/>
              <path d="M14 5 L20 18 L14 15 L8 18 Z" fill="#f4a623"/>
            </svg>
          </div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        });

        this.truckMarker = L.marker([CHECKPOINTS[0].lat, CHECKPOINTS[0].lng], {
          icon: truckIcon,
          zIndexOffset: 1000
        }).addTo(this.map);

        this.map.fitBounds(this.routeLine.getBounds(), { padding: [22, 22] });
        this.initialized = true;
      } catch (err) {
        if (this.fallback) this.fallback.classList.remove('hidden');
      }
    }

    toggleLayer() {
      if (!this.map) return;
      if (this.activeLayer === 'satellite') {
        this.map.removeLayer(this.satelliteLayer);
        this.streetLayer.addTo(this.map);
        this.activeLayer = 'street';
        if (this.btnLayer) this.btnLayer.textContent = 'OSM';
      } else {
        this.map.removeLayer(this.streetLayer);
        this.satelliteLayer.addTo(this.map);
        this.activeLayer = 'satellite';
        if (this.btnLayer) this.btnLayer.textContent = 'SAT';
      }
    }

    toggleExpand() {
      if (!this.widget) return;
      this.isExpanded = !this.isExpanded;
      this.widget.classList.toggle('expanded', this.isExpanded);
      if (this.btnExpand) {
        this.btnExpand.textContent = this.isExpanded ? '⤡' : '⤢';
      }
      setTimeout(() => {
        if (this.map) {
          this.map.invalidateSize();
          if (this.isExpanded && this.routeLine) {
            this.map.fitBounds(this.routeLine.getBounds(), { padding: [36, 36] });
          }
        }
      }, 270);
    }

    /**
     * Interpolate GPS coordinates from route progress (0..1) and direction
     * @param {number} progress 0 = start of current trip, 1 = destination
     * @param {string} direction 'uphill' (Suping -> Bhimphedi) | 'downhill' (Bhimphedi -> Suping)
     */
    getPositionAt(progress, direction = 'uphill') {
      const p = Math.max(0, Math.min(1, progress));
      const worldP = direction === 'downhill' ? 1 - p : p;
      const targetDist = worldP * this.totalRouteDist;

      let accum = 0;
      let segIdx = 0;
      for (let i = 0; i < this.segmentLengths.length; i++) {
        if (accum + this.segmentLengths[i] >= targetDist || i === this.segmentLengths.length - 1) {
          segIdx = i;
          break;
        }
        accum += this.segmentLengths[i];
      }

      const a = ROUTE_WAYPOINTS[segIdx];
      const b = ROUTE_WAYPOINTS[segIdx + 1];
      const segLen = this.segmentLengths[segIdx] || 1;
      const localT = Math.max(0, Math.min(1, (targetDist - accum) / segLen));

      const lat = a[0] + (b[0] - a[0]) * localT;
      const lng = a[1] + (b[1] - a[1]) * localT;

      // Heading angle in degrees (0 = North)
      const dLat = direction === 'downhill' ? a[0] - b[0] : b[0] - a[0];
      const dLng = direction === 'downhill' ? a[1] - b[1] : b[1] - a[1];
      const heading = (Math.atan2(dLng, dLat) * 180) / Math.PI;

      return { lat, lng, heading, worldP };
    }

    updateTruck(progress, direction = 'uphill') {
      const pos = this.getPositionAt(progress, direction);

      if (this.coordReadout) {
        this.coordReadout.textContent = `${pos.lat.toFixed(5)}°N, ${pos.lng.toFixed(5)}°E`;
      }

      if (this.checkpointTag) {
        let nearest = CHECKPOINTS[0];
        let bestDiff = Infinity;
        CHECKPOINTS.forEach((cp) => {
          const diff = Math.abs(cp.progress - pos.worldP);
          if (diff < bestDiff) {
            bestDiff = diff;
            nearest = cp;
          }
        });
        this.checkpointTag.textContent = nearest.name;
      }

      if (this.map && this.truckMarker) {
        this.truckMarker.setLatLng([pos.lat, pos.lng]);
        const glyph = document.getElementById('mapTruckGlyph');
        if (glyph) {
          glyph.style.transform = `rotate(${pos.heading.toFixed(1)}deg)`;
        }
        // Keep truck comfortably visible inside the compact minimap
        if (!this.isExpanded) {
          this.map.panTo([pos.lat, pos.lng], { animate: false });
        }
      }
    }

    static get CHECKPOINTS() {
      return CHECKPOINTS;
    }
  }

  global.RouteMap = RouteMap;
  global.ROUTE_CHECKPOINTS = CHECKPOINTS;
})(window);
