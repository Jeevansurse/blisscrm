import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Compass, MapPin, Navigation, RefreshCw, Route } from 'lucide-react';
import { BootstrapPayload, UserRole } from '../types';
import { canViewMarketingManagerLocations, isMarketingManagerRole } from '../utils/crmLogic';
import { formatINR, formatTimeIST } from '../utils/istDate';

interface LiveRepMapProps {
  data: BootstrapPayload;
  viewerRole?: UserRole;
  onRefresh?: () => void;
  refreshing?: boolean;
}

interface TrailPoint {
  lat: number;
  lng: number;
  createdAt: string;
  timestampMs: number;
  kind: 'heartbeat' | 'checkin' | 'order' | 'shop_added' | 'sample';
  label: string;
  detail?: string;
  accuracyM?: number | null;
}

interface RoadRouteData {
  sig: string;
  path: [number, number][];
  roadKm: number;
}

const REP_COLORS = [
  '#b45309', // Amber 700
  '#047857', // Emerald 700
  '#1d4ed8', // Blue 700
  '#7c3aed', // Violet 600
  '#be123c', // Rose 700
  '#0f766e', // Teal 700
];

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingDegrees(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function compassLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatAgeLabel(isoStr: string | null): { text: string; isLive: boolean } {
  if (!isoStr) return { text: 'No GPS yet', isLive: false };
  const ts = Date.parse(isoStr);
  if (!Number.isFinite(ts)) return { text: formatTimeIST(isoStr), isLive: false };
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins <= 15) {
    return {
      text: mins === 0 ? 'Live just now' : `Live · ${mins}m ago`,
      isLive: true,
    };
  }
  return { text: `Last ${formatTimeIST(isoStr)}`, isLive: false };
}

/**
 * Downsamples dense heartbeat breadcrumbs cleanly while always keeping real stops (orders, check-ins, new shops, samples)
 * and collapsing stationary GPS jitter (<30m).
 */
function buildRouteWaypoints(points: TrailPoint[]): TrailPoint[] {
  if (points.length <= 2) return points;
  const deduped: TrailPoint[] = [];
  for (const pt of points) {
    if (pt.kind === 'heartbeat' && pt.accuracyM !== null && pt.accuracyM !== undefined && pt.accuracyM > 150) {
      continue;
    }
    const prev = deduped[deduped.length - 1];
    if (prev) {
      const distKm = haversineKm(prev.lat, prev.lng, pt.lat, pt.lng);
      if (pt.kind === 'heartbeat' && distKm < 0.03) continue;
      if (pt.kind === 'heartbeat' && distKm > 40) continue; // Ignore stray coarse cell-tower glitch
    }
    deduped.push(pt);
  }
  if (deduped.length <= 24) return deduped;

  // Keep important events and evenly sample intermediate heartbeats up to 24 waypoints per leg batch
  const important = deduped.filter((p, idx) => idx === 0 || idx === deduped.length - 1 || p.kind !== 'heartbeat');
  if (important.length >= 2) return important;
  const step = Math.ceil(deduped.length / 22);
  return deduped.filter((_, i) => i === 0 || i === deduped.length - 1 || i % step === 0);
}

async function fetchOsrmRoadPath(waypoints: TrailPoint[]): Promise<{ path: [number, number][]; roadKm: number } | null> {
  if (waypoints.length < 2) return null;

  const fullPath: [number, number][] = [];
  let totalMeters = 0;

  // Query OSRM in batches of <=25 waypoints overlapping at batch boundaries
  for (let start = 0; start < waypoints.length - 1; start += 24) {
    const slice = waypoints.slice(start, start + 25);
    if (slice.length < 2) break;
    const coordsStr = slice.map((w) => `${w.lng.toFixed(6)},${w.lat.toFixed(6)}`).join(';');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson`,
        { signal: controller.signal }
      );
      if (!res.ok) return null;
      const json = await res.json();
      const route = json?.routes?.[0];
      const rawCoords: [number, number][] | undefined = route?.geometry?.coordinates;
      if (!rawCoords || rawCoords.length === 0) return null;
      totalMeters += Number(route.distance || 0);
      const latLngs: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng]);
      if (fullPath.length > 0) {
        fullPath.push(...latLngs.slice(1));
      } else {
        fullPath.push(...latLngs);
      }
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  }

  return fullPath.length >= 2 ? { path: fullPath, roadKm: totalMeters / 1000 } : null;
}

export const LiveRepMap: React.FC<LiveRepMapProps> = ({
  data,
  viewerRole = 'owner',
  onRefresh,
  refreshing,
}) => {
  const mapHostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const roadCacheRef = useRef<Map<string, RoadRouteData>>(new Map());
  const [roadVersion, setRoadVersion] = useState(0);
  const [routingBusy, setRoutingBusy] = useState(false);
  const [selectedRepId, setSelectedRepId] = useState<string>('ALL');
  const [showRouteLines, setShowRouteLines] = useState<boolean>(true);

  const showMmOnMap = canViewMarketingManagerLocations(viewerRole);
  const salesReps = useMemo(
    () =>
      data.users.filter(
        (u) =>
          u.isActive &&
          (u.role === 'sales_rep' || (showMmOnMap && isMarketingManagerRole(u.role)))
      ),
    [data.users, showMmOnMap]
  );

  const repTrails = useMemo(() => {
    const locations = data.repLocations || [];
    return salesReps.map((rep, idx) => {
      const color = REP_COLORS[idx % REP_COLORS.length];
      const initials = rep.fullName
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('');

      const points: TrailPoint[] = [];

      // 1. Beat 7:45 AM reporting location
      const beat = data.dailyBeats.find((b) => b.salesRepId === rep.id);
      if (beat && beat.reportingLat !== null && beat.reportingLng !== null) {
        const tsStr = beat.reportingCheckinAt || `${beat.beatDate}T07:45:00+05:30`;
        points.push({
          lat: beat.reportingLat,
          lng: beat.reportingLng,
          createdAt: tsStr,
          timestampMs: Date.parse(tsStr) || 0,
          kind: 'checkin',
          label: '7:45 AM Reporting Check-In',
          detail: beat.zoneName,
        });
      }

      // 2. Heartbeat, New Shop, Sample & First Outlet GPS breadcrumbs
      let shopAddedPings = 0;
      for (const ping of locations) {
        if (ping.userId !== rep.id) continue;
        if (ping.source === 'shop_added') shopAddedPings += 1;
        const kind: TrailPoint['kind'] =
          ping.source === 'shop_added'
            ? 'shop_added'
            : ping.source === 'first_outlet'
            ? 'checkin'
            : ping.source === 'sample'
            ? 'sample'
            : 'heartbeat';
        const label =
          ping.note ||
          (ping.source === 'shop_added'
            ? 'New Shop Added'
            : ping.source === 'first_outlet'
            ? '9:30 AM First Outlet Check-In'
            : ping.source === 'sample'
            ? 'Sample Drop'
            : 'Active GPS Ping');
        const detail =
          ping.source === 'shop_added'
            ? 'New Shop Onboarded'
            : ping.source === 'first_outlet'
            ? 'Storefront Photo Verified'
            : ping.source === 'sample'
            ? 'Single-Piece Sample Given'
            : undefined;
        points.push({
          lat: ping.lat,
          lng: ping.lng,
          createdAt: ping.createdAt,
          timestampMs: Date.parse(ping.createdAt) || 0,
          kind,
          label,
          detail,
          accuracyM: ping.accuracyM,
        });
      }

      // 3. Shop visits & booked orders GPS
      const repOrders = data.orders.filter((o) => o.salesRepId === rep.id);
      for (const ord of repOrders) {
        if (ord.checkinLat === null || ord.checkinLng === null) continue;
        points.push({
          lat: ord.checkinLat,
          lng: ord.checkinLng,
          createdAt: ord.createdAt,
          timestampMs: Date.parse(ord.createdAt) || 0,
          kind: 'order',
          label: ord.accountName,
          detail:
            ord.visitOutcome === 'Order Booked'
              ? `${ord.visitOutcome} · ${formatINR(ord.totalAmount)}`
              : ord.visitOutcome,
        });
      }

      points.sort((a, b) => a.timestampMs - b.timestampMs);

      const routeWaypoints = buildRouteWaypoints(points);
      let fallbackKm = 0;
      for (let i = 1; i < routeWaypoints.length; i++) {
        const d = haversineKm(
          routeWaypoints[i - 1].lat,
          routeWaypoints[i - 1].lng,
          routeWaypoints[i].lat,
          routeWaypoints[i].lng
        );
        if (d < 80) fallbackKm += d;
      }

      const shopsCreatedToday = data.accounts.filter(
        (a) => a.createdAt?.startsWith(data.dateIST) && a.createdBy === rep.id
      ).length;
      const newShopsCount = Math.max(shopsCreatedToday, shopAddedPings);

      const sig = routeWaypoints
        .map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`)
        .join('|');
      const cachedRoad = roadCacheRef.current.get(rep.id);
      const roadPath = cachedRoad && cachedRoad.sig === sig ? cachedRoad.path : null;
      const distanceKm = cachedRoad && cachedRoad.sig === sig ? cachedRoad.roadKm : fallbackKm;

      const latestPoint = points.length > 0 ? points[points.length - 1] : null;
      const bookedOrders = repOrders.filter((o) => o.visitOutcome === 'Order Booked');
      const age = formatAgeLabel(latestPoint?.createdAt || null);

      return {
        rep,
        color,
        initials: initials || 'SR',
        points,
        routeWaypoints,
        roadPath,
        sig,
        latestPoint,
        distanceKm,
        newShopsCount,
        totalVisits: repOrders.length,
        bookedCount: bookedOrders.length,
        bookingValue: bookedOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0),
        zone: beat?.zoneName || rep.assignedZone || 'Field Zone',
        age,
      };
    });
  }, [salesReps, data.repLocations, data.dailyBeats, data.orders, data.accounts, data.dateIST, roadVersion]);

  // Fetch road-snapped polylines from OSRM whenever a rep's waypoint signature updates
  useEffect(() => {
    if (!showRouteLines) return;
    const pending = repTrails.filter((t) => {
      if (t.routeWaypoints.length < 2) return false;
      const cached = roadCacheRef.current.get(t.rep.id);
      return !cached || cached.sig !== t.sig;
    });
    if (pending.length === 0) return;

    let cancelled = false;
    setRoutingBusy(true);
    Promise.all(
      pending.map(async (t) => {
        const res = await fetchOsrmRoadPath(t.routeWaypoints);
        if (res && !cancelled) {
          roadCacheRef.current.set(t.rep.id, { sig: t.sig, path: res.path, roadKm: res.roadKm });
          return true;
        }
        return false;
      })
    )
      .then((results) => {
        if (!cancelled && results.some(Boolean)) {
          setRoadVersion((v) => v + 1);
        }
      })
      .finally(() => {
        if (!cancelled) setRoutingBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [repTrails, showRouteLines]);

  const visibleTrails = useMemo(
    () =>
      selectedRepId === 'ALL'
        ? repTrails
        : repTrails.filter((t) => t.rep.id === selectedRepId),
    [repTrails, selectedRepId]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapHostRef.current || mapRef.current) return;
    const map = L.map(mapHostRef.current, {
      center: [19.8347, 75.8816], // Jalna / Badnapur default center
      zoom: 11,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const layerGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = layerGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Sync markers and road-snapped route lines when trails or filter change
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: [number, number][] = [];

    for (const trail of visibleTrails) {
      if (trail.points.length === 0) continue;

      if (showRouteLines && trail.routeWaypoints.length >= 2) {
        const polyCoords =
          trail.roadPath && trail.roadPath.length >= 2
            ? trail.roadPath
            : trail.routeWaypoints.map((p) => [p.lat, p.lng] as [number, number]);

        L.polyline(polyCoords, {
          color: trail.color,
          weight: 4,
          opacity: 0.85,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(group);

        // Place clean directional travel chevrons spaced along the actual road path
        let accumKm = 0;
        let lastArrowKm = -0.5;
        for (let i = 1; i < polyCoords.length; i++) {
          const [lat1, lng1] = polyCoords[i - 1];
          const [lat2, lng2] = polyCoords[i];
          const segKm = haversineKm(lat1, lng1, lat2, lng2);
          accumKm += segKm;
          if (segKm >= 0.025 && accumKm - lastArrowKm >= 0.45) {
            lastArrowKm = accumKm;
            const deg = bearingDegrees(lat1, lng1, lat2, lng2);
            const arrowIcon = L.divIcon({
              className: 'bliss-route-arrow',
              html: `<div style="width:18px;height:18px;display:flex;align-items:center;justify-content:center;transform:rotate(${deg.toFixed(1)}deg);filter:drop-shadow(0 1px 2px rgba(255,255,255,0.95));" title="Moving ${compassLabel(deg)}">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="${trail.color}" stroke="#ffffff" stroke-width="2">
                  <path d="M12 2L19 20L12 16L5 20L12 2Z" />
                </svg>
              </div>`,
              iconSize: [18, 18],
              iconAnchor: [9, 9],
            });
            L.marker([(lat1 + lat2) / 2, (lng1 + lng2) / 2], {
              icon: arrowIcon,
              interactive: false,
            }).addTo(group);
          }
        }
      }

      // Check-in, new shop & shop visit pins along the trail (skip last point so latest badge renders cleanly on top)
      trail.routeWaypoints.forEach((pt, i) => {
        boundsPoints.push([pt.lat, pt.lng]);
        const isLast = i === trail.routeWaypoints.length - 1;
        if (isLast) return;

        if (pt.kind === 'heartbeat') {
          L.circleMarker([pt.lat, pt.lng], {
            radius: 3.5,
            color: trail.color,
            weight: 1.5,
            fillColor: '#ffffff',
            fillOpacity: 0.9,
          })
            .bindPopup(
              `<div style="font-size:12px;line-height:1.4">
                <strong>${escapeHtml(trail.rep.fullName)}</strong><br/>
                GPS Breadcrumb · ${escapeHtml(formatTimeIST(pt.createdAt))}
                ${pt.accuracyM ? `<br/><span style="color:#71717a">Accuracy: ±${pt.accuracyM}m</span>` : ''}
              </div>`
            )
            .addTo(group);
          return;
        }

        const badgeColor =
          pt.kind === 'order'
            ? '#15803d'
            : pt.kind === 'sample'
            ? '#0d9488'
            : pt.kind === 'shop_added'
            ? '#7c3aed'
            : '#1d4ed8';
        const dotIcon = L.divIcon({
          className: 'bliss-trail-pin',
          html: `<div style="width:14px;height:14px;border-radius:9999px;background:${badgeColor};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        });
        L.marker([pt.lat, pt.lng], { icon: dotIcon })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.45">
              <strong style="color:#18181b">${escapeHtml(pt.label)}</strong><br/>
              <span>${escapeHtml(trail.rep.fullName)} · ${escapeHtml(formatTimeIST(pt.createdAt))}</span>
              ${pt.detail ? `<br/><span style="color:${badgeColor};font-weight:600">${escapeHtml(pt.detail)}</span>` : ''}
            </div>`
          )
          .addTo(group);
      });

      // Latest / Live Rep Position Marker (with live travel-direction arrow)
      if (trail.latestPoint) {
        const lp = trail.latestPoint;
        boundsPoints.push([lp.lat, lp.lng]);
        let headingDeg: number | null = null;
        for (let idxBack = trail.routeWaypoints.length - 2; idxBack >= 0; idxBack--) {
          const prev = trail.routeWaypoints[idxBack];
          const segKm = haversineKm(prev.lat, prev.lng, lp.lat, lp.lng);
          if (segKm >= 0.02 && segKm < 80) {
            headingDeg = bearingDegrees(prev.lat, prev.lng, lp.lat, lp.lng);
            break;
          }
        }
        const headingArrowHtml =
          headingDeg !== null
            ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="#ffffff" style="transform:rotate(${headingDeg.toFixed(1)}deg);flex-shrink:0;" aria-hidden="true"><path d="M12 2L19 20L12 16L5 20L12 2Z"/></svg>`
            : '';
        const pulseRing = trail.age.isLive
          ? `<span style="position:absolute;inset:-4px;border-radius:9999px;border:2px solid ${trail.color};opacity:0.45;"></span>`
          : '';
        const repIcon = L.divIcon({
          className: 'bliss-rep-marker',
          html: `<div style="position:relative;display:flex;align-items:center;gap:4px;padding:3px 8px 3px 4px;border-radius:9999px;background:${trail.color};color:#fff;font-weight:700;font-size:11px;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.3);white-space:nowrap;">
            ${pulseRing}
            <span style="width:18px;height:18px;border-radius:9999px;background:rgba(255,255,255,0.22);display:inline-flex;align-items:center;justify-content:center;font-size:10px;">${escapeHtml(trail.initials)}</span>
            <span>${escapeHtml(trail.rep.fullName.split(' ')[0] || 'Rep')}</span>
            ${headingArrowHtml}
          </div>`,
          iconSize: [110, 28],
          iconAnchor: [55, 14],
        });
        L.marker([lp.lat, lp.lng], { icon: repIcon, zIndexOffset: 500 })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.5;min-width:205px">
              <strong style="font-size:13px;color:#18181b">${escapeHtml(trail.rep.fullName)}</strong><br/>
              <span style="color:#71717a">${escapeHtml(trail.zone)}</span><br/>
              <span style="color:${trail.age.isLive ? '#047857' : '#b45309'};font-weight:600">${escapeHtml(trail.age.text)}</span> · ${escapeHtml(lp.label)}<br/>
              <span>Visits: <strong>${trail.totalVisits}</strong> · Orders: <strong>${trail.bookedCount}</strong> (${escapeHtml(formatINR(trail.bookingValue))})</span><br/>
              <span>New Shops Added: <strong>${trail.newShopsCount}</strong> · Road Est.: <strong>${trail.distanceKm.toFixed(1)} km</strong>${
                headingDeg !== null ? ` (${compassLabel(headingDeg)})` : ''
              }</span>
            </div>`
          )
          .addTo(group);
      }
    }

    if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 14, { animate: true });
    } else if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36], maxZoom: 15 });
    }
  }, [visibleTrails, showRouteLines]);

  const activePinsCount = repTrails.filter((t) => t.latestPoint !== null).length;

  return (
    <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Navigation className="w-4 h-4 text-amber-800" />
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Live Sales Rep Map &amp; Road Route Trail ({data.dateIST})
            </h3>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
              {activePinsCount} / {repTrails.length} located
            </span>
            {routingBusy && (
              <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                Snapping to roads...
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            Routes follow roads between GPS pins, filtering indoor GPS drift while tracking shops added &amp; visits
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRouteLines((p) => !p)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              showRouteLines
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-zinc-50 border-zinc-200 text-zinc-600'
            }`}
          >
            <Route className="w-3.5 h-3.5" />
            {showRouteLines ? 'Road Lines On' : 'Road Lines Off'}
          </button>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Sync Map
            </button>
          )}
        </div>
      </div>

      {/* Rep Filter Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedRepId('ALL')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
            selectedRepId === 'ALL'
              ? 'bg-zinc-900 text-white'
              : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
          }`}
        >
          All Reps ({repTrails.length})
        </button>
        {repTrails.map((t) => (
          <button
            key={t.rep.id}
            type="button"
            onClick={() => setSelectedRepId(t.rep.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
              selectedRepId === t.rep.id
                ? 'bg-amber-800 text-white'
                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
            }`}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                backgroundColor: t.age.isLive
                  ? '#10b981'
                  : t.latestPoint
                  ? t.color
                  : '#a1a1aa',
              }}
            />
            {t.rep.fullName}
          </button>
        ))}
      </div>

      {/* Map + Rep Status Cards Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-8 relative rounded-2xl overflow-hidden border border-zinc-200 bg-zinc-100 min-h-[380px]">
          <div ref={mapHostRef} className="w-full h-[380px] sm:h-[430px] z-0" />
          {activePinsCount === 0 && (
            <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[400] flex items-center justify-center">
              <div className="bg-white/95 backdrop-blur-xs border border-zinc-200 rounded-xl px-4 py-2 text-xs text-zinc-600 shadow-sm flex items-center gap-2">
                <Compass className="w-4 h-4 text-amber-700 shrink-0" />
                No GPS pings, check-ins, or orders recorded for {data.dateIST} yet. Pins appear automatically as reps open the CRM or punch visits.
              </div>
            </div>
          )}
        </div>

        <div className="xl:col-span-4 space-y-2.5 max-h-[430px] overflow-y-auto pr-1">
          {repTrails.map((t) => {
            const isFocused = selectedRepId === t.rep.id;
            return (
              <div
                key={t.rep.id}
                onClick={() => setSelectedRepId(isFocused ? 'ALL' : t.rep.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    setSelectedRepId(isFocused ? 'ALL' : t.rep.id);
                  }
                }}
                className={`p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  isFocused
                    ? 'border-amber-700 bg-amber-50/70'
                    : 'border-zinc-200 bg-zinc-50/60 hover:bg-zinc-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-7 h-7 rounded-full text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0"
                      style={{ backgroundColor: t.color }}
                    >
                      {t.initials}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-900 truncate">
                        {t.rep.fullName}
                        {isMarketingManagerRole(t.rep.role) && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-bold">
                            {t.rep.role === 'marketing_manager_2' ? 'Area Mktg Mgr' : 'Mktg Mgr'}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate">{t.zone}</p>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                      t.age.isLive
                        ? 'bg-emerald-100 text-emerald-800'
                        : t.latestPoint
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-zinc-200 text-zinc-600'
                    }`}
                  >
                    {t.age.text}
                  </span>
                </div>

                <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-[11px] border-t border-zinc-200/70 pt-2">
                  <div>
                    <span className="text-zinc-400 block">Visits/Ord</span>
                    <span className="font-mono-num font-semibold text-zinc-800">
                      {t.totalVisits}/{t.bookedCount}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400 block">New Shops</span>
                    <span className="font-mono-num font-semibold text-violet-700">
                      {t.newShopsCount}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400 block">Road Dist.</span>
                    <span className="font-mono-num font-semibold text-zinc-800">
                      {t.distanceKm.toFixed(1)} km
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-zinc-400 block">GPS Pts</span>
                    <span className="font-mono-num font-semibold text-zinc-800">
                      {t.points.length}
                    </span>
                  </div>
                </div>

                {t.latestPoint && (
                  <p className="mt-1.5 text-[11px] text-zinc-500 truncate flex items-center gap-1">
                    <MapPin className="w-3 h-3 shrink-0 text-amber-700" />
                    {t.latestPoint.label}
                  </p>
                )}
              </div>
            );
          })}
          {repTrails.length === 0 && (
            <p className="text-xs text-zinc-500 py-8 text-center">
              No active field sales representatives found.
            </p>
          )}
        </div>
      </div>

      {/* Marker Legend */}
      <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-zinc-500 border-t border-zinc-100">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-700 inline-block" /> Rep Live / Latest Position
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-700 inline-block" /> Shop Visit / Booked Order
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" /> Sample Drop
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-violet-600 inline-block" /> New Shop Added
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-blue-700 inline-block" /> Attendance / First Outlet Check-In
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="font-bold text-amber-800">▲</span> Road Direction of Travel
        </span>
      </div>
    </section>
  );
};
