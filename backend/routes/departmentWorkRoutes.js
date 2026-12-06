const router = require('express').Router();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const auth = require('../middleware/authMiddleware');
const User = require('../models/User');
const Complaint = require('../models/Complaint');
const { SENSITIVE_CATEGORIES } = require('../services/complaintAccess');
const { capabilities, policies, can, newOffer, deadline, offeredWorkflow, summarize, reviewReason, routingReviewClock } = require('../services/departmentWorkflow');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1, fields: 8 } }).single('evidence');
const validId = id => mongoose.isObjectIdOrHexString(id);
const same = (left, right) => left != null && String(left) === String(right);
const terminal = complaint => ['Withdrawn', 'Rejected'].includes(complaint.status);
const selectCase = '__v complaintId title category categoryDetails description location locationNote locationNeedsReview lat lng routingStatus routingSource pilotRouting routingReviewReason +routingReviewClock +routingReviewEvents +reportedReference status user history demoWorkflowCase staffActionAt workflowSummary +workflow';
const staffFields = 'name email role active isApproved memberships staffLabel';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const requireThat = (condition, status, message) => { if (!condition) fail(status, message); };
const handle = callback => async (req, res, next) => {
    try { await callback(req, res); }
    catch (error) {
        if (error.name === 'VersionError') return res.status(409).json({ message: 'This complaint changed. Refresh and retry.' });
        if (error.code === 11000) return res.status(409).json({ message: 'This email is already registered.' });
        if (error.status) return res.status(error.status).json({ message: error.message });
        next(error);
    }
};

router.use(auth, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

function admin(user) {
    requireThat(user.role === 'admin', 403, 'Approved administrators only.');
}

function staffData(input) {
    const labels = ['Field Technician', 'Case Officer', 'Restricted Reviewer'];
    requireThat(labels.includes(input.staffLabel) && Array.isArray(input.memberships)
        && input.memberships.length <= 25 && typeof input.active === 'boolean'
        && typeof input.isApproved === 'boolean', 400, 'Choose a staff label, account status and memberships.');
    const configured = new Set(policies().map(policy => policy.id));
    const seen = new Set();
    const memberships = input.memberships.map(row => {
        requireThat(row && configured.has(row.department) && !seen.has(row.department)
            && Array.isArray(row.capabilities) && row.capabilities.length && row.capabilities.every(value => capabilities.includes(value)),
        400, 'Select a configured department and valid capabilities.');
        seen.add(row.department);
        return { department: row.department, capabilities: [...new Set(row.capabilities)] };
    });
    return { staffLabel: input.staffLabel, active: input.active, isApproved: input.isApproved, memberships };
}

router.get('/staff', handle(async (req, res) => {
    admin(req.user);
    res.json(await User.find({ role: 'department_staff' }).select(staffFields).sort('name'));
}));

router.post('/staff', handle(async (req, res) => {
    admin(req.user);
    const { name, email, password } = req.body;
    requireThat(typeof name === 'string' && name.trim() && name.trim().length <= 100 &&
        typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
        typeof password === 'string' && password.length >= 12 && Buffer.byteLength(password) <= 72,
    400, 'Enter a name, email and password of at least 12 characters.');
    const data = staffData(req.body);
    const user = await User.create({ ...data, name, email, role: 'department_staff', password: await bcrypt.hash(password, 12) });
    res.status(201).json(await User.findById(user.id).select(staffFields));
}));

router.patch('/staff/:id', handle(async (req, res) => {
    admin(req.user);
    requireThat(validId(req.params.id), 404, 'Staff account not found.');
    const updates = staffData(req.body);
    if (req.body.name !== undefined) {
        requireThat(typeof req.body.name === 'string' && req.body.name.trim() && req.body.name.trim().length <= 100, 400, 'Enter a name of up to 100 characters.');
        updates.name = req.body.name.trim();
    }
    if (req.body.email !== undefined) {
        requireThat(typeof req.body.email === 'string' && req.body.email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.email), 400, 'Enter a valid email address.');
        updates.email = req.body.email.trim().toLowerCase();
    }
    const user = await User.findOneAndUpdate({ _id: req.params.id, role: 'department_staff' },
        { $set: updates }, { new: true, runValidators: true }).select(staffFields);
    requireThat(user, 404, 'Staff account not found.');
    res.json(user);
}));

function permissions(user, complaint) {
    const flow = complaint.workflow || {};
    const at = (department, capability) => can(user, department, capability, complaint.category);
    return {
        offer: user.role === 'admin',
        viewOffer: Boolean(flow.offer && flow.clocks?.departmentAcceptance?.recipient)
            && at(flow.offer.policy.id, flow.clocks.departmentAcceptance.recipient),
        acceptDepartment: Boolean(flow.offer) && at(flow.offer.policy.id, 'dispatch'),
        dispatch: Boolean(flow.owner) && at(flow.owner.id, 'dispatch'),
        work: same(flow.assignee, user.id) && at(flow.owner?.id, 'work'),
        review: Boolean(flow.owner) && at(flow.owner.id, 'review') && !same(flow.assignee, user.id),
        expense: Boolean(flow.owner) && at(flow.owner.id, 'expense') && !same(flow.assignee, user.id),
        citizen: user.role === 'citizen' && same(complaint.user, user.id),
    };
}

function access(user, complaint) {
    const rights = permissions(user, complaint);
    return (rights.citizen && Boolean(complaint.workflow)) || user.role === 'admin' || rights.acceptDepartment || rights.viewOffer ||
        rights.dispatch || rights.work || rights.review || rights.expense;
}

function present(user, complaint) {
    const flow = complaint.workflow || {};
    const rights = permissions(user, complaint);
    const basic = { demo: complaint.demoWorkflowCase === true, _id: complaint.id, version: complaint.__v, complaintId: complaint.complaintId, title: complaint.title,
        category: complaint.category, status: complaint.status, summary: complaint.workflowSummary && { ...complaint.workflowSummary, officialReceiptVerified: false }, rights };
    if (rights.citizen) return basic;
    rights.decideExpense = rights.expense && flow.estimate?.decision === 'pending' && !same(flow.estimate.requestedBy, user.id);

    // Receiving dispatchers can evaluate a transfer with a routing brief before taking ownership.
    if (user.role !== 'admin' && (rights.acceptDepartment || rights.viewOffer) && !rights.dispatch && !rights.work && !rights.review && !rights.expense) {
        return { ...basic, offer: flow.offer, owner: flow.owner, clocks: { departmentAcceptance: flow.clocks?.departmentAcceptance },
            events: flow.events?.filter(entry => entry.department === flow.offer.policy.id
                && entry.recipient && can(user, entry.department, entry.recipient, complaint.category)) };
    }

    return { ...basic, reviewReason: !flow.owner && !flow.offer && ['Pending', 'In Progress'].includes(complaint.status) ? reviewReason(complaint) : undefined, description: complaint.description, categoryDetails: complaint.categoryDetails,
        location: complaint.location, locationNote: complaint.locationNote, locationNeedsReview: complaint.locationNeedsReview,
        lat: complaint.lat, lng: complaint.lng, routingStatus: complaint.routingStatus,
        officialReceipt: user.role === 'admin' && (complaint.reportedReference || flow.officialReceipt) ? {
            reference: complaint.reportedReference || flow.officialReceipt.reference, status: 'unverified',
            origin: complaint.reportedReference ? 'citizen' : 'historical administrator entry' } : undefined,
        owner: flow.owner, offer: flow.offer, assignee: flow.assignee, state: flow.state, clocks: { ...flow.clocks, ...(!flow.owner && !flow.offer && complaint.routingReviewClock ? { routingReview: complaint.routingReviewClock } : {}) },
        events: [...(user.role === 'admin' ? complaint.routingReviewEvents || [] : []), ...(flow.events || [])].filter(entry => (rights.work || rights.expense || user.role === 'admin' || !entry.action.startsWith('Estimate'))
            && (!entry.recipient || user.role === 'admin' || can(user, entry.department, entry.recipient, complaint.category))),
        completion: flow.completion, feedback: flow.feedback, estimate: (rights.work || rights.expense || user.role === 'admin') ? flow.estimate : undefined };
}

router.get('/', handle(async (req, res) => {
    requireThat(req.user.role !== 'citizen', 403, 'Department workspace only.');
    const departments = (req.user.memberships || []).map(row => row.department);
    const query = req.user.role === 'admin' ? {} : { $or: [
        { 'workflow.owner.id': { $in: departments } }, { 'workflow.offer.policy.id': { $in: departments } },
    ] };
    const complaints = await Complaint.find(query).select(selectCase).sort({ updatedAt: -1 });
    const eligible = complaints.filter(complaint => access(req.user, complaint));
    const queues = policies().filter(policy => req.user.role === 'admin' ||
        policy.categories.some(category => can(req.user, policy.id, 'dispatch', category)));
    const cases = eligible.map(complaint => present(req.user, complaint));
    const ids = [...new Set(cases.map(item => item.assignee).filter(Boolean))];
    const names = new Map((await User.find({ _id: { $in: ids } }).select('name')).map(person => [person.id, person.name]));
    for (const item of cases) if (item.assignee) item.assigneeName = names.get(String(item.assignee));
    res.json({ cases, queues: queues.map(({ id, label, demo, categories }) =>
        ({ id, label, demo, categories })) });
}));

async function load(req, selection = selectCase) {
    requireThat(validId(req.params.id), 404, 'Complaint not found.');
    const complaint = await Complaint.findById(req.params.id).select(selection);
    requireThat(complaint && access(req.user, complaint), 404, 'Complaint not found.');
    return complaint;
}

router.get('/:id', handle(async (req, res) => res.json(present(req.user, await load(req)))));

router.get('/:id/assignees', handle(async (req, res) => {
    const complaint = await load(req);
    requireThat(complaint.workflow?.owner && permissions(req.user, complaint).dispatch, 403, 'Dispatcher access required.');
    const candidates = await User.find({ role: 'department_staff', active: true, isApproved: true,
        'memberships.department': complaint.workflow.owner.id }).select('name role staffLabel memberships');
    res.json(candidates.filter(user => can(user, complaint.workflow.owner.id, 'work', complaint.category))
        .map(user => ({ id: user.id, name: user.name, label: user.staffLabel })));
}));

router.get('/:id/evidence', handle(async (req, res) => {
    const complaint = await load(req, selectCase + ' +workEvidence');
    const rights = permissions(req.user, complaint);
    requireThat(!rights.citizen && (req.user.role === 'admin' || rights.review || rights.work) && complaint.workEvidence,
        404, 'Evidence not found.');
    res.set({ 'Content-Disposition': 'attachment; filename="completion-evidence.jpg"', 'X-Content-Type-Options': 'nosniff' });
    res.type('application/octet-stream').send(complaint.workEvidence);
}));

function note(input, required = true) {
    const value = typeof input === 'string' ? input.trim() : '';
    requireThat((!required || value) && value.length <= 1500, 400, 'Enter a note of up to 1,500 characters.');
    return value;
}

function event(complaint, user, action, internal, citizenText, details) {
    const flow = complaint.workflow;
    const timestamp = new Date();
    flow.events.push({ action, note: internal, actor: user.id, timestamp, ...details });
    if (citizenText) complaint.history.push({ action, description: citizenText, performedBy: 'CivicConnect', timestamp });
}

function clearOffer(complaint, flow, user, action, reason) {
    requireThat(flow.offer, 409, 'No department offer is pending.');
    const { policy, deadline: acceptanceClock } = flow.offer;
    flow.offer = null;
    flow.clocks.departmentAcceptance = null;
    if (!flow.owner) {
        flow.state = 'routing_review';
        complaint.routingReviewReason = 'The department offer ended. Confirm a receiving owner and reoffer.';
        complaint.routingReviewClock = routingReviewClock(complaint.demoWorkflowCase);
    }
    event(complaint, user, action, reason, 'The pending department offer ended.', { policy, acceptanceClock });
}

const actions = {
    offer({ complaint, user, body, rights }) {
        requireThat(rights.offer || (rights.dispatch && complaint.workflow?.owner), 403, 'Dispatcher access required.');
        const flow = complaint.workflow;
        requireThat(!flow?.offer && !['review', 'citizen_review', 'closed'].includes(flow?.state), 409, 'This case cannot be transferred now.');
        const policy = policies().find(row => row.id === body.department && row.categories.includes(complaint.category));
        requireThat(policy && Boolean(policy.demo) === Boolean(complaint.demoWorkflowCase) && flow?.owner?.id !== policy.id, 400, 'Select an eligible receiving department.');
        requireThat(!flow?.owner || Boolean(flow.owner.demo) === Boolean(policy.demo), 400, 'Demo and live departments use separate queues.');
        requireThat(rights.offer || (!SENSITIVE_CATEGORIES.includes(complaint.category)
            && Boolean(flow.owner.demo) === Boolean(policy.demo) &&
            can(user, policy.id, 'dispatch', complaint.category)), 403, 'This transfer requires an administrator.');
        const reason = note(body.note);
        const offer = newOffer(policy);
        complaint.routingReviewClock = undefined;
        complaint.routingReviewReason = undefined;
        if (!flow) complaint.workflow = offeredWorkflow(offer);
        else {
            flow.offer = offer;
            if (!flow.owner) flow.state = 'department_offered';
            flow.clocks.departmentAcceptance = offer.deadline;
        }
        event(complaint, user, flow?.owner ? 'Transfer Offered' : 'Department Offered',
            'Proposed recipient: ' + policy.label + '. ' + reason, 'A department offer is awaiting acceptance.');
    },
    decline_department({ complaint, flow, rights, user, body }) {
        requireThat(rights.acceptDepartment, 403, 'Receiving dispatcher access required.');
        clearOffer(complaint, flow, user, 'Department Offer Declined', note(body.note));
    },
    cancel_offer({ complaint, flow, rights, user, body }) {
        requireThat(rights.offer || rights.dispatch, 403, 'Dispatcher access required.');
        clearOffer(complaint, flow, user, 'Department Offer Cancelled', note(body.note));
    },
    accept_department({ complaint, flow, rights, user }) {
        requireThat(rights.acceptDepartment, 403, 'Receiving dispatcher access required.');
        requireThat(flow.offer && !['review', 'citizen_review', 'closed'].includes(flow.state), 409, 'No eligible department offer.');
        const { policy } = flow.offer;
        const previous = flow.owner;
        if (flow.estimate) event(complaint, user, 'Estimate Archived', JSON.stringify(flow.estimate));
        flow.owner = policy;
        flow.offer = null;
        flow.assignee = null;
        flow.completion = null;
        flow.estimate = null;
        complaint.workEvidence = undefined;
        flow.feedback = '';
        flow.state = 'unassigned';
        flow.clocks.departmentAcceptance = null;
        flow.clocks.staffAcceptance = null;
        flow.clocks.approval = null;
        flow.clocks.resolution ||= deadline(policy, 'resolution');
        if (previous && flow.clocks.resolution && !flow.clocks.resolution.escalatedAt)
            flow.clocks.resolution.recipient = policy.escalationRecipient || 'dispatch';
        complaint.assignedDepartment = policy.label;
        complaint.routingStatus = 'assigned';
        complaint.routingSource = policy.demo ? 'demo' : complaint.routingSource === 'verified' ? 'verified' : 'official';
        complaint.assignedTo = null;
        complaint.status = 'In Progress';
        event(complaint, user, previous ? 'Transfer Accepted' : 'Department Accepted', policy.label,
            policy.label + ' accepted internal ownership.', { policy, previousPolicy: previous });
    },
    async assign({ complaint, flow, rights, user, body }) {
        requireThat(rights.dispatch, 403, 'Dispatcher access required.');
        requireThat(['unassigned', 'staff_offered', 'active', 'blocked'].includes(flow.state), 409, 'Assignment is unavailable at this stage.');
        const reason = note(body.note);
        requireThat(validId(body.staffId) && !same(flow.assignee, body.staffId), 400, 'Choose a different staff member.');
        const target = await User.findOne({ _id: body.staffId, role: 'department_staff', active: true, isApproved: true });
        requireThat(target && can(target, flow.owner.id, 'work', complaint.category), 400, 'Choose an eligible staff member.');
        const reassignment = Boolean(flow.assignee);
        flow.assignee = target.id;
        flow.state = 'staff_offered';
        flow.clocks.staffAcceptance = deadline(flow.owner, 'staffAcceptance');
        complaint.assignedTo = target.id;
        event(complaint, user, reassignment ? 'Staff Reassigned' : 'Staff Assigned', reason, 'A staff assignment is awaiting acceptance.');
    },
    accept_staff({ complaint, flow, rights, user }) {
        requireThat(rights.work, 403, 'Only the assigned staff member can accept.');
        requireThat(flow.state === 'staff_offered', 409, 'No assignment awaiting acceptance.');
        flow.state = 'active';
        flow.clocks.staffAcceptance = null;
        event(complaint, user, 'Staff Accepted', '', 'Assigned staff accepted the work.');
    },
    update({ complaint, flow, rights, user, body }) {
        requireThat(rights.work, 403, 'Assigned staff access required.');
        requireThat(['active', 'blocked'].includes(flow.state), 409, 'Accept the assignment before recording work.');
        requireThat(['progress', 'blocker', 'information'].includes(body.kind), 400, 'Choose an update type.');
        requireThat(body.kind !== 'information' || complaint.category === 'Public Service', 400, 'Information requests are available for Public Service.');
        const internal = note(body.note);
        const restricted = SENSITIVE_CATEGORIES.includes(complaint.category);
        const citizen = restricted ? (body.citizenUpdate === 'reviewing' ? 'Your report is under restricted CivicConnect review.' : '')
            : note(body.citizenUpdate, body.kind === 'information');
        flow.state = body.kind === 'blocker' ? 'blocked' : 'active';
        if (citizen) flow.citizenUpdate = citizen;
        if (body.kind === 'information') flow.needsInformation = citizen;
        const labels = { blocker: 'Blocker Reported', progress: 'Progress Recorded', information: 'Information Requested' };
        event(complaint, user, labels[body.kind], internal, citizen || (body.kind === 'blocker' ? 'Work is temporarily blocked.' : null));
    },
    estimate({ complaint, flow, rights, user, body }) {
        requireThat(rights.work, 403, 'Assigned staff access required.');
        requireThat(['active', 'blocked'].includes(flow.state) && !['pending', 'approved'].includes(flow.estimate?.decision), 409, 'An estimate is already open or work is unavailable.');
        const amount = Number(body.amount);
        requireThat(Number.isSafeInteger(Math.round(amount * 100)) && Math.round(amount * 100) > 0 && amount <= 10000000, 400, 'Enter a valid estimate.');
        flow.estimate = { amountPaise: Math.round(amount * 100), purpose: note(body.note), decision: 'pending', requestedBy: user.id };
        event(complaint, user, 'Estimate Requested', flow.estimate.purpose);
    },
    decide_expense({ complaint, flow, rights, user, body }) {
        requireThat(rights.expense && !same(flow.estimate?.requestedBy, user.id), 403, 'An independent expense approver is required.');
        requireThat(flow.estimate?.decision === 'pending' && ['approved', 'declined'].includes(body.decision), 409, 'No pending estimate or invalid decision.');
        Object.assign(flow.estimate, { decision: body.decision, approver: user.id, decidedAt: new Date(), decisionNote: note(body.note) });
        event(complaint, user, 'Estimate ' + body.decision, flow.estimate.decisionNote);
    },
    complete({ complaint, flow, rights, user, body, file }) {
        requireThat(rights.work, 403, 'Assigned staff access required.');
        requireThat(['active', 'blocked'].includes(flow.state) && !flow.offer && flow.estimate?.decision !== 'pending', 409, 'Finish pending transfer or expense review first.');
        if (file) {
            requireThat((complaint.category === 'Infrastructure' || SENSITIVE_CATEGORIES.includes(complaint.category)) && file.buffer.length >= 4 &&
                file.buffer[0] === 255 && file.buffer[1] === 216 && file.buffer[2] === 255, 400,
            'Use JPEG evidence for Infrastructure or restricted review cases.');
            complaint.workEvidence = file.buffer;
        }
        if (body.actualExpense != null && body.actualExpense !== '') {
            const amount = Number(body.actualExpense);
            requireThat(flow.estimate?.decision === 'approved' && Number.isFinite(amount) && amount >= 0 &&
                Math.round(amount * 100) <= flow.estimate.amountPaise, 400, 'Actual expense must fit the approved estimate.');
            flow.estimate.actualPaise = Math.round(amount * 100);
            if (body.expenseReference) flow.estimate.receiptReference = note(body.expenseReference);
        }
        flow.completion = { note: note(body.note), creator: user.id, hasEvidence: Boolean(file) };
        if (!file) complaint.workEvidence = undefined;
        flow.state = 'review';
        flow.clocks.approval = deadline(flow.owner, 'approval');
        event(complaint, user, 'Completion Submitted', flow.completion.note, 'The internal outcome is awaiting review.');
    },
    review({ complaint, flow, rights, user, body }) {
        requireThat(rights.review && !same(flow.completion?.creator, user.id), 403, 'Independent review is required.');
        requireThat(flow.state === 'review' && ['approve', 'return'].includes(body.decision), 409, 'No completion awaiting review or invalid decision.');
        flow.feedback = note(body.note);
        flow.clocks.approval = null;
        if (body.decision === 'return') {
            flow.state = 'active';
            event(complaint, user, 'Completion Returned', flow.feedback, 'Completion was returned for more work.');
            return;
        }
        flow.state = 'citizen_review';
        flow.clocks.resolution = null;
        flow.noticeAt = new Date();
        flow.needsInformation = '';
        flow.citizenUpdate = SENSITIVE_CATEGORIES.includes(complaint.category)
            ? 'CivicConnect completed its confidential follow-up. You can confirm the outcome or request further review.'
            : note(body.citizenUpdate);
        complaint.status = 'Resolved';
        event(complaint, user, 'Outcome Approved', flow.feedback, flow.citizenUpdate);
    },
    reply_information({ complaint, flow, rights, user, body }) {
        requireThat(rights.citizen && flow.needsInformation, 403, 'No information request is available.');
        requireThat(['active', 'blocked'].includes(flow.state), 409, 'This case is unavailable for a response.');
        const answer = note(body.note);
        flow.needsInformation = '';
        flow.citizenUpdate = 'Your private reply was received.';
        event(complaint, user, 'Information Received', answer, flow.citizenUpdate);
    },
    confirm({ complaint, flow, rights, user }) {
        requireThat(rights.citizen, 403, 'Only the reporting citizen can confirm.');
        requireThat(flow.state === 'citizen_review', 409, 'No outcome awaiting confirmation.');
        flow.state = 'closed';
        event(complaint, user, 'Outcome Confirmed', '', 'The reporting citizen confirmed the outcome.');
    },
    reopen({ complaint, flow, rights, user, body }) {
        requireThat(rights.citizen, 403, 'Only the reporting citizen can reopen.');
        requireThat(['citizen_review', 'closed'].includes(flow.state), 409, 'This case cannot be reopened now.');
        const reason = note(body.note);
        flow.state = 'unassigned';
        flow.assignee = null;
        flow.clocks.resolution = deadline(flow.owner, 'resolution');
        flow.feedback = '';
        flow.noticeAt = null;
        flow.citizenUpdate = '';
        if (flow.estimate) event(complaint, user, 'Estimate Archived', JSON.stringify(flow.estimate));
        flow.estimate = null;
        flow.completion = null;
        complaint.workEvidence = undefined;
        complaint.assignedTo = null;
        complaint.status = 'In Progress';
        event(complaint, user, 'Case Reopened', reason, 'The reporting citizen reopened the case.');
    },
};

function actionUpload(req, res, next) {
    if (!req.is('multipart/form-data')) return next();
    if (req.user.role !== 'department_staff' || req.params.action !== 'complete') return res.status(400).json({ message: 'Only completion accepts a file.' });
    return load(req).then(complaint => {
        if (!permissions(req.user, complaint).work) return res.status(403).json({ message: 'Assigned staff access required.' });
        upload(req, res, error => error ? res.status(400).json({ message: 'Upload one JPEG of up to 1 MB.' }) : next());
    }).catch(error => error.status ? res.status(error.status).json({ message: error.message }) : next(error));
}

router.post('/:id/:action', actionUpload, handle(async (req, res) => {
    const complaint = await load(req);
    requireThat(req.body && typeof req.body === 'object', 400, 'Action data is required.');
    const action = Object.hasOwn(actions, req.params.action) && actions[req.params.action];
    requireThat(action, 404, 'Action not found.');
    const version = req.body.version;
    requireThat((Number.isSafeInteger(version) || (typeof version === 'string' && /^\d+$/.test(version)))
        && Number(version) === complaint.__v, 409, 'Refresh this complaint before making changes.');
    requireThat(!terminal(complaint) && (complaint.workflow || req.params.action === 'offer') &&
        (complaint.status !== 'Resolved' || complaint.workflow), 409, 'This case is not available for this action.');
    await action({ complaint, flow: complaint.workflow, rights: permissions(req.user, complaint),
        user: req.user, body: req.body, file: req.file });
    complaint.markModified('workflow');
    complaint.staffActionAt ||= new Date();
    summarize(complaint);
    await complaint.save();
    res.json(access(req.user, complaint) ? present(req.user, complaint) : { updated: true });
}));

module.exports = router;
