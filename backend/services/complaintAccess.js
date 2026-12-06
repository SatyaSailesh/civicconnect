const SENSITIVE_CATEGORIES = ['Scam', 'Corruption'];
const PUBLIC_CATEGORIES = ['Infrastructure', 'Public Service'];
const PUBLIC_FIELDS = 'complaintId title description category location locationNote locationNeedsReview city district state lat lng status priority escalationLevel adminFeedback images rating ratingComment isPublic createdAt user assignedDepartment jurisdiction routingStatus routingSource withdrawnAt';
const visibleTo = user => user.role === 'admin' ? {} : {
    $or: [
        { user: user.id },
        { isPublic: true, category: { $in: PUBLIC_CATEGORIES } },
    ],
};
function areaQuery(query = {}) {
    const result = {};
    for (const key of ['city', 'state']) {
        if (typeof query[key] === 'string' && query[key].trim()) {
            const value = query[key].trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            result[key] = new RegExp(`^${value}$`, 'i');
        }
    }
    return result;
}
function publicQuery(query = {}) { return { isPublic: true, category: { $in: PUBLIC_CATEGORIES }, ...areaQuery(query) }; }
module.exports = { PUBLIC_FIELDS, PUBLIC_CATEGORIES, SENSITIVE_CATEGORIES, visibleTo, areaQuery, publicQuery };
