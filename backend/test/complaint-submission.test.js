const assert = require('node:assert/strict');
const { test } = require('node:test');
const { validateComplaintSubmission } = require('../services/complaintSubmission');
const { searchPlaces } = require('../services/geocoding');
const { classifyHyderabadPilot } = require('../services/hyderabadPilot');

const base = { title: 'Report', description: 'Details of the issue.' };

test('infrastructure requires subtype and either a confirmed pin or explicit location review', () => {
    const written = { ...base, category: 'Infrastructure', location: 'College gate, Ward 4', city: 'Sample City', infrastructureSubtype: 'Streetlight', locationNeedsReview: 'true' };
    assert.equal(validateComplaintSubmission(written).locationNeedsReview, true);
    assert.throws(() => validateComplaintSubmission({ ...written, infrastructureSubtype: '' }), /subtype is required/i);
    assert.throws(() => validateComplaintSubmission({ ...written, locationNeedsReview: 'false' }), /Confirm a map pin/i);
    assert.throws(() => validateComplaintSubmission({ ...written, lat: '17.4' }), /both valid latitude and longitude/i);
    assert.throws(() => validateComplaintSubmission({ ...written, lat: '17.4', lng: '78.4' }), /Confirm the map pin/i);
    assert.deepEqual(
        [validateComplaintSubmission({ ...written, lat: '17.4', lng: '78.4', pinConfirmed: 'true' }).lat,
            validateComplaintSubmission({ ...written, lat: '17.4', lng: '78.4', pinConfirmed: 'true' }).lng],
        [17.4, 78.4],
    );
});

test('category-specific service, scam, and corruption details are validated and sensitive categories stay private', () => {
    const service = validateComplaintSubmission({ ...base, category: 'Public Service', serviceName: 'Water bill portal', serviceChannel: 'online' });
    assert.equal(service.location, '');
    assert.equal(service.categoryDetails.serviceName, 'Water bill portal');
    assert.throws(() => validateComplaintSubmission({ ...base, category: 'Public Service', serviceChannel: 'online', serviceName: 'Portal', location: 'Old office' }), /only collected for office/i);

    const phoneScam = validateComplaintSubmission({ ...base, category: 'Scam', scamChannel: 'phone', isPublic: 'true', approximateDate: '2025-02-20' });
    assert.equal(phoneScam.isPublic, false);
    assert.equal(phoneScam.categoryDetails.channel, 'phone');
    assert.throws(() => validateComplaintSubmission({ ...base, category: 'Scam', scamChannel: 'phone', location: 'Somewhere' }), /only collected for in-person/i);

    const corruption = validateComplaintSubmission({ ...base, category: 'Corruption', isPublic: 'true', departmentOrService: 'Public service office', location: 'Central office', locationNote: 'Counter 3', approximateDate: '2025-02-20' });
    assert.equal(corruption.isPublic, false);
    assert.equal(corruption.categoryDetails.departmentOrService, 'Public service office');
    assert.throws(() => validateComplaintSubmission({ ...base, category: 'Corruption', approximateDate: '2025-02-31' }), /valid approximate date/i);
});

test('place search returns distinct locality details and safely reports provider failure', async () => {
    const places = await searchPlaces('college gate', { fetchImpl: async url => {
        assert.equal(new URL(url).searchParams.get('limit'), '5');
        return { ok: true, json: async () => [
            { place_id: 1, display_name: 'North Gate, Sample City', lat: '17.4', lon: '78.4', address: { suburb: 'North Ward', city: 'Sample City', state: 'Telangana', postcode: '500001' } },
            { place_id: 2, display_name: 'South Gate, Sample City', lat: '17.5', lon: '78.5', address: { neighbourhood: 'South Ward', town: 'Sample City', state: 'Telangana' } },
        ] };
    } });
    assert.equal(places.length, 2);
    assert.equal(places[0].locality, 'North Ward');
    assert.equal(places[1].locality, 'South Ward');
    await assert.rejects(searchPlaces('street', { fetchImpl: async () => { throw new Error('offline'); } }), /temporarily unavailable/i);
});

test('Hyderabad pilot requires verified coverage, a streetlight subtype, Hyderabad city and confirmed pin', () => {
    const coverage = [{ name: 'Synthetic test coverage', city: 'Hyderabad', state: 'Telangana', verified: true,
        sourceUrl: 'https://example.test/synthetic-boundary',
        polygon: [[78.3, 17.3], [78.5, 17.3], [78.5, 17.5], [78.3, 17.5], [78.3, 17.3]] }];
    const eligible = { category: 'Infrastructure', subtype: 'Streetlight', city: 'Hyderabad', state: 'Telangana', lat: 17.4, lng: 78.4, pinConfirmed: true };
    assert.equal(classifyHyderabadPilot(eligible, coverage).status, 'eligible');
    assert.equal(classifyHyderabadPilot(eligible, []).reason, 'verified_pilot_coverage_not_configured');
    assert.equal(classifyHyderabadPilot({ ...eligible, pinConfirmed: false }, coverage).reason, 'confirmed_pin_required');
    assert.equal(classifyHyderabadPilot({ ...eligible, city: 'DemoCity' }, coverage).reason, 'city_pin_mismatch');
    assert.equal(classifyHyderabadPilot({ ...eligible, subtype: 'Road' }, coverage).reason, 'unsupported_issue_subtype');
    assert.equal(classifyHyderabadPilot({ ...eligible, city: 'DemoCity', lat: 10, lng: 10 }, coverage), null);
});
