export const adminQueues = ['Routing review', 'Awaiting department acceptance', 'Unassigned', 'Awaiting staff acceptance', 'Overdue', 'Awaiting review'];
export const staffQueues = ['Awaiting acceptance', 'Active', 'Blocked', 'Overdue', 'Awaiting review'];
export const isOpen = item => ['Pending', 'In Progress'].includes(item.status);
export const isRestricted = item => ['Scam', 'Corruption'].includes(item.category);
export const stage = item => item.state === 'routing_review' && item.offer && !item.owner ? 'Awaiting department acceptance'
    : (item.reviewReason ? 'Routing review' : item.summary?.label) || (item.offer ? 'Awaiting department acceptance' : 'Outside department workflow');
export const clockNames = { routingReview: 'Administrator routing review', departmentAcceptance: 'Department acceptance', staffAcceptance: 'Staff acceptance', resolution: 'Resolution', approval: 'Completion review' };
export function deadlines(item) {
    if (!isOpen(item)) return [];
    return Object.entries(item.clocks || {}).filter(([, clock]) => clock?.dueAt)
        .sort((a, b) => Date.parse(a[1].dueAt) - Date.parse(b[1].dueAt));
}
export function inQueue(item, queue) {
    if (!queue) return true;
    if (!isOpen(item)) return false;
    switch (queue) {
        case 'Awaiting department acceptance': return Boolean(item.offer);
        case 'Routing review': return !item.owner && !item.offer;
        case 'Unassigned': return Boolean(item.owner && !item.assignee && item.state === 'unassigned');
        case 'Awaiting staff acceptance': return item.state === 'staff_offered';
        case 'Awaiting acceptance': return (item.rights.work && item.state === 'staff_offered') || Boolean(item.offer && item.rights.acceptDepartment);
        case 'Active': return item.state === 'active';
        case 'Blocked': return item.state === 'blocked';
        case 'Awaiting review': return item.state === 'review';
        case 'Overdue': return deadlines(item).some(([, clock]) => Date.parse(clock.dueAt) < Date.now());
        default: return false;
    }
}
export function nextStep(item) {
    if (['Rejected', 'Withdrawn'].includes(item.status)) return 'No further department action.';
    if (item.state === 'citizen_review') return 'Citizen to confirm the outcome.';
    if (!isOpen(item)) return 'No further department action.';
    if (item.offer) return (item.offer.policy.label + ' to accept ownership.');
    if (item.estimate?.decision === 'pending') return 'Independent approver to review the expense.';
    return ({
        unassigned: 'Dispatcher to assign a staff member.',
        staff_offered: 'Assigned staff member to accept.',
        active: item.feedback ? 'Staff to address the review feedback.' : 'Assigned staff to record progress.',
        blocked: 'Staff to resolve the blocker and update progress.',
        review: 'Independent reviewer to check completion.',
    })[item.state] || 'Administrator to review department routing.';
}
export function locationSummary(item) {
    return item.category === 'Infrastructure' ? item.location?.split(',').slice(0, 2).join(',').trim() : item.categoryDetails?.serviceName;
}
export const formatDate = value => new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
