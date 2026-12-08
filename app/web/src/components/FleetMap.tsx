import { useEffect, useRef } from "react";
import { MapContainer, Polyline, Popup, TileLayer, Marker, useMap } from "react-leaflet";
import L from "leaflet";
import { fa } from "../lib/format";
import { truckSprite } from "./truck3d";

export type FleetPhase = "on" | "delay" | "lost" | "load";

export type MapVehicle = {
  id: string;
  name: string;
  plate: string;
  lat: number;
  lng: number;
  gps_status: string;
  connectivity: string;
  progress: number;
  phase?: FleetPhase;
};

export type MapStop = { id: string; center_name: string; customer_lat: number; customer_lng: number; status: string; vehicle_id: string; planned_order: number };

type Pt = [number, number];

function phaseOf(vehicle: MapVehicle): FleetPhase {
  return vehicle.phase ?? (vehicle.gps_status === "lost" ? "lost" : vehicle.connectivity === "offline" ? "delay" : "on");
}

function bearing(a: Pt, b: Pt) {
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

function routeOf(vehicle: MapVehicle, stops: MapStop[]): Pt[] {
  const own = stops
    .filter((stop) => stop.vehicle_id === vehicle.id && Number.isFinite(stop.customer_lat) && Number.isFinite(stop.customer_lng))
    .sort((a, b) => a.planned_order - b.planned_order)
    .map((stop) => [stop.customer_lat, stop.customer_lng] as Pt);
  const start: Pt = [vehicle.lat, vehicle.lng];
  const points = [start, ...own.filter((point) => L.latLng(start).distanceTo(L.latLng(point)) > 25)];
  return points.length > 1 ? points : [start];
}

function measure(points: Pt[]) {
  const lens: number[] = [];
  let total = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const distance = L.latLng(points[index]).distanceTo(L.latLng(points[index + 1]));
    lens.push(distance);
    total += distance;
  }
  return { lens, total };
}

function pointAt(points: Pt[], lens: number[], total: number, t: number) {
  if (points.length < 2 || total < 1) return { pos: points[0], heading: 0 };
  let remain = ((t % 1) + 1) % 1 * total;
  for (let index = 0; index < lens.length; index += 1) {
    const span = lens[index];
    if (remain <= span || index === lens.length - 1) {
      const u = span === 0 ? 0 : Math.min(1, remain / span);
      const a = points[index];
      const b = points[index + 1];
      return {
        pos: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] as Pt,
        heading: bearing(a, b),
      };
    }
    remain -= span;
  }
  return { pos: points[points.length - 1], heading: 0 };
}

function truckPixels(zoom: number) {
  const metersPerPixel = (156543.03392 * Math.cos((36.31 * Math.PI) / 180)) / 2 ** zoom;
  return Math.max(14, Math.min(52, 320 / metersPerPixel));
}

function truckBox(zoom: number) {
  const body = Math.round(truckPixels(zoom));
  const width = Math.round(body * 0.82);
  return { body, width, named: body >= 30 };
}

function truckIcon(vehicle: MapVehicle, heading: number, hot: boolean, zoom: number) {
  const phase = phaseOf(vehicle);
  const src = truckSprite(phase, heading);
  const box = truckBox(zoom);
  return L.divIcon({
    className: "truck-pin",
    html: `<div class="mover ${phase}${hot ? " hot" : ""}${box.named ? "" : " compact"}" style="width:${box.width}px;height:${box.body + (box.named ? 16 : 0)}px"><img class="mover-body" alt="" draggable="false" width="${box.width}" height="${box.body}" src="${src}" /><em>${vehicle.name.split(" ")[0]}</em></div>`,
    iconSize: [box.width, box.body + (box.named ? 16 : 0)],
    iconAnchor: [box.width / 2, box.body / 2],
  });
}

function paintTruckSize(marker: L.Marker, zoom: number) {
  const el = marker.getElement();
  const box = truckBox(zoom);
  if (!el) return;
  const mover = el.querySelector(".mover") as HTMLElement | null;
  const img = el.querySelector("img.mover-body") as HTMLElement | null;
  if (!mover || !img) return;
  const height = box.body + (box.named ? 16 : 0);
  mover.classList.toggle("compact", !box.named);
  mover.style.width = `${box.width}px`;
  mover.style.height = `${height}px`;
  img.style.width = `${box.width}px`;
  img.style.height = `${box.body}px`;
  el.style.width = `${box.width}px`;
  el.style.height = `${height}px`;
  el.style.marginLeft = `${-box.width / 2}px`;
  el.style.marginTop = `${-box.body / 2}px`;
}

function pinIcon(order: number) {
  return L.divIcon({
    className: "stop-pin",
    html: `<svg class="pin-svg" viewBox="0 0 32 42" width="28" height="36"><path d="M16 1.6C8.2 1.6 2.4 7.5 2.4 15.4 2.4 24.6 16 40.4 16 40.4s13.6-15.8 13.6-25C29.6 7.5 23.8 1.6 16 1.6z" fill="#fff" stroke="#1a8f4e" stroke-width="1.6"/><text x="16" y="20" text-anchor="middle" font-size="12" font-family="Vazirmatn,Tahoma,sans-serif" font-weight="700" fill="#127a40">${fa(order)}</text></svg>`,
    iconSize: [28, 36],
    iconAnchor: [14, 34],
  });
}

function Fit({ vehicles, stops }: { vehicles: MapVehicle[]; stops: MapStop[] }) {
  const map = useMap();
  useEffect(() => {
    const points = [
      ...vehicles.map((item) => [item.lat, item.lng] as Pt),
      ...stops.map((item) => [item.customer_lat, item.customer_lng] as Pt),
    ].filter((point) => Number.isFinite(point[0]) && Number.isFinite(point[1]));
    if (points.length > 1) map.fitBounds(points, { padding: [42, 42], maxZoom: 13 });
  }, [vehicles, stops, map]);
  return null;
}

function Fly({ vehicle }: { vehicle?: MapVehicle }) {
  const map = useMap();
  useEffect(() => {
    if (vehicle) map.flyTo([vehicle.lat, vehicle.lng], 13, { duration: 0.6 });
  }, [vehicle, map]);
  return null;
}

function FlowLine({ positions }: { positions: Pt[] }) {
  const ref = useRef<L.Polyline | null>(null);
  useEffect(() => {
    let offset = 0;
    const id = window.setInterval(() => {
      offset -= 1;
      ref.current?.setStyle({ dashOffset: String(offset) });
    }, 70);
    return () => window.clearInterval(id);
  }, [positions]);
  return <Polyline ref={ref} positions={positions} pathOptions={{ color: "#1a8f4e", weight: 4, opacity: 0.9, dashArray: "8 14", lineCap: "round" }} />;
}

function MovingTrucks({ vehicles, stops, selected }: { vehicles: MapVehicle[]; stops: MapStop[]; selected?: string }) {
  const map = useMap();
  const selectedRef = useRef(selected);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  selectedRef.current = selected;
  const signature = vehicles.map((item) => `${item.id}:${item.lat}:${item.lng}:${item.phase}`).join("|")
    + stops.map((item) => `${item.id}:${item.vehicle_id}:${item.customer_lat}:${item.planned_order}`).join("|");

  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    const markers = new Map<string, L.Marker>();
    const runners = vehicles.map((vehicle) => {
      const points = routeOf(vehicle, stops);
      const { lens, total } = measure(points);
      const phase = phaseOf(vehicle);
      const duration = (phase === "lost" ? 46 : phase === "delay" ? 34 : 20) + (vehicle.id.charCodeAt(vehicle.id.length - 1) % 5);
      const start = pointAt(points, lens, total, 0);
      const marker = L.marker(start.pos, {
        icon: truckIcon(vehicle, start.heading, selectedRef.current === vehicle.id, map.getZoom()),
        zIndexOffset: 800,
      });
      const nextName = stops.filter((stop) => stop.vehicle_id === vehicle.id).sort((a, b) => a.planned_order - b.planned_order)[0]?.center_name;
      marker.bindPopup(`<strong>${vehicle.name}</strong><div>${vehicle.plate}</div><div>${nextName ? `به سمت ${nextName}` : "در مسیر شیفت"}</div>`);
      marker.addTo(group);
      markers.set(vehicle.id, marker);
      return { vehicle, marker, points, lens, total, duration, t: Math.random() * 0.35, heading: start.heading };
    });
    markersRef.current = markers;
    const resize = () => {
      for (const marker of markers.values()) paintTruckSize(marker, map.getZoom());
    };
    resize();
    map.on("zoom zoomend", resize);
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      for (const runner of runners) {
        if (runner.total < 40) continue;
        runner.t = (runner.t + dt / runner.duration) % 1;
        const spot = pointAt(runner.points, runner.lens, runner.total, runner.t);
        runner.marker.setLatLng(spot.pos);
        const img = runner.marker.getElement()?.querySelector("img.mover-body") as HTMLImageElement | null;
        if (img) {
          const src = truckSprite(phaseOf(runner.vehicle), spot.heading);
          if (img.getAttribute("src") !== src) img.setAttribute("src", src);
        }
        runner.heading = spot.heading;
      }
    };
    const timer = window.setInterval(tick, 50);
    return () => {
      window.clearInterval(timer);
      map.off("zoom zoomend", resize);
      group.remove();
      markersRef.current = new Map();
    };
  }, [map, signature]);

  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      marker.getElement()?.querySelector(".mover")?.classList.toggle("hot", id === selected);
    });
  }, [selected]);

  return null;
}

export function FleetMap({ vehicles, stops, selected, expanded }: { vehicles: MapVehicle[]; stops: MapStop[]; selected?: string; expanded?: boolean }) {
  const shown = selected ? vehicles.filter((item) => item.id === selected) : vehicles;
  return (
    <div className={`map-frame${expanded ? " expanded" : ""}`}>
      <MapContainer center={[36.31, 59.57]} zoom={12} className="map-canvas" scrollWheelZoom zoomControl>
        <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {selected ? <Fly vehicle={vehicles.find((item) => item.id === selected)} /> : <Fit vehicles={vehicles} stops={stops} />}
        {shown.map((vehicle) => {
          const line = routeOf(vehicle, stops);
          return line.length > 1 ? <FlowLine key={vehicle.id} positions={line} /> : null;
        })}
        {stops.map((stop) => (
          <Marker key={stop.id} position={[stop.customer_lat, stop.customer_lng]} icon={pinIcon(stop.planned_order)}>
            <Popup><strong>{stop.center_name}</strong></Popup>
          </Marker>
        ))}
        <MovingTrucks vehicles={vehicles} stops={stops} selected={selected} />
      </MapContainer>
      <div className="map-legend">
        <span><i className="on" /> آنلاین</span>
        <span><i className="delay" /> تاخیر</span>
        <span><i className="lost" /> GPS قطع</span>
      </div>
    </div>
  );
}
