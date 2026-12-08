import { useEffect } from "react";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import { fa } from "../lib/format";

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

const TRUCK = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"><path d="M2.5 8.5h10v6.5h-10z"/><path d="M12.5 11h3.4l2.6 2.6v1.4h-6z"/><circle cx="6.5" cy="16.8" r="1.35" fill="#fff" stroke="none"/><circle cx="16.2" cy="16.8" r="1.35" fill="#fff" stroke="none"/></svg>`;

function phaseOf(vehicle: MapVehicle): FleetPhase {
  return vehicle.phase ?? (vehicle.gps_status === "lost" ? "lost" : vehicle.connectivity === "offline" ? "delay" : "on");
}

function truckIcon(vehicle: MapVehicle, hot: boolean) {
  return L.divIcon({
    className: "truck-pin",
    html: `<div class="rig ${phaseOf(vehicle)}${hot ? " hot" : ""}">${TRUCK}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

function pinIcon(order: number) {
  return L.divIcon({
    className: "stop-pin",
    html: `<svg class="pin-svg" viewBox="0 0 32 42" width="28" height="36"><path d="M16 1.6C8.2 1.6 2.4 7.5 2.4 15.4 2.4 24.6 16 40.4 16 40.4s13.6-15.8 13.6-25C29.6 7.5 23.8 1.6 16 1.6z" fill="#fff" stroke="#1a8f4e" stroke-width="1.6"/><text x="16" y="20" text-anchor="middle" font-size="12" font-family="Vazirmatn,Tahoma,sans-serif" font-weight="700" fill="#127a40">${fa(order)}</text></svg>`,
    iconSize: [28, 36],
    iconAnchor: [14, 34],
  });
}

function Pattern() {
  const map = useMap();
  useEffect(() => {
    if (map.getPane("pattern")) return;
    const pane = map.createPane("pattern");
    pane.classList.add("map-pattern");
    pane.style.zIndex = "250";
    pane.style.pointerEvents = "none";
  }, [map]);
  return null;
}

function Fit({ vehicles, stops }: { vehicles: MapVehicle[]; stops: MapStop[] }) {
  const map = useMap();
  useEffect(() => {
    const points = [
      ...vehicles.map((item) => [item.lat, item.lng] as [number, number]),
      ...stops.map((item) => [item.customer_lat, item.customer_lng] as [number, number]),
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

export function FleetMap({ vehicles, stops, selected, expanded }: { vehicles: MapVehicle[]; stops: MapStop[]; selected?: string; expanded?: boolean }) {
  const shown = selected ? vehicles.filter((item) => item.id === selected) : vehicles;
  return (
    <div className={`map-frame${expanded ? " expanded" : ""}`}>
      <MapContainer center={[36.31, 59.57]} zoom={12} className="map-canvas" scrollWheelZoom zoomControl>
        <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Pattern />
        {selected ? <Fly vehicle={vehicles.find((item) => item.id === selected)} /> : <Fit vehicles={vehicles} stops={stops} />}
        {shown.map((vehicle) => {
          const line = [
            [vehicle.lat, vehicle.lng] as [number, number],
            ...stops
              .filter((stop) => stop.vehicle_id === vehicle.id)
              .sort((a, b) => a.planned_order - b.planned_order)
              .map((stop) => [stop.customer_lat, stop.customer_lng] as [number, number]),
          ];
          return line.length > 1 ? (
            <Polyline key={vehicle.id} positions={line} pathOptions={{ color: "#1a8f4e", weight: 3, dashArray: "2 10", opacity: 0.95, lineCap: "round" }} />
          ) : null;
        })}
        {stops.map((stop) => (
          <Marker key={stop.id} position={[stop.customer_lat, stop.customer_lng]} icon={pinIcon(stop.planned_order)}>
            <Popup><strong>{stop.center_name}</strong></Popup>
          </Marker>
        ))}
        {vehicles.map((vehicle) => (
          <Marker key={vehicle.id} position={[vehicle.lat, vehicle.lng]} icon={truckIcon(vehicle, selected === vehicle.id)} zIndexOffset={500}>
            <Popup>
              <strong>{vehicle.name}</strong>
              <div>{vehicle.plate}</div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
      <div className="map-legend">
        <span><i className="on" /> آنلاین</span>
        <span><i className="delay" /> تاخیر</span>
        <span><i className="lost" /> GPS قطع</span>
      </div>
    </div>
  );
}
