import { useState, useEffect, useRef } from 'react';
import { motion as Motion, AnimatePresence } from 'framer-motion';
import api from '../services/api';
import { useAuth } from '../context/auth';
import ComplaintLocationFields from './ComplaintLocationFields';
import DuplicateSuggestions from './DuplicateSuggestions';

const CATEGORIES = ['Infrastructure', 'Corruption', 'Scam', 'Public Service'];
const CATEGORY_ICONS = {
    'Infrastructure': '🏗️',
    'Corruption': '⚖️',
    'Scam': '🚨',
    'Public Service': '🏛️',
};

const emptyLocation = {
    exactAddress: '', locationNote: '', locationNeedsReview: false, pinConfirmed: false,
    street: '', city: '', district: '', state: '', pincode: '', lat: null, lng: null,
};

function fillBlankAddress(previous, address) {
    return {
        exactAddress: previous.exactAddress || address.fullAddress || address.displayName || '',
        street: previous.street || address.street || '',
        city: previous.city || address.city || '',
        district: previous.district || address.district || '',
        state: previous.state || address.state || '',
        pincode: previous.pincode || address.pincode || '',
    };
}

// ─── Reverse geocode using OpenStreetMap Nominatim (free, no API key) ─────────
async function reverseGeocode(lat, lng) {
    const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&addressdetails=1`,
        { headers: { 'Accept-Language': 'en' }, signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) throw new Error('Reverse lookup failed');
    const data = await res.json();
    const a = data.address || {};
    return {
        fullAddress: data.display_name || '',
        street: [a.road, a.neighbourhood, a.suburb].filter(Boolean).join(', '),
        city: a.city || a.town || a.village || a.county || '',
        district: a.state_district || a.county || '',
        state: a.state || '',
        pincode: a.postcode || '',
    };
}
export default function NewComplaintModal({ isOpen, onClose, onSuccess }) {
    const [form, setForm] = useState({
        title: '',
        description: '',
        category: 'Infrastructure',
        ...emptyLocation,
        isPublic: false,
        infrastructureSubtype: '', assetReference: '',
        serviceName: '',
        serviceChannel: 'online',
        applicationReference: '', serviceOffice: '', applicationDate: '', reportedReference: '',
        scamChannel: 'online',
        approximateDate: '',
        departmentOrService: '',
    });
    const [images, setImages] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [focusedField, setFocusedField] = useState(null);
    const [detecting, setDetecting] = useState(false);
    const [locError, setLocError] = useState('');
    const [pinPickerOpen, setPinPickerOpen] = useState(false);
    const [locationQuery, setLocationQuery] = useState('');
    const [places, setPlaces] = useState([]);
    const [searchingPlaces, setSearchingPlaces] = useState(false);
    const [coordinateDraft, setCoordinateDraft] = useState(null);
    const locationRequest = useRef(0);
    const submitting = useRef(false);
    const [duplicates, setDuplicates] = useState(null);
    const [duplicateKey, setDuplicateKey] = useState('');
    const [continuedKey, setContinuedKey] = useState('');
    const [checkingDuplicates, setCheckingDuplicates] = useState(false);
    const [duplicateError, setDuplicateError] = useState(false);
    const { user } = useAuth();
    const [capabilities, setCapabilities] = useState(null);
    const [pilotPreview, setPilotPreview] = useState(null);
    const isHyderabadSelected = form.city.trim().toLowerCase() === 'hyderabad';
    const pilotPreviewKey = JSON.stringify([form.category, form.infrastructureSubtype, form.city, form.state, form.lat, form.lng, form.pinConfirmed]);
    const currentPilotPreview = pilotPreview?.key === pilotPreviewKey ? pilotPreview.value : null;
    const currentDuplicateKey = form.pinConfirmed ? JSON.stringify([form.category, form.lat, form.lng]) : '';
    useEffect(() => {
        if (isOpen) api.get('/capabilities').then(({ data }) => setCapabilities(data)).catch(() => setCapabilities(null));
    }, [isOpen]);
    useEffect(() => {
        if (!isOpen || !isHyderabadSelected || form.category !== 'Infrastructure' || form.infrastructureSubtype !== 'Streetlight') {
            return undefined;
        }
        let active = true;
        const timer = setTimeout(async () => {
            try {
                const { data } = await api.post('/complaints/pilot-preview', {
                    category: form.category, subtype: form.infrastructureSubtype,
                    city: form.city, state: form.state, lat: form.lat, lng: form.lng,
                    pinConfirmed: form.pinConfirmed,
                });
                if (active) setPilotPreview({ key: pilotPreviewKey, value: data.pilotRouting || { status: 'review', reason: 'not_in_pilot_coverage' } });
            } catch {
                if (active) setPilotPreview({ key: pilotPreviewKey, value: { status: 'review', reason: 'preview_unavailable' } });
            }
        }, 250);
        return () => { active = false; clearTimeout(timer); };
    }, [isOpen, isHyderabadSelected, form.category, form.infrastructureSubtype, form.city, form.state, form.lat, form.lng, form.pinConfirmed, pilotPreviewKey]);
    useEffect(() => {
        let active = true;
        const timer = setTimeout(async () => {
            if (!isOpen || !form.pinConfirmed || form.lat == null || form.lng == null || ['Scam', 'Corruption'].includes(form.category)) { setDuplicates(null); setDuplicateKey(''); setCheckingDuplicates(false); setDuplicateError(false); return; }
            setCheckingDuplicates(true); setDuplicateError(false);
            try {
                const { data } = await api.get('/complaints/duplicates', { params: { category: form.category, lat: form.lat, lng: form.lng } });
                if (active) { setDuplicates(data); setDuplicateKey(JSON.stringify([form.category, Number(form.lat), Number(form.lng)])); }
            } catch { if (active) { setDuplicates(null); setDuplicateError(true); } }
            finally { if (active) setCheckingDuplicates(false); }
        }, 350);
        return () => { active = false; clearTimeout(timer); };
    }, [isOpen, form.lat, form.lng, form.pinConfirmed, form.category]);

    if (!isOpen) return null;

    // ── Aadhaar gate ──
    if (user?.role === 'citizen' && !user?.aadhaarVerified) {
        return (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                <Motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                    className="max-w-md w-full rounded-3xl p-10 text-center"
                    style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', backdropFilter: 'blur(20px)' }}>
                    <div className="w-16 h-16 rounded-2xl mx-auto mb-6 flex items-center justify-center text-3xl"
                        style={{ background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.3)' }}>🪪</div>
                    <h2 className="text-2xl font-extrabold mb-3">Aadhaar Verification Required</h2>
                    <p className="text-white/50 mb-8 text-sm" style={{ fontFamily: "'DM Sans',sans-serif" }}>
                        Please verify your Aadhaar before filing complaints.
                    </p>
                    <button onClick={onClose} className="text-sm text-white/40 hover:text-white/70 transition-colors"
                        style={{ fontFamily: "'DM Sans',sans-serif" }}>Cancel</button>
                </Motion.div>
            </div>
        );
    }

    // ── Auto-detect location ──
    const locationText = [form.exactAddress || form.street, form.city, form.district, form.state, form.pincode]
        .map(value => value.trim()).filter(Boolean).join(', ').slice(0, 1000);

    const cancelLocationLookup = () => {
        locationRequest.current += 1;
        setSearchingPlaces(false);
        setDetecting(false);
        setPlaces([]);
        setLocError('');
    };

    const resetLocationControls = () => {
        cancelLocationLookup();
        setCoordinateDraft(null);
        setLocationQuery('');
        setPinPickerOpen(false);
    };

    const close = () => {
        if (submitting.current) return;
        cancelLocationLookup();
        onClose();
    };

    const updateLocationQuery = value => {
        cancelLocationLookup();
        setLocationQuery(value);
    };

    const searchLocations = async () => {
        const query = locationQuery.trim();
        if (searchingPlaces) return;
        if (query.length < 3) { setLocError('Enter at least 3 characters to search.'); return; }
        cancelLocationLookup();
        const request = locationRequest.current;
        setSearchingPlaces(true);
        try {
            const { data } = await api.get('/complaints/locations/search', { params: { query } });
            if (request !== locationRequest.current) return;
            setPlaces(data.results || []);
            if (!data.results?.length) setLocError('No matching places found. Choose a pin on the map or enter a written location for review.');
        } catch {
            if (request === locationRequest.current) setLocError('Place search is temporarily unavailable. Choose a pin on the map or enter a written location for review.');
        } finally {
            if (request === locationRequest.current) setSearchingPlaces(false);
        }
    };

    const setPin = (point, address = {}) => {
        cancelLocationLookup();
        setCoordinateDraft(null);
        setForm(previous => ({ ...previous, ...fillBlankAddress(previous, address), ...point, pinConfirmed: false, locationNeedsReview: false }));
        setPinPickerOpen(true);
        setContinuedKey('');
    };

    const updateWrittenLocation = (field, value) => {
        cancelLocationLookup();
        setContinuedKey('');
        if (field === 'city') setCoordinateDraft(null);
        setForm(previous => ({ ...previous, [field]: value, ...(field === 'city' && { lat: null, lng: null }), pinConfirmed: false, locationNeedsReview: false }));
    };

    const editCoordinates = draft => {
        cancelLocationLookup();
        setContinuedKey('');
        setCoordinateDraft(draft);
        setForm(previous => ({ ...previous, pinConfirmed: false }));
    };

    const confirmPin = () => {
        cancelLocationLookup();
        setForm(previous => ({ ...previous, pinConfirmed: true, locationNeedsReview: false }));
    };

    const clearPin = (review = false) => {
        cancelLocationLookup();
        setCoordinateDraft(null);
        setContinuedKey('');
        setForm(previous => ({ ...previous, lat: null, lng: null, pinConfirmed: false, locationNeedsReview: review }));
    };

    const detectLocation = () => {
        cancelLocationLookup();
        if (!navigator.geolocation) {
            setLocError('Your browser does not support device location. Choose a pin or use your written location.');
            return;
        }
        const request = locationRequest.current;
        setDetecting(true);
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                if (request !== locationRequest.current) return;
                const { latitude: lat, longitude: lng } = pos.coords;
                const geo = await reverseGeocode(lat, lng).catch(() => null);
                if (request !== locationRequest.current) return;
                setPin({ lat, lng }, geo || {});
                if (!geo) setLocError('GPS pin found, but address lookup is unavailable. Check your written location and confirm the pin when ready.');
            },
            (err) => {
                if (request !== locationRequest.current) return;
                setDetecting(false);
                setLocError(err.code === 1
                    ? 'Location permission denied. Choose a pin or use your written location.'
                    : 'Device location is unavailable. Choose a pin or use your written location.');
            },
            { timeout: 10000, enableHighAccuracy: true }
        );
    };

    const changeCategory = category => {
        if (category === form.category) return;
        setForm(previous => ({ ...previous, category, ...emptyLocation, isPublic: ['Scam', 'Corruption'].includes(category) ? false : previous.isPublic, infrastructureSubtype: '', assetReference: '', serviceName: '', serviceChannel: 'online', applicationReference: '', serviceOffice: '', applicationDate: '', reportedReference: '', scamChannel: 'online', approximateDate: '', departmentOrService: '' }));
        resetLocationControls();
        setDuplicates(null); setDuplicateKey(''); setContinuedKey('');
        if (['Scam', 'Corruption'].includes(category)) setImages(previous => { previous.forEach(image => URL.revokeObjectURL(image.preview)); return []; });
    };

    const changeLocationChannel = (field, value) => {
        setForm(previous => ({ ...previous, ...emptyLocation, [field]: value }));
        resetLocationControls();
    };

    // ── Image upload ──
    const handleImageUpload = (e) => {
        const files = Array.from(e.target.files);
        if (files.some(file => file.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
            setError('Use JPEG, PNG or WebP images, each 5 MB or smaller.'); return;
        }
        if (images.length + files.length > 2) { setError('Maximum 2 images allowed'); return; }
        setImages(prev => [...prev, ...files.map(f => ({ file: f, preview: URL.createObjectURL(f) }))]);
    };

    // ── Submit ──
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (submitting.current) return;
        setError('');
        if (!form.title.trim() || !form.description.trim()) {
            setError('Title and description are required.');
            return;
        }
        if (form.category === 'Infrastructure' && !form.infrastructureSubtype) { setError('Choose an infrastructure issue subtype.'); return; }
        if (form.category === 'Public Service' && !form.serviceName.trim()) { setError('Enter the public service name.'); return; }
        if (form.category === 'Infrastructure' && !locationText.trim()) { setError('Search for a place or enter a landmark and locality.'); return; }
        const needsLocationReviewChoice = form.category === 'Infrastructure'
            || (form.category === 'Scam' && form.scamChannel === 'in_person' && locationText);
        if (needsLocationReviewChoice && !form.pinConfirmed && !form.locationNeedsReview) { setError('Confirm the map pin or choose to submit the written location for review.'); return; }
        if (form.lat != null && !form.pinConfirmed) { setError('Confirm the map pin or remove it before submitting.'); return; }
        if (form.category === 'Corruption' && form.pinConfirmed && !locationText) { setError('Add a written office or landmark when submitting a map pin.'); return; }
        submitting.current = true;
        cancelLocationLookup();
        setLoading(true);
        try {
            const hasConfirmedPin = form.pinConfirmed && Number.isFinite(form.lat) && Number.isFinite(form.lng);
            const lat = hasConfirmedPin ? Number(form.lat) : null;
            const lng = hasConfirmedPin ? Number(form.lng) : null;
            if (hasConfirmedPin && !['Scam', 'Corruption'].includes(form.category)) {
                const key = JSON.stringify([form.category, lat, lng]);
                const matches = duplicateKey === key ? duplicates : await api.get('/complaints/duplicates', { params: { category: form.category, lat, lng } }).then(response => response.data).catch(() => null);
                if (matches?.matches.length && continuedKey !== key) {
                    setDuplicates(matches); setDuplicateKey(key);
                    setError('Review possible matches below, or choose Continue with a new report.');
                    return;
                }
            }
            // Send as FormData so multer can handle image files on the backend
            const formData = new FormData();
            formData.append('reportedReference', form.reportedReference);
            formData.append('title', form.title.trim());
            formData.append('description', form.description.trim());
            formData.append('category', form.category);
            if (locationText) formData.append('location', locationText);
            formData.append('locationNote', form.locationNote || '');
            formData.append('locationNeedsReview', String(!hasConfirmedPin && form.locationNeedsReview));
            formData.append('pinConfirmed', String(hasConfirmedPin));
            formData.append('city', form.city || '');
            formData.append('district', form.district || '');
            formData.append('state', form.state || '');
            formData.append('pincode', form.pincode || '');
            formData.append('isPublic', String(!['Scam', 'Corruption'].includes(form.category) && form.isPublic));
            if (form.category === 'Infrastructure') {
                formData.append('infrastructureSubtype', form.infrastructureSubtype);
                formData.append('assetReference', form.assetReference);
            }
            if (form.category === 'Public Service') {
                formData.append('serviceOffice', form.serviceOffice);
                formData.append('applicationDate', form.applicationDate);
                formData.append('serviceName', form.serviceName);
                formData.append('serviceChannel', form.serviceChannel);
                formData.append('applicationReference', form.applicationReference || '');
            }
            if (form.category === 'Scam') {
                formData.append('scamChannel', form.scamChannel);
                formData.append('approximateDate', form.approximateDate || '');
            }
            if (form.category === 'Corruption') {
                formData.append('departmentOrService', form.departmentOrService || '');
                formData.append('approximateDate', form.approximateDate || '');
            }
            if (lat !== null) formData.append('lat', String(lat));
            if (lng !== null) formData.append('lng', String(lng));
            // Append actual image files for multer
            images.forEach(img => { if (img.file) formData.append('images', img.file); });

            const { data } = await api.post('/complaints', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            setForm({ title: '', description: '', category: 'Infrastructure', ...emptyLocation, isPublic: false, infrastructureSubtype: '', assetReference: '', serviceName: '', serviceChannel: 'online', applicationReference: '', serviceOffice: '', applicationDate: '', reportedReference: '', scamChannel: 'online', approximateDate: '', departmentOrService: '' });
            setImages([]);
            resetLocationControls();
            setDuplicates(null); setContinuedKey(''); setDuplicateKey('');
            onSuccess(data);
            onClose();
        } catch (err) {
            console.error('Complaint error:', err.response?.data || err.message);
            setError(err.response?.data?.message || err.message || 'Failed to create complaint. Please try again.');
        } finally {
            submitting.current = false;
            setLoading(false);
        }
    };

    const inputStyle = (field) => ({
        background: focusedField === field ? 'rgba(16,185,129,0.04)' : 'rgba(255,255,255,0.04)',
        border: `1px solid ${focusedField === field ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.08)'}`,
        borderRadius: 14,
        padding: '11px 14px',
        width: '100%',
        outline: 'none',
        color: 'white',
        fontFamily: "'DM Sans',sans-serif",
        fontSize: 13,
        transition: 'all 0.2s ease',
        boxShadow: focusedField === field ? '0 0 0 3px rgba(16,185,129,0.08)' : 'none',
    });


    return (
        <AnimatePresence>
            <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
                style={{ fontFamily: "'Syne','DM Sans',sans-serif" }}>
                <style>{`@import url('https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=DM+Sans:wght@300;400;500&display=swap');`}</style>

                <div className="absolute inset-0" onClick={close} />

                <Motion.div
                    initial={{ scale: 0.94, opacity: 0, y: 16 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    exit={{ scale: 0.94, opacity: 0, y: 16 }}
                    transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                    role="dialog" aria-modal="true" aria-labelledby="complaint-heading"
                    className="relative flex max-h-[calc(100dvh-1rem)] w-full max-w-xl flex-col overflow-hidden rounded-3xl sm:max-h-[92dvh]"
                    style={{ background: 'rgba(10,16,30,0.97)', border: '1px solid rgba(255,255,255,0.1)', backdropFilter: 'blur(24px)' }}
                    onClick={e => e.stopPropagation()}>

                    {/* ── Header ── */}
                    <div className="flex shrink-0 justify-between items-center px-4 py-3 sm:px-7 sm:py-5"
                        style={{ background: 'rgba(10,16,30,0.97)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                        <div>
                            <div className="inline-flex items-center gap-2 text-xs text-emerald-400 font-medium mb-1">
                                <Motion.span animate={{ opacity: [1, 0.3, 1] }} transition={{ repeat: Infinity, duration: 1.8 }}
                                    className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
                                New Complaint
                            </div>
                            <h2 id="complaint-heading" className="text-xl font-extrabold text-white tracking-tight">File a Grievance</h2>
                        </div>
                        <Motion.button type="button" aria-label="Close complaint form" disabled={loading} whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={close}
                            className="w-8 h-8 rounded-xl flex items-center justify-center text-white/50 hover:text-white"
                            style={{ background: 'rgba(255,255,255,0.06)' }}>✕</Motion.button>
                    </div>

                    {/* ── Form ── */}
                    <form id="citizen-complaint-form" onSubmit={handleSubmit} className="min-h-0 space-y-5 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-5 sm:px-7">

                        {/* Title */}
                        <div>
                            <label htmlFor="complaint-title" className="block text-xs font-semibold text-white/35 uppercase tracking-widest mb-2.5"
                                style={{ fontFamily: "'DM Sans',sans-serif" }}>Title *</label>
                            <input id="complaint-title" type="text" required maxLength={160} value={form.title}
                                onChange={e => { setForm(f => ({ ...f, title: e.target.value })); setError(''); }}
                                onFocus={() => setFocusedField('title')} onBlur={() => setFocusedField(null)}
                                style={inputStyle('title')} placeholder="e.g. Broken street light on MG Road" />
                        </div>

                        {/* Category */}
                        <div>
                            <label className="block text-xs font-semibold text-white/35 uppercase tracking-widest mb-2.5"
                                style={{ fontFamily: "'DM Sans',sans-serif" }}>Category *</label>
                            <div className="grid grid-cols-2 gap-2">
                                {CATEGORIES.map(cat => (
                                    <Motion.button key={cat} type="button" whileTap={{ scale: 0.97 }}
                                        onClick={() => changeCategory(cat)}
                                        aria-pressed={form.category === cat}
                                        className="flex min-w-0 items-center gap-2 px-2.5 py-3 sm:px-4 rounded-2xl text-sm font-medium text-left transition-all duration-200"
                                        style={{
                                            background: form.category === cat ? 'rgba(16,185,129,0.1)' : 'rgba(255,255,255,0.04)',
                                            border: `1px solid ${form.category === cat ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.08)'}`,
                                            color: form.category === cat ? '#10b981' : 'rgba(255,255,255,0.55)',
                                            fontFamily: "'DM Sans',sans-serif",
                                        }}>
                                        <span className="text-base">{CATEGORY_ICONS[cat]}</span> {cat}
                                        {form.category === cat && <span className="ml-auto text-[10px]">✓</span>}
                                    </Motion.button>
                                ))}
                            </div>
                        </div>

                        {/* Description */}
                        <div>
                            <label htmlFor="complaint-description" className="block text-xs font-semibold text-white/35 uppercase tracking-widest mb-2.5"
                                style={{ fontFamily: "'DM Sans',sans-serif" }}>{form.category === 'Corruption' ? 'What happened? *' : 'Description *'}</label>
                            <textarea id="complaint-description" required maxLength={10000} value={form.description}
                                onChange={e => { setForm(f => ({ ...f, description: e.target.value })); setError(''); }}
                                onFocus={() => setFocusedField('desc')} onBlur={() => setFocusedField(null)}
                                style={{ ...inputStyle('desc'), height: 100, resize: 'vertical' }}
                                placeholder="Describe the issue in detail..." />
                            <p className="text-[10px] text-white/20 mt-1 text-right"
                                style={{ fontFamily: "'DM Sans',sans-serif" }}>{form.description.length} chars</p>
                        </div>

                        {form.category === 'Scam' && <p>For financial cyber fraud, call <a href="tel:1930">1930</a> immediately or report on the <a href="https://cybercrime.gov.in/" target="_blank" rel="noreferrer" className="underline">National Cyber Crime Reporting Portal</a>. You can also continue your private CivicConnect case.</p>}
                        {form.category === 'Corruption' && <p>For a Telangana bribery allegation, the ACB helpline is <a href="tel:1064">1064</a>. CivicConnect records a confidential internal review.</p>}
                        {form.category === 'Infrastructure' && form.infrastructureSubtype === 'Streetlight' && <p>For exposed wiring or immediate danger, keep clear and contact local emergency services. Routine repairs can continue here.</p>}
                        {form.category === 'Infrastructure' && <div>
                            <label htmlFor="complaint-subtype" className="block text-xs font-semibold text-white/35 uppercase tracking-widest mb-2">Issue subtype</label>
                            <select id="complaint-subtype" value={form.infrastructureSubtype} onChange={event => setForm(previous => ({ ...previous, infrastructureSubtype: event.target.value }))} style={inputStyle('subtype')} required>
                                <option value="">Choose subtype</option>{['Streetlight', 'Road', 'Water supply', 'Drainage', 'Waste', 'Other'].map(value => <option key={value} value={value}>{value}</option>)}
                            </select>
                        </div>}
                        {isHyderabadSelected && form.category === 'Infrastructure' && form.infrastructureSubtype === 'Streetlight' && <section aria-label="Hyderabad streetlight guidance" className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs text-white/65 space-y-1.5" aria-live="polite">
                            <p className="font-semibold text-white/80">Hyderabad streetlight guidance</p>
                            {!currentPilotPreview ? <p>Checking confirmed pilot coverage…</p>
                                : currentPilotPreview.status === 'eligible' ? <>
                                    <p>Confirmed pin is within {currentPilotPreview.coverageName} pilot coverage. CivicConnect does not submit reports to the official channel.</p>
                                    <a className="text-emerald-300 underline" href={currentPilotPreview.recommendationUrl} target="_blank" rel="noreferrer">Open My CURE to submit and track with the authority</a>
                                </>
                                    : <>
                                        <p>{currentPilotPreview.reason === 'confirmed_pin_required' ? 'Confirm a map pin to check pilot coverage.'
                                            : currentPilotPreview.reason === 'outside_verified_pilot_coverage' ? 'This pin is outside configured pilot coverage; the report needs manual routing review.'
                                                : currentPilotPreview.reason === 'city_pin_mismatch' || currentPilotPreview.reason === 'city_state_mismatch' ? 'The reported city and confirmed pin do not match the pilot area.'
                                                    : currentPilotPreview.reason === 'preview_unavailable' ? 'Pilot coverage could not be checked.'
                                                        : 'No staff-verified pilot boundary is configured for this location.'}</p>
                                    </>}
                        </section>}
                        {form.category === 'Public Service' && <div className="space-y-3">
                            <input type="text" value={form.serviceName} maxLength={160} onChange={event => setForm(previous => ({ ...previous, serviceName: event.target.value }))} style={inputStyle('serviceName')} placeholder="Service name (required)" aria-label="Public service name" required />
                            <select value={form.serviceChannel} onChange={event => changeLocationChannel('serviceChannel', event.target.value)} style={inputStyle('serviceChannel')} aria-label="Where did the service issue happen?">
                                <option value="online">Online</option><option value="office">At an office</option>
                            </select>
                            <label>Issuing office or mandal (if known)<input value={form.serviceOffice} maxLength={160} style={inputStyle('serviceOffice')} onChange={e => setForm(previous => ({ ...previous, serviceOffice: e.target.value }))} /></label>
                            <label>Application date (if known)<input type="date" value={form.applicationDate} style={inputStyle('applicationDate')} onChange={e => setForm(previous => ({ ...previous, applicationDate: e.target.value }))} /></label>
                            <input type="text" value={form.applicationReference} maxLength={120} onChange={event => setForm(previous => ({ ...previous, applicationReference: event.target.value }))} style={inputStyle('applicationReference')} placeholder="Application reference (optional)" aria-label="Application reference (optional)" />
                        </div>}
                        {form.category === 'Scam' && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <select value={form.scamChannel} onChange={event => changeLocationChannel('scamChannel', event.target.value)} style={inputStyle('scamChannel')} aria-label="How did the scam happen?">
                                <option value="online">Online</option><option value="phone">By phone</option><option value="in_person">In person</option>
                            </select>
                            <label className="text-xs text-white/50">Approximate date<input type="date" value={form.approximateDate} max={new Date().toISOString().slice(0, 10)} onChange={event => setForm(previous => ({ ...previous, approximateDate: event.target.value }))} style={inputStyle('approximateDate')} /></label>
                        </div>}
                        <ComplaintLocationFields
                            key={`${form.category}-${form.serviceChannel}-${form.scamChannel}`}
                            form={form} inputStyle={inputStyle} setFocusedField={setFocusedField}
                            locationQuery={locationQuery} updateLocationQuery={updateLocationQuery}
                            places={places} searchingPlaces={searchingPlaces} searchLocations={searchLocations}
                            selectPlace={place => setPin({ lat: place.lat, lng: place.lng }, place)}
                            detecting={detecting} detectLocation={detectLocation} locError={locError}
                            updateWrittenLocation={updateWrittenLocation}
                            updateAssetReference={assetReference => setForm(previous => ({ ...previous, assetReference }))}
                            pinPickerOpen={pinPickerOpen} setPinPickerOpen={setPinPickerOpen}
                            coordinateDraft={coordinateDraft} editCoordinates={editCoordinates}
                            setPin={setPin} confirmPin={confirmPin} clearPin={clearPin}
                        />
                        <label className="block text-sm text-white/75">External complaint reference (optional, unverified)<input maxLength={160} style={inputStyle('reportedReference')} value={form.reportedReference} onChange={e => setForm(previous => ({ ...previous, reportedReference: e.target.value }))} /></label>
                        {form.category === 'Corruption' && <div className="space-y-3">
                            <input type="text" value={form.departmentOrService} maxLength={160} onChange={event => setForm(previous => ({ ...previous, departmentOrService: event.target.value }))} style={inputStyle('departmentOrService')} placeholder="Department or service involved (optional)" aria-label="Department or service involved" />
                            <label className="block text-xs text-white/50">Approximate date<input type="date" value={form.approximateDate} max={new Date().toISOString().slice(0, 10)} onChange={event => setForm(previous => ({ ...previous, approximateDate: event.target.value }))} style={inputStyle('approximateDate')} /></label>
                        </div>}
                        {currentDuplicateKey && !['Scam', 'Corruption'].includes(form.category) && <DuplicateSuggestions result={currentDuplicateKey === duplicateKey ? duplicates : null} loading={checkingDuplicates} error={duplicateError} continued={continuedKey === currentDuplicateKey} onContinue={() => { setContinuedKey(duplicateKey); setError(''); }} />}
                        {/* Image Upload */}
                        {['Scam', 'Corruption'].includes(form.category) ? <p className="text-sm text-amber-200/80">Photo attachments are disabled for Scam and Corruption reports until authenticated evidence delivery is available. Your written report can still be submitted privately.</p> : <div>
                            <label className="block text-xs font-semibold text-white/35 uppercase tracking-widest mb-2.5"
                                style={{ fontFamily: "'DM Sans',sans-serif" }}>
                                Attach Photos <span className="normal-case text-white/20">(max 2, optional)</span>
                            </label>
                            <div className="grid grid-cols-2 gap-3">
                                {images.map((img, i) => (
                                    <Motion.div key={i} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                                        className="relative rounded-2xl overflow-hidden aspect-video"
                                        style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
                                        <img src={img.preview} alt="preview" className="w-full h-full object-cover" />
                                        <Motion.button type="button" whileHover={{ scale: 1.1 }} onClick={() => setImages(p => p.filter((_, j) => j !== i))}
                                            className="absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold text-white"
                                            style={{ background: '#ef4444' }}>✕</Motion.button>
                                        <div className="absolute bottom-0 left-0 right-0 py-1.5 text-center text-[10px] text-white/60"
                                            style={{ background: 'rgba(0,0,0,0.5)', fontFamily: "'DM Sans',sans-serif" }}>Photo {i + 1}</div>
                                    </Motion.div>
                                ))}
                                {images.length < 2 && (
                                    <label className="flex flex-col items-center justify-center aspect-video rounded-2xl cursor-pointer transition-all hover:border-emerald-500/50 hover:bg-emerald-500/5"
                                        style={{ border: '2px dashed rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.02)' }}>
                                        <span className="text-2xl mb-2">📸</span>
                                        <span className="text-xs text-white/35" style={{ fontFamily: "'DM Sans',sans-serif" }}>Click to upload</span>
                                        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={capabilities?.uploads === false} multiple onChange={handleImageUpload} className="hidden" />
                                    </label>
                                )}
                            </div>
                        </div>}

                        {(capabilities?.uploads === false || capabilities?.email === false) && <p className="text-sm text-white/60">{capabilities?.uploads === false && !['Scam', 'Corruption'].includes(form.category) && 'Image uploads are unavailable. You can submit without photos. '} {capabilities?.email === false && 'Email notifications are disabled. Check your dashboard for updates.'}</p>}
                        {['Scam', 'Corruption'].includes(form.category) ? <p className="text-xs text-white/55">This report stays private and is excluded from public feeds, public maps, tracking results, counts, and nearby suggestions.</p> : <label className="flex items-start gap-2 text-sm text-white/70">
                            <input type="checkbox" checked={form.isPublic}
                                onChange={event => setForm({ ...form, isPublic: event.target.checked })}
                                className="mt-1 accent-emerald-500" />
                            <span>Share on the public feed. Your name, complaint details, location, and photos will be visible.</span>
                        </label>}

                    </form>
                    <div className="shrink-0 space-y-2 border-t border-white/10 px-4 py-3 sm:px-7">
                        {error && <p role="alert" className="max-h-24 overflow-auto break-words rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
                        <div className="flex gap-3">
                            <Motion.button type="button" disabled={loading} whileTap={{ scale: 0.97 }} onClick={close}
                                className="flex-1 py-3.5 rounded-2xl text-sm font-semibold text-white/60 hover:text-white transition-colors"
                                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)', fontFamily: "'DM Sans',sans-serif" }}>
                                Cancel
                            </Motion.button>
                            <Motion.button type="submit" form="citizen-complaint-form" disabled={loading} whileTap={{ scale: 0.97 }}
                                className="flex-[2] py-3.5 rounded-2xl text-sm font-bold relative overflow-hidden group disabled:opacity-60 disabled:cursor-not-allowed">
                                <span className="absolute inset-0 bg-gradient-to-r from-emerald-500 to-blue-600" />
                                <span className="absolute inset-0 bg-gradient-to-r from-blue-600 to-purple-600 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                                <span className="relative z-10 flex items-center justify-center gap-2 text-white">
                                    {loading ? (
                                        <><Motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }}
                                            className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full inline-block" />
                                            Submitting…</>
                                    ) : <>Submit Complaint →</>}
                                </span>
                            </Motion.button>
                        </div>
                    </div>
                </Motion.div>
            </div>
        </AnimatePresence>
    );
}
