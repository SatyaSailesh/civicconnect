const Complaint = require('../models/Complaint');
const User = require('../models/User');
const { can } = require('../services/departmentWorkflow');

async function escalateDepartmentWork(now = new Date()) {
    for (const stage of ['routingReview', 'departmentAcceptance', 'staffAcceptance', 'approval', 'resolution']) {
        const routing = stage === 'routingReview';
        const path = routing ? 'routingReviewClock' : 'workflow.clocks.' + stage;
        const overdue = { status: { $in: ['Pending', 'In Progress'] }, [path + '.dueAt']: { $lte: now }, [path + '.escalatedAt']: null };
        if (routing) {
            overdue['workflow.owner'] = null;
            overdue['workflow.offer'] = null;
        }
        for (const complaint of await Complaint.find(overdue).select('+workflow +routingReviewClock')) {
            const clock = routing ? complaint.routingReviewClock : complaint.workflow.clocks[stage];
            const department = routing ? 'administrator-routing' : stage === 'departmentAcceptance'
                ? complaint.workflow.offer?.policy.id : complaint.workflow.owner?.id;
            let recipient = clock.recipient;
            let issue = clock.configurationIssue;
            if (!routing && !issue) {
                const candidates = await User.find({ role: 'department_staff', active: true, isApproved: true,
                    memberships: { $elemMatch: { department, capabilities: recipient || '' } } }).select('role memberships');
                if (!department || !candidates.some(user => can(user, department, recipient, complaint.category)
                    && !(stage === 'approval' && user.id === String(complaint.workflow.assignee)))) {
                    issue = 'Configure an active authorized ' + (recipient || 'escalation') + ' recipient for ' + (department || 'the department') + '.';
                }
            }
            if (issue) recipient = 'admin';
            const event = { action: issue ? 'Escalation configuration requires review' : 'Overdue ' + stage,
                note: issue || 'Internal overdue alert for ' + recipient + ' in ' + department,
                department, recipient, timestamp: now, clockId: clock.id };
            const changes = { [path + '.escalatedAt']: now };
            if (issue) changes[path + '.configurationIssue'] = issue;
            await Complaint.updateOne({ ...overdue, _id: complaint.id, __v: complaint.__v, [path + '.id']: clock.id }, {
                $set: changes, $inc: { __v: 1 }, $push: { [routing ? 'routingReviewEvents' : 'workflow.events']: event },
            });
        }
    }
}

module.exports = { escalateDepartmentWork };
