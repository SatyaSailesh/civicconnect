import { useState } from 'react';
import LocationPicker from './LocationPicker';

const action = 'min-h-10 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-200 disabled:opacity-50';
const fieldLabel = 'block min-w-0 space-y-1 text-sm text-white/80';

function parseCoordinate(input, limit) {
    const text = input.trim();
    const number = Number(text);
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) && Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
}

export default function ComplaintLocationFields({
    form, inputStyle, setFocusedField, locationQuery, updateLocationQuery, places,
    searchingPlaces, searchLocations, selectPlace, detecting, detectLocation, locError,
    updateWrittenLocation, updateAssetReference, pinPickerOpen, setPinPickerOpen,
    coordinateDraft, editCoordinates, setPin, confirmPin, clearPin,
}) {
    const [coordinatesOpen, setCoordinatesOpen] = useState(false);
    const [validateCoordinates, setValidateCoordinates] = useState(false);
    const { category, infrastructureSubtype, lat, lng, pinConfirmed, locationNeedsReview } = form;
    const isInfrastructure = category === 'Infrastructure';
    const isInPersonScam = category === 'Scam' && form.scamChannel === 'in_person';
    const showLocation = isInfrastructure || category === 'Corruption' || isInPersonScam
        || (category === 'Public Service' && form.serviceChannel === 'office');
    if (!showLocation) return null;

    const hasPin = lat != null && lng != null;
    const draft = coordinateDraft || { lat: String(lat ?? ''), lng: String(lng ?? '') };
    const latitude = parseCoordinate(draft.lat, 90);
    const longitude = parseCoordinate(draft.lng, 180);
    const showCoordinateErrors = coordinateDraft !== null && validateCoordinates;

    const applyCoordinates = () => {
        if (latitude === null || longitude === null) {
            if (!coordinateDraft) editCoordinates(draft);
            setValidateCoordinates(true);
            return;
        }
        setValidateCoordinates(false);
        setPin({ lat: latitude, lng: longitude });
    };

    const coordinateInput = (field, label, value, limit) => {
        const invalid = showCoordinateErrors && value === null;
        return <div className="min-w-0">
            <label className={fieldLabel}>
                <span>{label}</span>
                <input type="text" inputMode="decimal" autoComplete="off" value={draft[field]} maxLength={32}
                    onChange={event => editCoordinates({ ...draft, [field]: event.target.value })}
                    onFocus={() => setFocusedField(field)} onBlur={() => setFocusedField(null)}
                    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); applyCoordinates(); } }}
                    aria-invalid={invalid || undefined} aria-describedby={invalid ? `complaint-${field}-error` : 'complaint-coordinate-help'}
                    style={inputStyle(field)} />
            </label>
            {invalid && <span id={`complaint-${field}-error`} role="alert" className="block text-xs text-red-300">Enter a number from −{limit} to {limit}.</span>}
        </div>;
    };

    return <section aria-labelledby="complaint-location-heading" className="min-w-0 space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-3 sm:p-4">
        <div>
            <h3 id="complaint-location-heading" className="text-base font-bold text-white">{isInfrastructure ? 'Issue location' : 'Location (optional)'}</h3>
            {isInfrastructure && <p className="mt-1 text-xs text-white/65">Add a written location, then confirm a map pin or send the written details for review.</p>}
        </div>

        <div className="space-y-2">
            <label htmlFor="complaint-place-search" className="block text-sm font-semibold text-white/85">Place or address search</label>
            <p id="complaint-place-help" className="text-xs text-white/65">Search for a street, address, or mapped landmark with its city. Enter directions and asset IDs in the fields below.</p>
            <div className="flex flex-wrap gap-2">
                <div className="min-w-0 flex-1">
                    <input id="complaint-place-search" type="search" value={locationQuery} maxLength={200} onChange={event => updateLocationQuery(event.target.value)}
                        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); searchLocations(); } }}
                        onFocus={() => setFocusedField('placeSearch')} onBlur={() => setFocusedField(null)}
                        style={inputStyle('placeSearch')} placeholder="Street or landmark, city" aria-describedby="complaint-place-help" />
                </div>
                <button type="button" onClick={searchLocations} disabled={searchingPlaces || locationQuery.trim().length < 3} className={action}>
                    {searchingPlaces ? 'Searching…' : 'Search places'}
                </button>
            </div>
            {places.length > 0 && <>
                <p className="text-xs text-white/65">Select a result to set a starting pin and fill blank address fields.</p>
                <div className="max-h-48 overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/10" role="listbox" aria-label="Matching places">
                    {places.map(place => <button type="button" role="option" aria-selected={false}
                        key={place.placeId || `${place.displayName}-${place.lat}`} onClick={() => selectPlace(place)}
                        className="w-full break-words px-3 py-2.5 text-left text-xs text-white/85 hover:bg-white/5">{place.displayName}</button>)}
                </div>
            </>}
            {locError && <p role="status" className="text-xs text-amber-300">{locError}</p>}
        </div>

        <div className="space-y-2 border-t border-white/10 pt-3">
            <label className="block space-y-1 text-sm font-semibold text-white/85">
                <span>Written location or landmark</span>
                <input type="text" value={form.exactAddress} maxLength={1000} onChange={event => updateWrittenLocation('exactAddress', event.target.value)}
                    onFocus={() => setFocusedField('place')} onBlur={() => setFocusedField(null)}
                    style={inputStyle('place')} placeholder="College gate, street, or landmark" />
            </label>
            <div className="grid grid-cols-2 gap-2">
                {[
                    ['city', 'City or locality', 100], ['district', 'District', 100],
                    ['state', 'State', 100], ['pincode', 'Pincode', 20],
                ].map(([field, label, limit]) => <label key={field} className={fieldLabel}>
                    <span>{label}</span>
                    <input type="text" value={form[field]} maxLength={limit} onChange={event => updateWrittenLocation(field, event.target.value)}
                        onFocus={() => setFocusedField(field)} onBlur={() => setFocusedField(null)} style={inputStyle(field)} />
                </label>)}
            </div>
            {(isInfrastructure || category === 'Corruption') && <label className={fieldLabel}>
                <span>Landmark directions (optional)</span>
                <textarea value={form.locationNote} maxLength={1000} onChange={event => updateWrittenLocation('locationNote', event.target.value)}
                    onFocus={() => setFocusedField('locationNote')} onBlur={() => setFocusedField(null)}
                    style={{ ...inputStyle('locationNote'), minHeight: 64, resize: 'vertical' }} placeholder="Example: second light left of the gate" />
            </label>}
            {isInfrastructure && infrastructureSubtype && <div className="space-y-1">
                <label className={fieldLabel}>
                    <span>{infrastructureSubtype === 'Streetlight' ? 'Pole or asset reference (optional)' : 'Asset reference (optional)'}</span>
                    <input value={form.assetReference} maxLength={120} style={inputStyle('assetReference')} aria-describedby="complaint-asset-help"
                        onFocus={() => setFocusedField('assetReference')} onBlur={() => setFocusedField(null)}
                        onChange={event => updateAssetReference(event.target.value)} />
                </label>
                <p id="complaint-asset-help" className="text-xs text-white/65">If you know the ID on the asset, enter it here. An unknown or missing ID may require routing review.</p>
            </div>}
        </div>

        <div className="space-y-2 border-t border-white/10 pt-3">
            <h4 className="text-sm font-semibold text-white/85">Map pin and coordinates</h4>
            <div className="flex flex-wrap gap-2">
                <button type="button" className={action} aria-expanded={pinPickerOpen} aria-controls={pinPickerOpen ? 'complaint-pin-map' : undefined} onClick={() => setPinPickerOpen(open => !open)}>
                    {pinPickerOpen ? 'Hide map' : hasPin ? 'Show map' : 'Place pin manually on the map'}
                </button>
                <button type="button" className={action} aria-expanded={coordinatesOpen} aria-controls={coordinatesOpen ? 'complaint-coordinate-fields' : undefined}
                    onClick={() => setCoordinatesOpen(open => !open)}>
                    {coordinatesOpen ? 'Hide coordinates' : 'Enter coordinates'}
                </button>
                <button type="button" onClick={detectLocation} disabled={detecting} className="min-h-10 px-1 text-sm text-emerald-300 underline disabled:opacity-50">
                    {detecting ? 'Getting current location…' : 'Use my current location'}
                </button>
            </div>
            {coordinatesOpen && <div id="complaint-coordinate-fields" className="space-y-2 rounded-xl border border-white/10 p-3">
                <p id="complaint-coordinate-help" className="text-xs text-white/65">Enter decimal degrees. Apply them to the map, then confirm the pin.</p>
                <div className="grid grid-cols-2 gap-2">{coordinateInput('lat', 'Latitude', latitude, 90)}{coordinateInput('lng', 'Longitude', longitude, 180)}</div>
                <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className={action} onClick={applyCoordinates}>Apply coordinates</button>
                    {coordinateDraft && <button type="button" className="min-h-10 px-1 text-sm text-white/70 underline" onClick={() => { editCoordinates(null); setValidateCoordinates(false); }}>Discard coordinate edits</button>}
                </div>
            </div>}
            {pinPickerOpen && <div id="complaint-pin-map"><LocationPicker lat={lat} lng={lng} onChange={setPin} /></div>}
            {hasPin && <p role="status" className={pinConfirmed ? 'break-words text-sm text-emerald-300' : 'break-words text-sm text-amber-300'}>
                {pinConfirmed ? 'Map pin confirmed.' : coordinateDraft ? 'Apply your coordinate edits before confirming.' : 'Pin selected. Check its position, then confirm.'} {lat.toFixed(6)}, {lng.toFixed(6)}
            </p>}
            {(pinPickerOpen || hasPin) && <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={action} disabled={!hasPin || pinConfirmed || Boolean(coordinateDraft)} onClick={confirmPin}>Confirm this pin</button>
                {hasPin && <button type="button" className="min-h-10 px-1 text-sm text-white/70 underline" onClick={() => clearPin()}>Remove pin</button>}
            </div>}
        </div>
        {(isInfrastructure || isInPersonScam) && !pinConfirmed && <label className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-white/75">
            <input type="checkbox" checked={locationNeedsReview} onChange={event => clearPin(event.target.checked)} className="mt-1 accent-emerald-500" />
            <span>Submit this written landmark and locality for location review if I cannot confirm a pin.</span>
        </label>}
    </section>;
}
