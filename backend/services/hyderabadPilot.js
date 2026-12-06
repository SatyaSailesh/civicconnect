const MY_CURE_URL = 'https://play.google.com/store/apps/details?id=cgg.gov.ghmc';

function configuredCoverage(value = process.env.HYDERABAD_PILOT_COVERAGE_JSON) {
    try {
        const parsed = typeof value === 'string' ? JSON.parse(value || '[]') : value;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(area => area && area.verified === true
            && area.city === 'Hyderabad' && area.state === 'Telangana'
            && typeof area.name === 'string' && area.name.trim()
            && typeof area.sourceUrl === 'string' && /^https:\/\//i.test(area.sourceUrl)
            && Array.isArray(area.polygon) && area.polygon.length >= 4
            && area.polygon.every(point => Array.isArray(point) && point.length === 2
                && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1]))
                && Number(point[0]) >= -180 && Number(point[0]) <= 180
                && Number(point[1]) >= -90 && Number(point[1]) <= 90));
    } catch {
        return [];
    }
}

function containsPoint([longitude, latitude], polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i].map(Number);
        const [xj, yj] = polygon[j].map(Number);
        const crosses = (yi > latitude) !== (yj > latitude)
            && longitude < ((xj - xi) * (latitude - yi)) / (yj - yi) + xi;
        if (crosses) inside = !inside;
    }
    return inside;
}

function classifyHyderabadPilot(input = {}, coverage = configuredCoverage()) {
    if (input.category !== 'Infrastructure') return null;
    const cityIsHyderabad = String(input.city || '').trim().toLowerCase() === 'hyderabad';
    const selectedHyderabad = cityIsHyderabad && String(input.state || '').trim().toLowerCase() === 'telangana';
    const isStreetlight = input.category === 'Infrastructure' && input.subtype === 'Streetlight';
    const hasConfirmedPin = input.pinConfirmed === true && input.lat != null && input.lng != null
        && input.lat !== '' && input.lng !== ''
        && Number.isFinite(Number(input.lat)) && Number.isFinite(Number(input.lng))
        && Number(input.lat) >= -90 && Number(input.lat) <= 90
        && Number(input.lng) >= -180 && Number(input.lng) <= 180;
    const point = hasConfirmedPin ? [Number(input.lng), Number(input.lat)] : null;
    const matchingArea = point && coverage.find(area => containsPoint(point, area.polygon));

    if (!cityIsHyderabad && !matchingArea) return null;

    let reason;
    if (!isStreetlight) reason = 'unsupported_issue_subtype';
    else if (cityIsHyderabad && !selectedHyderabad) reason = 'city_state_mismatch';
    else if (!hasConfirmedPin) reason = 'confirmed_pin_required';
    else if (!selectedHyderabad) reason = 'city_pin_mismatch';
    else if (!matchingArea) reason = coverage.length ? 'outside_verified_pilot_coverage' : 'verified_pilot_coverage_not_configured';

    if (reason) {
        return {
            status: 'review',
            reason,
            recommendationUrl: null,
            coverageName: matchingArea?.name || '',
            escalationPolicy: 'disabled_until_authority_confirms_path',
        };
    }

    return {
        status: 'eligible',
        reason: '',
        recommendationUrl: MY_CURE_URL,
        coverageName: matchingArea.name,
        escalationPolicy: 'disabled_until_authority_confirms_path',
    };
}

function isHyderabadPilotCandidate(input = {}, coverage = configuredCoverage()) {
    if (input.category !== 'Infrastructure') return false;
    if (String(input.city || '').trim().toLowerCase() === 'hyderabad') return true;
    const hasConfirmedPin = input.pinConfirmed === true && input.lat != null && input.lng != null
        && input.lat !== '' && input.lng !== ''
        && Number.isFinite(Number(input.lat)) && Number.isFinite(Number(input.lng));
    return hasConfirmedPin && coverage.some(area => containsPoint([Number(input.lng), Number(input.lat)], area.polygon));
}

module.exports = { MY_CURE_URL, configuredCoverage, containsPoint, classifyHyderabadPilot, isHyderabadPilotCandidate };
