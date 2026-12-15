import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import type {
  BusStopDwellEvent,
  CorridorStop,
  LatLng,
  LiveBus,
  MapRouteOverlay,
} from '../types/viacol';

interface LeafletMapProps {
  polyline: LatLng[];
  routeOverlays?: MapRouteOverlay[];
  stops: CorridorStop[];
  stopDwellEvents?: BusStopDwellEvent[];
  buses: LiveBus[];
  selectedStopId?: string;
  selectedBusId?: string;
  focusPoint?: LatLng | null;
  panTarget?: LatLng | null;
  userLocation?: LatLng | null;
  darkMode?: boolean;
  compact?: boolean;
  heightClassName?: string;
  onSelectStop?: (stop: CorridorStop) => void;
  onSelectBus?: (bus: LiveBus) => void;
  onSelectRouteOverlay?: (routeId: string) => void;
}

function normalizeLatLngs(points: LatLng[] | undefined): Array<[number, number]> {
  if (!Array.isArray(points)) return [];
  const result: Array<[number, number]> = [];
  for (const p of points) {
    if (Array.isArray(p) && p.length >= 2) {
      const lat = Number(p[0]);
      const lng = Number(p[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) result.push([lat, lng]);
    } else if (p && typeof p === 'object') {
      const rec = p as unknown as Record<string, unknown>;
      const lat = Number(rec.lat ?? rec.latitud);
      const lng = Number(rec.lng ?? rec.lon ?? rec.longitud);
      if (Number.isFinite(lat) && Number.isFinite(lng)) result.push([lat, lng]);
    }
  }
  return result;
}

export function LeafletMap({
  polyline,
  routeOverlays,
  stops,
  stopDwellEvents = [],
  buses,
  selectedStopId,
  selectedBusId,
  focusPoint,
  panTarget,
  userLocation,
  darkMode = false,
  compact = false,
  heightClassName = 'h-[360px] lg:h-full',
  onSelectStop,
  onSelectBus,
  onSelectRouteOverlay,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const stopsLayerRef = useRef<L.LayerGroup | null>(null);
  const dwellLayerRef = useRef<L.LayerGroup | null>(null);
  const busesLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const initialFitDoneRef = useRef(false);

  const onSelectStopRef = useRef(onSelectStop);
  const onSelectBusRef = useRef(onSelectBus);
  const onSelectRouteOverlayRef = useRef(onSelectRouteOverlay);
  onSelectStopRef.current = onSelectStop;
  onSelectBusRef.current = onSelectBus;
  onSelectRouteOverlayRef.current = onSelectRouteOverlay;

  // Mount Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [4.732, -74.245],
      zoom: compact ? 11 : 11,
      zoomControl: false,
      attributionControl: !compact,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    if (!compact) {
      L.control.zoom({ position: 'bottomright' }).addTo(map);
    }

    routeLayerRef.current = L.layerGroup().addTo(map);
    stopsLayerRef.current = L.layerGroup().addTo(map);
    dwellLayerRef.current = L.layerGroup().addTo(map);
    busesLayerRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const invalidate = () => {
      if (mapRef.current) {
        mapRef.current.invalidateSize({ animate: false });
      }
    };
    const rafId = requestAnimationFrame(invalidate);
    const timerId = setTimeout(invalidate, 220);

    const resizeObserver = new ResizeObserver(invalidate);
    resizeObserver.observe(containerRef.current);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      resizeObserver.disconnect();
      map.stop();
      map.remove();
      mapRef.current = null;
      initialFitDoneRef.current = false;
    };
  }, [compact]);

  // Draw independent per-fleet road-snapped polylines
  useEffect(() => {
    const layer = routeLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    layer.clearLayers();

    const overlaysToRender: MapRouteOverlay[] =
      Array.isArray(routeOverlays) && routeOverlays.length > 0
        ? routeOverlays
        : [
            {
              id: 'default-corridor',
              route_id: 'default-corridor',
              label: 'Corredor Sabana',
              company: 'Flota Sabana S.A.',
              color: darkMode ? '#38BDF8' : '#1D4ED8',
              polyline,
              is_selected: true,
              is_dimmed: false,
            },
          ];

    const allBoundsPts: Array<[number, number]> = [];
    const selectedBoundsPts: Array<[number, number]> = [];

    // Render dimmed/secondary overlays first, selected overlays on top
    const sortedOverlays = [...overlaysToRender].sort(
      (a, b) => Number(Boolean(a.is_selected)) - Number(Boolean(b.is_selected))
    );

    sortedOverlays.forEach((ov) => {
      const latLngs = normalizeLatLngs(ov.polyline);
      if (latLngs.length < 2) return;

      allBoundsPts.push(...latLngs);
      if (ov.is_selected) {
        selectedBoundsPts.push(...latLngs);
      }

      const color = ov.color || (darkMode ? '#38BDF8' : '#1D4ED8');
      const isDimmed = Boolean(ov.is_dimmed);
      const isSelected = Boolean(ov.is_selected);
      const isAlternate = Boolean(ov.is_alternate);

      // Outer road casing for strong readability on OpenStreetMap
      const casing = L.polyline(latLngs, {
        color: darkMode ? '#0F172A' : '#FFFFFF',
        weight: isSelected ? 10 : isDimmed ? 5 : 8,
        opacity: isDimmed ? 0.25 : 0.72,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      });
      casing.addTo(layer);

      // Primary road-following colored corridor per fleet/company
      const mainLine = L.polyline(latLngs, {
        color,
        weight: isSelected ? 6 : isDimmed ? 3 : 4.5,
        opacity: isDimmed ? 0.32 : 0.94,
        dashArray: isAlternate ? '11, 7' : undefined,
        lineCap: 'round',
        lineJoin: 'round',
      });

      mainLine.bindTooltip(
        `<div style="font-size:11px;font-weight:700;line-height:1.3;">
          <div style="color:${color};">${ov.company}</div>
          <div style="color:#0F172A;">${ov.label}${isAlternate ? ' · Alterna' : ''}</div>
        </div>`,
        { sticky: true, direction: 'top' }
      );

      mainLine.on('click', () => {
        onSelectRouteOverlayRef.current?.(ov.route_id);
      });

      mainLine.addTo(layer);

      if (isSelected && !isAlternate) {
        L.polyline(latLngs, {
          color: '#FFFFFF',
          weight: 1.5,
          opacity: 0.65,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(layer);
      }
    });

    const fitPts = selectedBoundsPts.length >= 2 ? selectedBoundsPts : allBoundsPts;
    if (fitPts.length >= 2 && !initialFitDoneRef.current) {
      initialFitDoneRef.current = true;
      const bounds = L.latLngBounds(fitPts);
      map.invalidateSize({ animate: false });
      map.fitBounds(bounds, {
        padding: compact ? [24, 24] : [36, 36],
        maxZoom: compact ? 12 : 13,
        animate: false,
      });
    }
  }, [polyline, routeOverlays, darkMode, compact]);

  // Draw clickable corridor stop markers
  useEffect(() => {
    const layer = stopsLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    stops.forEach((stop) => {
      const isSelected = stop.id === selectedStopId;
      const html = isSelected
        ? `<div style="display:flex;align-items:center;gap:6px;transform:translate(-10px,-14px);">
             <div style="width:20px;height:20px;border-radius:9999px;background:#DC2626;border:3px solid #FFFFFF;box-shadow:0 3px 10px rgba(220,38,38,0.45);display:flex;align-items:center;justify-content:center;">
               <div style="width:5px;height:5px;border-radius:9999px;background:#FFFFFF;"></div>
             </div>
             <span style="background:#FFFFFF;color:#0F172A;font-weight:700;font-size:11px;padding:2px 7px;border-radius:7px;white-space:nowrap;border:1px solid #CBD5E1;box-shadow:0 2px 6px rgba(15,23,42,0.12);">${stop.name}</span>
           </div>`
        : `<div style="display:flex;align-items:center;gap:5px;transform:translate(-6px,-8px);">
             <div style="width:11px;height:11px;border-radius:9999px;background:#0F4C81;border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(15,76,129,0.4);"></div>
             <span style="background:rgba(255,255,255,0.94);color:#334155;font-weight:600;font-size:10px;padding:1px 6px;border-radius:5px;white-space:nowrap;border:1px solid #E2E8F0;">${stop.name}</span>
           </div>`;

      const icon = L.divIcon({
        className: 'viacol-stop-marker',
        html,
        iconSize: [0, 0],
      });

      const marker = L.marker([stop.lat, stop.lng], { icon, zIndexOffset: isSelected ? 400 : 120 });
      marker.on('click', () => {
        onSelectStopRef.current?.(stop);
      });
      marker.addTo(layer);
    });
  }, [stops, selectedStopId]);

  // Draw visual markers for recorded stops & detentions of the selected bus
  useEffect(() => {
    const layer = dwellLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    if (!Array.isArray(stopDwellEvents) || stopDwellEvents.length === 0) return;

    stopDwellEvents.forEach((ev, idx) => {
      if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lng)) return;
      const html = `
        <div style="display:flex;align-items:center;gap:5px;transform:translate(-11px,-22px);">
          <div style="width:22px;height:22px;border-radius:7px;background:#D97706;color:#FFFFFF;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:800;border:2px solid #FFFFFF;box-shadow:0 3px 9px rgba(217,119,6,0.45);display:flex;align-items:center;justify-content:center;">
            P${idx + 1}
          </div>
          <span style="background:#FFFBEB;color:#78350F;font-weight:700;font-size:10px;padding:2px 6px;border-radius:6px;white-space:nowrap;border:1px solid #FCD34D;box-shadow:0 2px 5px rgba(15,23,42,0.12);">
            ${ev.stop_name} · ${ev.arrival_time} (${ev.dwell_minutes}m)
          </span>
        </div>
      `;

      const icon = L.divIcon({
        className: 'viacol-dwell-marker',
        html,
        iconSize: [0, 0],
      });

      const marker = L.marker([ev.lat, ev.lng], { icon, zIndexOffset: 520 });
      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.4;">
          <strong>${ev.stop_name}</strong> (${ev.municipality})<br/>
          Hora detención: <strong>${ev.arrival_time}</strong> · Duración: <strong>${ev.dwell_minutes} min</strong><br/>
          Subieron: <strong>${ev.passengers_boarded}</strong> · Bajaron: <strong>${ev.passengers_alighted}</strong>
          ${ev.note ? `<div style="margin-top:4px;color:#475569;">${ev.note}</div>` : ''}
        </div>`
      );
      marker.addTo(layer);
    });
  }, [stopDwellEvents]);

  // Draw live bus markers color-coded to their fleet route
  useEffect(() => {
    const layer = busesLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    buses.forEach((bus) => {
      const isSelected = bus.dispatch_id === selectedBusId;
      const fleetColor = bus.route_color || '#0F4C81';
      const bgColor = bus.is_full ? '#DC2626' : fleetColor;

      const opacityStyle = bus.signal_attenuated ? 'opacity:0.65;' : '';
      const statusText = bus.is_full
        ? 'LLENO'
        : bus.is_alternate_route
          ? `Alterna · ${bus.available_seats} lib`
          : `${bus.speed_kmh} km/h · ${bus.available_seats} lib`;

      const ringStyle = isSelected
        ? 'box-shadow:0 0 0 3px rgba(255,255,255,0.95),0 6px 16px rgba(15,23,42,0.38);'
        : 'box-shadow:0 4px 12px rgba(15,23,42,0.28);';

      const html = `
        <div style="${opacityStyle}display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);cursor:pointer;">
          <div style="background:${bgColor};color:#FFFFFF;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;padding:3px 8px;border-radius:8px;white-space:nowrap;border:2px solid #FFFFFF;${ringStyle}display:flex;align-items:center;gap:5px;">
            <span>${bus.plate}</span>
            <span style="opacity:0.85;font-size:10px;">${bus.internal_number}</span>
          </div>
          <div style="margin-top:2px;background:${bus.is_alternate_route ? '#FEF3C7' : bus.is_full ? '#FEE2E2' : '#DCFCE7'};color:${bus.is_alternate_route ? '#92400E' : bus.is_full ? '#991B1B' : '#166534'};font-size:9.5px;font-weight:700;padding:1px 6px;border-radius:5px;white-space:nowrap;border:1px solid rgba(15,23,42,0.1);">
            ${statusText}
          </div>
          <div style="margin-top:2px;width:24px;height:24px;border-radius:9999px;background:${bgColor};border:2px solid #FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(15,23,42,0.3);transform:rotate(${bus.heading}deg);">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="white"><path d="M12 2L19 21L12 17L5 21L12 2Z"/></svg>
          </div>
        </div>
      `;

      const icon = L.divIcon({
        className: 'viacol-bus-marker',
        html,
        iconSize: [0, 0],
      });

      const marker = L.marker([bus.lat, bus.lng], {
        icon,
        zIndexOffset: isSelected ? 920 : 650,
      });

      marker.on('click', () => {
        onSelectBusRef.current?.(bus);
      });

      marker.addTo(layer);
    });
  }, [buses, selectedBusId]);

  // Draw native GPS user location dot
  useEffect(() => {
    const layer = userLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!userLocation || !Number.isFinite(userLocation.lat) || !Number.isFinite(userLocation.lng)) {
      return;
    }

    const html = `
      <div style="position:relative;width:28px;height:28px;transform:translate(-14px,-14px);display:flex;align-items:center;justify-content:center;">
        <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(37,99,235,0.28);animation:ping 1.6s cubic-bezier(0,0,0.2,1) infinite;"></span>
        <span style="position:relative;width:14px;height:14px;border-radius:9999px;background:#2563EB;border:3px solid #FFFFFF;box-shadow:0 2px 10px rgba(37,99,235,0.65);"></span>
      </div>
    `;

    const icon = L.divIcon({
      className: 'viacol-user-gps-marker',
      html,
      iconSize: [0, 0],
    });

    L.marker([userLocation.lat, userLocation.lng], {
      icon,
      zIndexOffset: 950,
      interactive: false,
    }).addTo(layer);
  }, [userLocation]);

  // Pan cleanly when focusPoint updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusPoint) return;
    map.setView([focusPoint.lat, focusPoint.lng], Math.max(map.getZoom(), 12), {
      animate: false,
    });
  }, [focusPoint]);

  // Smooth panTo when following an active bus every 4 seconds
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !panTarget) return;
    map.panTo([panTarget.lat, panTarget.lng], { animate: true, duration: 0.65 });
  }, [panTarget]);

  return (
    <div
      className={`relative isolate w-full overflow-hidden ${heightClassName} ${
        darkMode ? 'viacol-map-dark' : ''
      }`}
      data-testid="leaflet-corridor-map"
    >
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
