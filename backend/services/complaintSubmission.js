const { coordinates } = require('./complaintLocation');

const CATEGORIES = ['Infrastructure', 'Public Service', 'Scam', 'Corruption'];
const SENSITIVE_CATEGORIES = ['Scam', 'Corruption'];
const INFRASTRUCTURE_TYPES = ['Streetlight', 'Road', 'Water supply', 'Drainage', 'Waste', 'Other'];
const SERVICE_CHANNELS = ['online', 'office'];
const SCAM_CHANNELS = ['online', 'phone', 'in_person'];

function text(value, field, { required = false, max = 500 } = {}) {
    if (value == null || value === '') {
        if (required) throw Object.assign(new Error(`${field} is required.`), { status: 400 });
        return '';
    }
    if (typeof value !== 'string' || value.trim().length > max) {
        throw Object.assign(new Error(`${field} must be text with at most ${max} characters.`), { status: 400 });
    }
    const result = value.trim();
    if (required && !result) throw Object.assign(new Error(`${field} is required.`), { status: 400 });
    return result;
}

function oneOf(value, field, options, required = true) {
    const result = text(value, field, { required, max: 80 });
    if (result && !options.includes(result)) {
        throw Object.assign(new Error(`Choose a valid ${field.toLowerCase()}.`), { status: 400 });
    }
    return result;
}

function validateComplaintSubmission(body = {}) {
    const { title, description, category } = body;
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 160
        || typeof description !== 'string' || !description.trim() || description.trim().length > 10000) {
        throw Object.assign(new Error('A title and description are required.'), { status: 400 });
    }
    if (!CATEGORIES.includes(category)) {
        throw Object.assign(new Error('Choose a valid complaint category.'), { status: 400 });
    }

    const location = text(body.location, 'Location', { max: 1000 });
    const locationNote = text(body.locationNote, 'Landmark directions', { max: 1000 });
    const point = coordinates(body.lat, body.lng);
    const hasPin = point.lat !== null;
    const pinConfirmed = body.pinConfirmed === true || body.pinConfirmed === 'true';
    const locationNeedsReview = body.locationNeedsReview === true || body.locationNeedsReview === 'true';
    if (hasPin && !pinConfirmed) {
        throw Object.assign(new Error('Confirm the map pin before submitting.'), { status: 400 });
    }

    const city = text(body.city, 'City', { max: 100 });
    const district = text(body.district, 'District', { max: 100 });
    const state = text(body.state, 'State', { max: 100 });
    const pincode = text(body.pincode, 'Pincode', { max: 20 });
    const details = {};

    if (category === 'Infrastructure') {
        const assetReference = text(body.assetReference, 'Asset reference', { max: 120 });
        if (assetReference) details.assetReference = assetReference;
        details.subtype = oneOf(body.infrastructureSubtype, 'Infrastructure subtype', INFRASTRUCTURE_TYPES);
        if (!location) throw Object.assign(new Error('Add a place or written landmark and locality.'), { status: 400 });
        if (!hasPin && !locationNeedsReview) {
            throw Object.assign(new Error('Confirm a map pin or choose to submit the written location for review.'), { status: 400 });
        }
    } else if (category === 'Public Service') {
        if (body.applicationDate) details.applicationDate = parseApproximateDate(body.applicationDate);
        if (body.serviceOffice) details.serviceOffice = text(body.serviceOffice, 'Issuing office or mandal', { max: 160 });
        details.serviceName = text(body.serviceName, 'Service name', { required: true, max: 160 });
        details.channel = oneOf(body.serviceChannel, 'Service channel', SERVICE_CHANNELS);
        details.applicationReference = text(body.applicationReference, 'Application reference', { max: 120 });
        if (details.channel === 'online' && (location || hasPin || locationNote || city || district || state || pincode)) {
            throw Object.assign(new Error('Location details are only collected for office-based public service reports.'), { status: 400 });
        }
    } else if (category === 'Scam') {
        details.channel = oneOf(body.scamChannel, 'Scam channel', SCAM_CHANNELS);
        details.approximateDate = parseApproximateDate(body.approximateDate);
        if (details.channel === 'in_person' && !hasPin && !locationNeedsReview && location) {
            throw Object.assign(new Error('Confirm the in-person location pin or submit the written location for review.'), { status: 400 });
        }
        if (details.channel !== 'in_person' && (location || hasPin || locationNote || city || district || state || pincode)) {
            throw Object.assign(new Error('Location details are only collected for in-person scam reports.'), { status: 400 });
        }
    } else {
        details.departmentOrService = text(body.departmentOrService, 'Department or service', { max: 160 });
        details.approximateDate = parseApproximateDate(body.approximateDate);
        if (hasPin && !location) throw Object.assign(new Error('Add a written office or landmark when submitting a map pin.'), { status: 400 });
    }

    if (!hasPin && !location && category === 'Infrastructure') {
        throw Object.assign(new Error('Add a written location.'), { status: 400 });
    }

    return {
        reportedReference: text(body.reportedReference, 'External reference', { max: 160 }),
        title: title.trim(), description: description.trim(), category,
        location, locationNote, locationNeedsReview: !hasPin && locationNeedsReview,
        city, district, state, pincode, lat: point.lat, lng: point.lng,
        pinConfirmed: hasPin && pinConfirmed,
        categoryDetails: details,
        isPublic: !SENSITIVE_CATEGORIES.includes(category)
            && (body.isPublic === true || body.isPublic === 'true'),
    };
}

function parseApproximateDate(value) {
    if (value == null || value === '') return '';
    const result = text(value, 'Approximate date', { max: 10 });
    const parsed = new Date(`${result}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== result) {
        throw Object.assign(new Error('Enter a valid approximate date.'), { status: 400 });
    }
    if (result > new Date().toISOString().slice(0, 10)) {
        throw Object.assign(new Error('Approximate date cannot be in the future.'), { status: 400 });
    }
    return result;
}

module.exports = { CATEGORIES, SENSITIVE_CATEGORIES, validateComplaintSubmission };
