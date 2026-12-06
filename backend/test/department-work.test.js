const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Complaint = require('../models/Complaint');
const { escalateDepartmentWork } = require('../jobs/departmentEscalation');
const { routingDecision } = require('../services/departmentWorkflow');

test('verified asset routing checks coverage, rejects ambiguous rules, and isolates demo rules', () => {
    const original = process.env.DEPARTMENT_WORKFLOW_JSON;
    const rule = { id: 'electrical', label: 'Electrical', version: '1', categories: ['Infrastructure'],
        verified: true, routeDepartment: 'Electrical', jurisdiction: 'Example ward', subtype: 'Streetlight',
        assetReference: 'DEMO-1', assetPoint: [78.5, 17.5], ownershipSource: 'https://example.test/asset-register', validUntil: '2099-01-01' };
    const input = { category: 'Infrastructure', pinConfirmed: true, lat: 17.5, lng: 78.5,
        categoryDetails: { subtype: 'Streetlight', assetReference: 'DEMO-1' } };
    const route = { routingSource: 'verified', routingStatus: 'routed', assignedDepartment: 'Electrical', jurisdiction: 'Example ward' };
    try {
        process.env.DEPARTMENT_WORKFLOW_JSON = JSON.stringify([rule]);
        assert.equal(routingDecision(input, route).offer.policy.id, 'electrical');
        assert.match(routingDecision({ ...input, lat: 16 }, route).reason, /asset owner/);
        assert.match(routingDecision({ ...input, locationNeedsReview: true }, route).reason, /Confirm/);
        process.env.DEPARTMENT_WORKFLOW_JSON = JSON.stringify([rule, { ...rule, id: 'other' }]);
        assert.equal(routingDecision(input, route).offer, undefined);
        assert.match(routingDecision(input, route).reason, /Conflicting/);
        process.env.DEPARTMENT_WORKFLOW_JSON = JSON.stringify([{ ...rule, validUntil: '2000-01-01' }]);
        assert.match(routingDecision(input, route).reason, /stale/);
        process.env.DEPARTMENT_WORKFLOW_JSON = JSON.stringify([{ ...rule, demo: true }]);
        assert.equal(routingDecision(input, route).offer, undefined);
    } finally {
        if (original == null) delete process.env.DEPARTMENT_WORKFLOW_JSON;
        else process.env.DEPARTMENT_WORKFLOW_JSON = original;
    }
});

test('concurrent deadline checks add one targeted event and omit terminal cases', { skip: !process.env.TEST_MONGO_PORT }, async () => {
    await mongoose.connect('mongodb://127.0.0.1:' + process.env.TEST_MONGO_PORT + '/department_work_test');
    try {
        const fixture = status => ({ user: new mongoose.Types.ObjectId(), title: 'Synthetic', description: 'Test fixture',
            category: 'Infrastructure', status, workflow: { owner: { id: 'works' }, events: [],
                clocks: { resolution: { id: 'resolution-1', dueAt: new Date(0), recipient: 'review' } } } });
        await require('../models/User').create({ name: 'Clock reviewer', email: 'clock@example.test', password: 'isolated',
            role: 'department_staff', active: true, isApproved: true, memberships: [{ department: 'works', capabilities: ['review'] }] });
        const open = await Complaint.create(fixture('In Progress'));
        const orphan = fixture('In Progress');
        orphan.workflow.owner.id = 'no-reviewer';
        const missingRecipient = await Complaint.create(orphan);
        const closed = await Complaint.create(fixture('Resolved'));
        const withdrawn = await Complaint.create(fixture('Withdrawn'));
        await Promise.all([escalateDepartmentWork(), escalateDepartmentWork()]);
        await escalateDepartmentWork();
        const refreshed = await Complaint.findById(open.id).select('+workflow');
        assert.equal(refreshed.workflow.events.length, 1);
        assert.equal(refreshed.workflow.events[0].recipient, 'review');
        assert.equal(refreshed.workflow.events[0].department, 'works');
        const flagged = await Complaint.findById(missingRecipient.id).select('+workflow');
        assert.equal(flagged.workflow.events.length, 1);
        assert.equal(flagged.workflow.events[0].recipient, 'admin');
        assert.equal(flagged.workflow.events[0].action, 'Escalation configuration requires review');
        assert.match(flagged.workflow.clocks.resolution.configurationIssue, /active authorized review/);
        for (const { id } of [closed, withdrawn]) {
            assert.deepEqual((await Complaint.findById(id).select('+workflow')).workflow.events, []);
        }
    } finally { await mongoose.disconnect(); }
});

test('department routes preserve ownership and protect workflow material', { skip: !process.env.TEST_MONGO_PORT }, async () => {
    const express = require('express');
    const jwt = require('jsonwebtoken');
    const { once } = require('node:events');
    const User = require('../models/User');
    const environment = ['DEPARTMENT_WORKFLOW_JSON', 'JWT_SECRET', 'CIVICCONNECT_ISOLATED_DEMO'].map(key => [key, process.env[key]]);
    process.env.JWT_SECRET = 'isolated-department-test';
    process.env.CIVICCONNECT_ISOLATED_DEMO = '1';
    process.env.DEPARTMENT_WORKFLOW_JSON = JSON.stringify(require('../scripts/department-demo.json'));
    await mongoose.connect('mongodb://127.0.0.1:' + process.env.TEST_MONGO_PORT + '/department_routes_test');
    const app = express();
    app.use(express.json());
    app.use('/complaints', require('../routes/complaintRoutes'));
    app.use('/work', require('../routes/departmentWorkRoutes'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        async function user(role, alias, memberships = []) {
            return User.create({ role, name: alias, email: alias + '@example.test', password: 'synthetic', aadhaarVerified: true, memberships });
        }
        const administrator = await user('admin', 'admin');
        await user('department_staff', 'clock-reviewer', [{ department: 'demo-electrical', capabilities: ['review'] }]);
        const reporter = await user('citizen', 'citizen');
        const worker = await user('department_staff', 'worker', [{ department: 'demo-electrical', capabilities: ['work'] }]);
        const newWorker = await user('department_staff', 'replacement', [{ department: 'demo-electrical', capabilities: ['work'] }]);
        const ordinary = await user('department_staff', 'ordinary', [{ department: 'demo-restricted', capabilities: ['dispatch', 'work'] }]);
        const caseData = { user: reporter.id, title: 'Synthetic work', description: 'Synthetic only', demoWorkflowCase: true };
        const report = await fetch('http://127.0.0.1:' + server.address().port + '/complaints', {
            method: 'POST', headers: { authorization: 'Bearer ' + jwt.sign({ id: reporter.id }, process.env.JWT_SECRET), 'content-type': 'application/json' },
            body: JSON.stringify({ title: 'Unknown pole owner', description: 'Test only', category: 'Infrastructure',
                infrastructureSubtype: 'Streetlight', location: 'Unknown jurisdiction', locationNeedsReview: true }),
        });
        assert.equal(report.status, 201);
        const streetlight = { id: (await report.json())._id };
        const restricted = await Complaint.create({ ...caseData, category: 'Corruption' });
        const base = 'http://127.0.0.1:' + server.address().port + '/work/';
        async function api(actor, path, data, expected = 200, prefix = base) {
            const token = jwt.sign({ id: actor.id }, process.env.JWT_SECRET);
            const response = await fetch(prefix + path, { method: data ? 'POST' : 'GET',
                headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
                body: data ? JSON.stringify(data) : undefined });
            const payload = await response.json();
            assert.equal(response.status, expected, JSON.stringify(payload));
            return payload;
        }
        async function change(actor, item, action, data = {}) {
            const { version } = await api(actor, item.id);
            return api(actor, item.id + '/' + action, { version, ...data });
        }
        const legacyBase = 'http://127.0.0.1:' + server.address().port + '/complaints/';
        const reviewCase = await api(administrator, streetlight.id);
        assert.equal(reviewCase.clocks.routingReview.origin, 'synthetic-demo');
        await escalateDepartmentWork(new Date(Date.parse(reviewCase.clocks.routingReview.dueAt) + 1));
        assert.equal((await api(administrator, streetlight.id)).events[0].recipient, 'admin');
        const unsupported = await api(reporter, '', { title: 'Nationwide intake test', description: 'Synthetic unsupported jurisdiction',
            category: 'Infrastructure', infrastructureSubtype: 'Streetlight', location: 'Synthetic site in Patna',
            city: 'Patna', state: 'Bihar', lat: 25.61, lng: 85.14, pinConfirmed: true }, 201, legacyBase);
        const review = (await api(administrator, '')).cases.find(item => item._id === unsupported._id);
        assert.ok(review.reviewReason && !review.owner && !review.offer);
        assert.equal((await api(reporter, 'track/' + unsupported.complaintId, null, 200, legacyBase)).complaintId, unsupported.complaintId);
        await change(administrator, streetlight, 'offer', { department: 'demo-electrical', note: 'Fixture' });
        await api(worker, streetlight.id, null, 404);
        await change(administrator, streetlight, 'accept_department');
        const assignment = await change(administrator, streetlight, 'assign', { staffId: worker.id, note: 'First assignment' });
        assert.equal(assignment.owner.id, 'demo-electrical');
        const attempt = () => fetch(base + streetlight.id + '/assign', { method: 'POST',
            headers: { authorization: 'Bearer ' + jwt.sign({ id: administrator.id }, process.env.JWT_SECRET), 'content-type': 'application/json' },
            body: JSON.stringify({ version: assignment.version, staffId: newWorker.id, note: 'Change staff' }) });
        assert.deepEqual((await Promise.all([attempt(), attempt()])).map(response => response.status).sort(), [200, 409]);
        await api(worker, streetlight.id, null, 404);
        await change(newWorker, streetlight, 'accept_staff');
        const before = await api(newWorker, streetlight.id);
        await api(administrator, streetlight.id + '/toggle-chat', {}, 200, legacyBase);
        await api(reporter, streetlight.id + '/message', { text: 'Synthetic access details' }, 200, legacyBase);
        await change(newWorker, streetlight, 'update', { kind: 'progress', note: 'Inspected synthetic fixture' });
        const after = await api(newWorker, streetlight.id);
        assert.deepEqual(after.clocks.resolution, before.clocks.resolution);
        const overdue = new Date(Date.parse(after.clocks.resolution.dueAt) + 1);
        await Promise.all([escalateDepartmentWork(overdue), escalateDepartmentWork(overdue)]);
        await escalateDepartmentWork(overdue);
        const alerts = (await api(administrator, streetlight.id)).events.filter(event => event.clockId === after.clocks.resolution.id);
        assert.equal(alerts.length, 1);
        assert.equal(alerts[0].recipient, 'review');
        assert.equal(alerts[0].department, 'demo-electrical');
        const assigned = (await api(administrator, '')).cases.find(item => item._id === streetlight.id);
        assert.equal(assigned.assigneeName, newWorker.name);
        const estimate = await change(newWorker, streetlight, 'estimate', { amount: 20, note: 'Replacement fitting' });
        assert.equal(estimate.rights.decideExpense, false);
        assert.equal((await api(administrator, streetlight.id)).rights.decideExpense, true);
        await change(administrator, streetlight, 'decide_expense', { decision: 'approved', note: 'Verified estimate' });
        await change(newWorker, streetlight, 'complete', { note: 'Private completion notes' });
        await api(newWorker, streetlight.id + '/review', { version: (await api(newWorker, streetlight.id)).version, decision: 'approve' }, 403);
        await change(administrator, streetlight, 'review', { note: 'Internal review', decision: 'approve', citizenUpdate: 'Repair confirmed' });
        const citizenCopy = await api(reporter, streetlight.id);
        assert.equal(citizenCopy.summary.citizenUpdate, 'Repair confirmed');
        assert.equal(citizenCopy.events, undefined);
        assert.equal(citizenCopy.completion, undefined);
        await change(reporter, streetlight, 'confirm');
        assert.equal((await change(reporter, streetlight, 'reopen', { note: 'Problem recurred' })).summary.state, 'unassigned');
        await change(administrator, restricted, 'offer', { department: 'demo-restricted', note: 'Protected intake' });
        await api(ordinary, restricted.id, null, 404);
        assert.deepEqual((await api(ordinary, '')).cases, []);
        await User.updateOne({ _id: ordinary.id }, { active: false });
        await api(ordinary, '', null, 403);
    } finally {
        server.close();
        await mongoose.disconnect();
        for (const [key, value] of environment) {
            if (value == null) delete process.env[key];
            else process.env[key] = value;
        }
    }
});
