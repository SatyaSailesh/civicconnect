const { coordinates } = require('./complaintLocation');

const DEFAULT_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';

function localityFrom(address = {}) {
    return address.suburb || address.neighbourhood || address.city_district || address.city
        || address.town || address.village || address.county || '';
}

async function searchPlaces(query, { fetchImpl = global.fetch, endpoint = process.env.GEOCODING_SEARCH_URL || DEFAULT_SEARCH_URL } = {}) {
    if (typeof query !== 'string' || query.trim().length < 3 || query.trim().length > 200) {
        throw Object.assign(new Error('Enter at least 3 characters (up to 200) to search.'), { status: 400 });
    }
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
        q: query.trim(), format: 'jsonv2', addressdetails: '1', limit: '5', countrycodes: 'in',
    }).toString();
    let response;
    try {
        response = await fetchImpl(url, {
            headers: { Accept: 'application/json', 'User-Agent': 'CivicConnect/1.0 location search' },
            signal: AbortSignal.timeout(6000),
        });
    } catch {
        throw Object.assign(new Error('Place search is temporarily unavailable. Enter a landmark and locality for review.'), { status: 503 });
    }
    if (!response.ok) {
        throw Object.assign(new Error(response.status === 429
            ? 'Place search is busy. Enter a landmark and locality for review.'
            : 'Place search is temporarily unavailable. Enter a landmark and locality for review.'), { status: 503 });
    }
    const results = await response.json();
    if (!Array.isArray(results)) throw Object.assign(new Error('Place search returned an invalid response.'), { status: 503 });
    return results.slice(0, 5).flatMap(place => {
        try {
            const point = coordinates(place.lat, place.lon);
            if (point.lat === null) return [];
            const address = place.address || {};
            return [{
                placeId: String(place.place_id || ''),
                displayName: String(place.display_name || '').slice(0, 1000),
                locality: localityFrom(address),
                city: address.city || address.town || address.village || '',
                district: address.state_district || address.county || '',
                state: address.state || '',
                pincode: address.postcode || '',
                lat: point.lat,
                lng: point.lng,
            }];
        } catch { return []; }
    });
}

module.exports = { searchPlaces, localityFrom };
