const crypto = require('node:crypto');
const { SENSITIVE_CATEGORIES } = require('./complaintAccess');

const capabilities = ['dispatch', 'work', 'review', 'restricted', 'expense'];
const stages = ['departmentAcceptance', 'staffAcceptance', 'approval', 'resolution'];

const stateLabels = {
    routing_review: 'Routing review', department_offered: 'Awaiting department acceptance', unassigned: 'Awaiting staff assignment',
    staff_offered: 'Awaiting staff acceptance', active: 'Work in progress', blocked: 'Blocked',
    review: 'Awaiting completion review', citizen_review: 'Awaiting citizen confirmation', closed: 'Closed',
};

function summarize(complaint) {
    const f = complaint.workflow;
    complaint.workflowSummary = { state: f.state, label: stateLabels[f.state],
        department: f.owner?.label || '', pendingDepartment: f.offer?.policy.label || '',
        demo: Boolean(f.owner?.demo || f.offer?.policy.demo), citizenUpdate: f.citizenUpdate || '',
        referenceStatus: complaint.reportedReference || f.officialReceipt ? 'unverified' : 'none',
        needsInformation: f.needsInformation || '', officialReceiptVerified: false, noticeAt: f.noticeAt || null };
}

function routingReviewClock(demo) {
    return deadline({ version: 'routing-review-v1', demo, deadlines: { routingReview: demo ? 30 : 1440 }, escalationRecipient: 'admin' }, 'routingReview');
}

function reviewReason(complaint) {
    if (complaint.routingReviewReason) return complaint.routingReviewReason;
    if (SENSITIVE_CATEGORIES.includes(complaint.category)) return 'Restricted routing review: verify jurisdiction and the authorized confidential recipient.';
    if (complaint.pilotRouting) return complaint.pilotRouting.reason
        ? 'Pilot location requires review: ' + complaint.pilotRouting.reason.replaceAll('_', ' ') + '.'
        : 'Pilot coverage identified. Verify the asset owner before offering the case.';
    if (complaint.locationNeedsReview) return 'Verify the written location and asset owner.';
    if (complaint.routingSource === 'verified') return 'A routing candidate exists. Verify the asset and participating department before enrollment.';
    if (complaint.category === 'Public Service') return 'Verify the service, application and responsible office.';
    return 'No unique verified ownership policy covers this case. Check jurisdiction and asset ownership.';
}

function policies() {
    try {
        const rows = JSON.parse(process.env.DEPARTMENT_WORKFLOW_JSON || '[]');
        if (!Array.isArray(rows)) return [];
        const valid = rows.filter(row => row && typeof row.id === 'string' && /^[a-z0-9-]+$/.test(row.id)
            && typeof row.label === 'string' && row.label.trim() && typeof row.version === 'string' && row.version.trim()
            && Array.isArray(row.categories) && row.categories.length && row.categories.every(category =>
                ['Infrastructure', 'Public Service', ...SENSITIVE_CATEGORIES].includes(category))
            && (!row.escalationRecipient || ['dispatch', 'review'].includes(row.escalationRecipient))
            && (!row.deadlines || stages.every(stage => row.deadlines[stage] == null ||
                (Number.isInteger(row.deadlines[stage]) && row.deadlines[stage] > 0 && row.deadlines[stage] <= 525600))));
        return valid.filter(row => valid.filter(candidate => candidate.id === row.id).length === 1);
    } catch {
        return [];
    }
}

function can(user, department, capability, category) {
    if (user.role === 'admin') return true;
    if (user.role !== 'department_staff' || !department) return false;
    return (user.memberships || []).some(membership => membership.department === department
        && membership.capabilities.includes(capability)
        && (!SENSITIVE_CATEGORIES.includes(category) || membership.capabilities.includes('restricted')));
}

function newOffer(policy) {
    const snapshot = { id: policy.id, label: policy.label, version: policy.version, demo: policy.demo === true,
        deadlines: policy.deadlines || {}, escalationRecipient: policy.escalationRecipient || '' };
    if (policy.assetReference) snapshot.asset = { reference: policy.assetReference, point: policy.assetPoint,
        subtype: policy.subtype, jurisdiction: policy.jurisdiction, source: policy.ownershipSource, validUntil: policy.validUntil };
    return { policy: snapshot, deadline: deadline(snapshot, 'departmentAcceptance') };
}

function deadline(policy, stage) {
    const minutes = policy.deadlines[stage];
    if (!minutes) return null;
    const startedAt = new Date();
    return { id: crypto.randomUUID(), startedAt, dueAt: new Date(startedAt.getTime() + minutes * 60000),
        trigger: stage, origin: policy.demo ? 'synthetic-demo' : 'internal', policyVersion: policy.version,
        recipient: policy.escalationRecipient || 'admin', configurationIssue: policy.escalationRecipient ? undefined : 'Configure a department escalation recipient.' };

}

function routingDecision(submission, route, demo = false) {
    if (submission.category !== 'Infrastructure') return {};
    if (submission.locationNeedsReview || !submission.pinConfirmed)
        return { reason: 'Confirm the reported location and verify the asset owner.' };
    if (route.conflicting)
        return { reason: 'Conflicting jurisdiction mappings require administrator review.' };
    if (!demo && route.routingSource !== 'verified')
        return { reason: 'No supported jurisdiction mapping covers this location. Verify jurisdiction and asset ownership.' };

    const inScope = policies().filter(policy => Boolean(policy.demo) === demo &&
        policy.categories.includes(submission.category) && policy.subtype === submission.categoryDetails?.subtype &&
        (demo ? policy.city === submission.city && policy.state === submission.state :
            policy.verified === true && policy.routeDepartment === route.assignedDepartment && policy.jurisdiction === route.jurisdiction));
    const matching = inScope.filter(policy => {
        const asset = policy.assetPoint;
        return policy.assetReference && policy.assetReference === submission.categoryDetails?.assetReference &&
            Array.isArray(asset) && asset.length === 2 && asset.every(Number.isFinite) &&
            Math.abs(asset[0] - submission.lng) <= 0.0001 && Math.abs(asset[1] - submission.lat) <= 0.0001;
    });
    if (matching.length > 1) return { reason: 'Conflicting asset ownership rules match this report.' };
    if (!matching.length) return { reason: 'No trusted asset owner matches the reported reference and location.' };
    const policy = matching[0];
    if (!demo && (!/^https:\/\//.test(policy.ownershipSource || '') || !(Date.parse(policy.validUntil) > Date.now())))
        return { reason: 'Asset ownership evidence is missing or stale. Verify current ownership and jurisdiction.' };
    return { offer: newOffer(policy) };
}

function offeredWorkflow(offer) {
    return { state: 'department_offered', offer, clocks: { departmentAcceptance: offer.deadline }, events: [] };
}

module.exports = { routingReviewClock, summarize, reviewReason, capabilities, policies, can, newOffer, deadline, routingDecision, offeredWorkflow };
