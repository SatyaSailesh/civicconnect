import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAuth } from '../context/auth';
import './MapTheme.css';

function formPoint(point) {
    const { lat, lng } = point.wrap();
    return { lat: Math.max(-90, Math.min(90, lat)), lng };
}

export default function LocationPicker({ lat, lng, onChange }) {
    const { user } = useAuth();
    const container = useRef(null);
    const mapRef = useRef(null);
    const markerRef = useRef(null);
    const onChangeRef = useRef(onChange);
    const [unavailable, setUnavailable] = useState(false);
    const [touchMap] = useState(() => window.matchMedia('(pointer: coarse)').matches);
    useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
    useEffect(() => {
        const map = L.map(container.current, { scrollWheelZoom: false, dragging: !touchMap }).setView([20.5937, 78.9629], 5);
        mapRef.current = map;
        L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            className: 'civic-basemap-tiles', maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).on('tileerror', () => setUnavailable(true)).addTo(map);
        map.on('click', event => onChangeRef.current(formPoint(event.latlng)));
        return () => { map.remove(); mapRef.current = null; markerRef.current = null; };
    }, [touchMap]);
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        if (lat == null || lng == null) {
            if (markerRef.current) map.removeLayer(markerRef.current);
            markerRef.current = null;
            return;
        }
        const coords = [Number(lat), Number(lng)];
        if (!coords.every(Number.isFinite) || Math.abs(coords[0]) > 90 || Math.abs(coords[1]) > 180) return;
        if (!markerRef.current) {
            const icon = L.divIcon({ className: '', html: '<span style="display:block;width:22px;height:22px;background:#10b981;border:2px solid white;border-radius:50%;box-shadow:0 1px 6px #0009;touch-action:none"></span>', iconSize: [22, 22], iconAnchor: [11, 11] });
            markerRef.current = L.marker(coords, { draggable: true, icon, title: 'Selected complaint pin' }).addTo(map);
            markerRef.current.on('dragend', () => {
                onChangeRef.current(formPoint(markerRef.current.getLatLng()));
            });
        } else markerRef.current.setLatLng(coords);
        map.setView(coords, Math.max(map.getZoom(), 16), { animate: false });
    }, [lat, lng]);
    return <div data-map-theme={user?.mapTheme === 'dark' ? 'dark' : 'light'} className="space-y-2">
        <p id="complaint-map-help" className="text-xs text-white/65">Zoom in, then tap or click the issue location. Drag the pin to adjust it. {touchMap && 'Use two fingers to move the map.'}</p>
        <div ref={container} aria-label="Choose complaint location on map" aria-describedby="complaint-map-help" className="isolate h-48 rounded-xl border border-white/10 sm:h-52" />
        {unavailable && <p role="status" className="text-xs text-amber-300">Some map tiles could not load. You can still enter coordinates or use your written location.</p>}
    </div>;
}
