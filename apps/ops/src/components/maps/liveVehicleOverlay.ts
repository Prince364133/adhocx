import { resolveVehicleModelKey } from './vehicleModels';

export interface VehicleMapFix {
  latitude: number;
  longitude: number;
  heading?: number;
  lastSeenAt: string | null;
}

export interface LiveVehicleOverlayUpdate {
  fix: VehicleMapFix | null;
  fixKey: string | null;
  source: 'GPS' | 'PICKUP' | null;
  fallbackHeading?: number | null;
  category?: string | null;
  model?: string | null;
}

export interface LiveVehicleOverlay {
  update(value: LiveVehicleOverlayUpdate): void;
  destroy(): void;
}

const ICON_VIEW_SIZE = 144;
const ICON_DISPLAY_SIZE = 48;

const VEHICLE_SILHOUETTES = {
  suv: {
    body: 'M52 7 Q72 5 92 7 Q105 10 110 24 L116 43 Q119 50 119 62 L119 107 Q119 125 103 136 L41 136 Q25 125 25 107 L25 62 Q25 50 28 43 L34 24 Q39 10 52 7 Z',
    frontGlass: 'M39 39 Q72 33 105 39 L101 57 Q72 53 43 57 Z',
    rearGlass: 'M42 99 Q72 103 102 99 L106 116 Q72 123 38 116 Z',
    roof: 'M39 61 Q72 57 105 61 L105 95 Q72 99 39 95 Z',
    cabinGlass: 'M46 64 Q72 60 98 64 L98 92 Q72 95 46 92 Z',
    grille: 'M58 22 Q72 20 86 22 L84 29 Q72 31 60 29 Z',
    wheelLeft: 21,
    wheelRight: 106,
    wheelFront: 33,
    wheelRear: 86,
    bodyColors: ['#64b5ff', '#2563eb', '#123b80'],
    hasRoofRails: true,
  },
  sedan: {
    body: 'M58 6 Q72 4 86 6 Q100 10 104 25 L110 44 Q113 51 113 63 L113 106 Q113 125 98 138 L46 138 Q31 125 31 106 L31 63 Q31 51 34 44 L40 25 Q44 10 58 6 Z',
    frontGlass: 'M47 40 Q72 35 97 40 L102 59 Q72 55 42 59 Z',
    rearGlass: 'M43 101 Q72 105 101 101 L97 119 Q72 125 47 119 Z',
    roof: 'M45 63 Q72 59 99 63 L99 96 Q72 100 45 96 Z',
    cabinGlass: 'M51 66 Q72 63 93 66 L93 93 Q72 96 51 93 Z',
    grille: 'M63 22 Q72 21 81 22 L80 28 Q72 29 64 28 Z',
    wheelLeft: 25,
    wheelRight: 102,
    wheelFront: 37,
    wheelRear: 87,
    bodyColors: ['#f1f5f9', '#a8b7c9', '#586b82'],
    hasRoofRails: false,
  },
  generic: {
    body: 'M55 7 Q72 5 89 7 Q103 11 108 26 L114 44 Q117 51 117 63 L117 106 Q117 125 101 136 L43 136 Q27 125 27 106 L27 63 Q27 51 30 44 L36 26 Q41 11 55 7 Z',
    frontGlass: 'M42 40 Q72 34 102 40 L102 58 Q72 54 42 58 Z',
    rearGlass: 'M42 100 Q72 104 102 100 L101 117 Q72 123 43 117 Z',
    roof: 'M42 62 Q72 58 102 62 L102 96 Q72 100 42 96 Z',
    cabinGlass: 'M49 65 Q72 61 95 65 L95 93 Q72 97 49 93 Z',
    grille: 'M59 22 Q72 20 85 22 L83 29 Q72 31 61 29 Z',
    wheelLeft: 23,
    wheelRight: 104,
    wheelFront: 35,
    wheelRear: 86,
    bodyColors: ['#6ee7d8', '#0f8b8d', '#07585f'],
    hasRoofRails: false,
  },
} as const;

function normalizedHeading(heading?: number): number {
  if (typeof heading !== 'number' || !Number.isFinite(heading)) return 0;
  return ((Math.round(heading) % 360) + 360) % 360;
}

function createVehicleSvg(profile: keyof typeof VEHICLE_SILHOUETTES, heading: number): string {
  const silhouette = VEHICLE_SILHOUETTES[profile];
  const [highlight, midtone, shadow] = silhouette.bodyColors;
  const roofRails = silhouette.hasRoofRails
    ? '<path d="M37 64 L37 93 M107 64 L107 93" fill="none" stroke="#e2e8f0" stroke-width="2.5" stroke-linecap="round"/><path d="M39 65 L39 92 M105 65 L105 92" fill="none" stroke="#334155" stroke-width="1" stroke-linecap="round"/>'
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ICON_VIEW_SIZE}" height="${ICON_VIEW_SIZE}" viewBox="0 0 144 144">
    <defs>
      <linearGradient id="body" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="${highlight}"/>
        <stop offset=".48" stop-color="${midtone}"/>
        <stop offset="1" stop-color="${shadow}"/>
      </linearGradient>
      <linearGradient id="glass" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#7892a6"/>
        <stop offset=".35" stop-color="#24394d"/>
        <stop offset="1" stop-color="#111c29"/>
      </linearGradient>
      <linearGradient id="wheel" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#94a3b8"/>
        <stop offset=".5" stop-color="#475569"/>
        <stop offset="1" stop-color="#1e293b"/>
      </linearGradient>
      <filter id="shadow" x="-40%" y="-25%" width="180%" height="170%">
        <feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#0f172a" flood-opacity=".55"/>
      </filter>
    </defs>
    <g transform="rotate(${heading} 72 72)" filter="url(#shadow)" stroke-linejoin="round">
      <g fill="#101820" stroke="#64748b" stroke-width="1.5">
        <rect x="${silhouette.wheelLeft}" y="${silhouette.wheelFront}" width="16" height="26" rx="5.5"/>
        <rect x="${silhouette.wheelRight}" y="${silhouette.wheelFront}" width="16" height="26" rx="5.5"/>
        <rect x="${silhouette.wheelLeft}" y="${silhouette.wheelRear}" width="16" height="26" rx="5.5"/>
        <rect x="${silhouette.wheelRight}" y="${silhouette.wheelRear}" width="16" height="26" rx="5.5"/>
      </g>
      <g fill="url(#wheel)" stroke="#cbd5e1" stroke-opacity=".8" stroke-width="1">
        <rect x="${silhouette.wheelLeft + 5}" y="${silhouette.wheelFront + 4}" width="6" height="18" rx="3"/>
        <rect x="${silhouette.wheelRight + 5}" y="${silhouette.wheelFront + 4}" width="6" height="18" rx="3"/>
        <rect x="${silhouette.wheelLeft + 5}" y="${silhouette.wheelRear + 4}" width="6" height="18" rx="3"/>
        <rect x="${silhouette.wheelRight + 5}" y="${silhouette.wheelRear + 4}" width="6" height="18" rx="3"/>
      </g>
      <path d="${silhouette.body}" fill="url(#body)" stroke="#f8fafc" stroke-width="6"/>
      <path d="${silhouette.body}" fill="url(#body)" stroke="#172536" stroke-width="2"/>
      <path d="${silhouette.frontGlass}" fill="url(#glass)" stroke="#dbeafe" stroke-opacity=".8" stroke-width="2"/>
      <path d="${silhouette.roof}" fill="url(#body)" stroke="#243449" stroke-width="2"/>
      <path d="${silhouette.cabinGlass}" fill="url(#glass)" stroke="#dbeafe" stroke-opacity=".75" stroke-width="2"/>
      <path d="${silhouette.rearGlass}" fill="url(#glass)" stroke="#dbeafe" stroke-opacity=".8" stroke-width="2"/>
      ${roofRails}
      <path d="${silhouette.grille}" fill="#152231" stroke="#a9bbcc" stroke-width="1.5"/>
      <path d="M65 24 H79 M66 27 H78" fill="none" stroke="#8193a6" stroke-width="1"/>
      <path d="M43 48 Q72 44 101 48 M47 109 Q72 113 97 109" fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width="1.5"/>
      <path d="M33 53 L27 57 M111 53 L117 57" fill="none" stroke="#243449" stroke-width="3" stroke-linecap="round"/>
      <rect x="43" y="14" width="17" height="5" rx="2.5" fill="#fff8d5" stroke="#d6b95d" stroke-width=".8"/>
      <rect x="84" y="14" width="17" height="5" rx="2.5" fill="#fff8d5" stroke="#d6b95d" stroke-width=".8"/>
      <rect x="39" y="123" width="17" height="5" rx="2.5" fill="#ef4444" stroke="#7f1d1d" stroke-width=".8"/>
      <rect x="88" y="123" width="17" height="5" rx="2.5" fill="#ef4444" stroke="#7f1d1d" stroke-width=".8"/>
      <path d="M47 67 L47 88 M97 67 L97 88" fill="none" stroke="#b9d1e4" stroke-opacity=".65" stroke-width="1.5"/>
      <path d="M72 65 V91" fill="none" stroke="#0f172a" stroke-opacity=".62" stroke-width="1.5"/>
      <path d="M25 42 H37 M107 42 H119 M25 94 H37 M107 94 H119" fill="none" stroke="#94a3b8" stroke-opacity=".55" stroke-width="1"/>
    </g>
  </svg>`;
}

function createMarkerIcon(google: any, category?: string | null, model?: string | null, heading?: number) {
  const profile = resolveVehicleModelKey(category, model);
  const svg = createVehicleSvg(profile, normalizedHeading(heading));
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    size: new google.maps.Size(ICON_VIEW_SIZE, ICON_VIEW_SIZE),
    scaledSize: new google.maps.Size(ICON_DISPLAY_SIZE, ICON_DISPLAY_SIZE),
    anchor: new google.maps.Point(ICON_DISPLAY_SIZE / 2, ICON_DISPLAY_SIZE / 2),
  };
}

export function bearingBetweenFixes(from: VehicleMapFix, to: VehicleMapFix): number | null {
  const radians = Math.PI / 180;
  const fromLatitude = from.latitude * radians;
  const toLatitude = to.latitude * radians;
  const longitudeDelta = (to.longitude - from.longitude) * radians;
  const y = Math.sin(longitudeDelta) * Math.cos(toLatitude);
  const x =
    Math.cos(fromLatitude) * Math.sin(toLatitude) -
    Math.sin(fromLatitude) * Math.cos(toLatitude) * Math.cos(longitudeDelta);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return null;
  return (Math.atan2(y, x) / radians + 360) % 360;
}

export function createLiveVehicleOverlay(google: any, map: any): LiveVehicleOverlay {
  const marker = new google.maps.Marker({
    map,
    title: 'Route vehicle',
    clickable: false,
    draggable: false,
    visible: false,
    zIndex: 300,
  });

  let currentFixKey: string | null = null;
  let currentIconKey = '';
  let lastGpsFix: VehicleMapFix | null = null;
  let lastGpsFixKey: string | null = null;

  return {
    update(value) {
      if (!value.fix || !value.source) {
        marker.setVisible(false);
        currentFixKey = null;
        lastGpsFix = null;
        lastGpsFixKey = null;
        return;
      }

      let fix = value.fix;
      if (value.source === 'PICKUP') {
        lastGpsFix = null;
        lastGpsFixKey = null;
      } else if (value.fixKey !== lastGpsFixKey) {
        const heading =
          fix.heading ??
          (lastGpsFix ? bearingBetweenFixes(lastGpsFix, fix) : null) ??
          lastGpsFix?.heading ??
          value.fallbackHeading ??
          undefined;
        fix = { ...fix, heading };
        lastGpsFix = fix;
        lastGpsFixKey = value.fixKey;
      } else if (fix.heading === undefined && lastGpsFix?.heading !== undefined) {
        fix = { ...fix, heading: lastGpsFix.heading };
      }

      const iconHeading = normalizedHeading(fix.heading);
      const iconKey = `${resolveVehicleModelKey(value.category, value.model)}|${iconHeading}`;
      if (iconKey !== currentIconKey) {
        marker.setIcon(createMarkerIcon(google, value.category, value.model, iconHeading));
        currentIconKey = iconKey;
      }
      if (value.fixKey !== currentFixKey) {
        marker.setPosition({ lat: fix.latitude, lng: fix.longitude });
        currentFixKey = value.fixKey;
      }
      marker.setVisible(true);
    },
    destroy() {
      marker.setMap(null);
    },
  };
}
