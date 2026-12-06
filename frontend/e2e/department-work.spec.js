import { test, expect } from '@playwright/test';
import { Buffer } from 'node:buffer';

import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';

async function runIsolatedScheduler(asOf) {
    const requireBackend = createRequire(new URL('../../backend/package.json', import.meta.url));
    const mongoose = requireBackend('mongoose');
    const port = Number(readFileSync(join(tmpdir(), 'civicconnect-browser-' + process.env.CIVICCONNECT_BROWSER_RUN + '.port'), 'utf8'));
    expect(port).toBeGreaterThan(0);
    await mongoose.connect('mongodb://127.0.0.1:' + port + '/civicconnect_demo');
    try {
        const { escalateDepartmentWork } = requireBackend('./jobs/departmentEscalation');
        await Promise.all([escalateDepartmentWork(asOf), escalateDepartmentWork(asOf)]);
    } finally { await mongoose.disconnect(); }
}

const root = 'http://localhost:5001/api';
const password = 'Demo-password-2026!';
const photo = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAQX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCAAKW//9k=', 'base64');

async function staffSession(request, alias, admin = false) {
    const response = await request.post(root + '/auth/login', { data: {
        email: alias + '@example.test', password, role: admin ? 'admin' : 'citizen',
        ...(admin ? { adminSecretCode: 'demo-official-code' } : {}),
    } });
    expect(response.status()).toBe(200);
    return response.json();
}

function headers(session) { return { Authorization: 'Bearer ' + session.token }; }

async function view(request, session, item, suffix = '', status = 200) {
    const response = await request.get(root + '/department-work/' + item._id + suffix, { headers: headers(session) });
    expect(response.status(), await response.text()).toBe(status);
    return response;
}

async function act(request, session, item, action, data = {}, status = 200) {
    const { version } = await (await view(request, session, item)).json();
    const response = await request.post(root + '/department-work/' + item._id + '/' + action, {
        headers: headers(session), data: { version, ...data },
    });
    expect(response.status(), await response.text()).toBe(status);
    return response.json();
}

async function open(page, session, path, heading) {
    await page.addInitScript(({ token, user }) => {
        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(user));
    }, session);
    await page.route('**/tile.openstreetmap.org/**', route => route.abort());
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    if (heading) await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
}

async function capture(page, label, target) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    if (label === 'citizen') {
        await target.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await expect(target).toBeInViewport({ ratio: 0.5 });
    }
    await page.screenshot({ path: 'test-results/fresh-' + label + '-desktop.png' });
    await page.setViewportSize({ width: 768, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: 'test-results/fresh-' + label + '-tablet.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (label === 'admin' || label === 'staff') {
        await page.locator('.dw-detail').evaluate(element => window.scrollTo({ top: element.getBoundingClientRect().top + scrollY - 72, behavior: 'instant' }));
    } else {
        await target.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    }
    await expect(target).toBeInViewport({ ratio: 0.5 });
    await page.screenshot({ path: 'test-results/fresh-' + label + '-mobile.png' });
}

test('Telangana Department Staff lifecycle with scoped evidence and citizen review', async ({ request, browser }) => {
    const admin = await staffSession(request, 'official', true);
    const citizen = await staffSession(request, 'other');
    const worker = await staffSession(request, 'technician');
    const engineer = await staffSession(request, 'engineer');
    const dispatcher = await staffSession(request, 'dispatcher');
    const officer = await staffSession(request, 'officer');
    const reviewer = await staffSession(request, 'reviewer');
    const ordinary = await staffSession(request, 'ordinary');
    const { cases } = await (await request.get(root + '/department-work', { headers: headers(admin) })).json();
    const verified = await request.post(root + '/auth/verify-aadhaar', { headers: headers(citizen), data: { aadhaarNumber: '000000000002' } });
    expect(verified.status()).toBe(200);
    async function submit(category, title, fields, auto = false) {
        const response = await request.post(root + '/complaints', { headers: headers(citizen), data: {
            category, title, description: 'Synthetic report for local workflow verification.', ...fields,
        } });
        expect(response.status(), await response.text()).toBe(201);
        const complaint = await response.json();
        const detail = await (await view(request, admin, complaint)).json();
        if (auto) expect(detail.offer.policy.id).toBe('demo-electrical');
        else { expect(detail.reviewReason).toBeTruthy(); expect(detail.offer).toBeUndefined(); }
        if (fields.reportedReference) expect(detail.officialReceipt.status).toBe('unverified');
        expect(detail.demo).toBe(true);
        return complaint;
    }
    const street = await submit('Infrastructure', 'Fresh Jubilee Hills streetlight', { infrastructureSubtype: 'Streetlight',
        location: 'Synthetic junction, Hyderabad', city: 'Hyderabad', state: 'Telangana', lat: 17.43, lng: 78.41, assetReference: 'DEMO-POLE-41', pinConfirmed: true }, true);
    const service = await submit('Public Service', 'Fresh MeeSeva certificate delay', { serviceName: 'MeeSeva Income Certificate', applicationDate: '2026-01-01', serviceOffice: 'Synthetic mandal', serviceChannel: 'online', applicationReference: 'TEST-411' });
    const scam = await submit('Scam', 'Financial cyber scam - synthetic', { scamChannel: 'online', reportedReference: '30000000000000', isPublic: true });
    const corruption = await submit('Corruption', 'Public-servant bribery allegation - synthetic', { departmentOrService: 'Synthetic office', isPublic: true });
    expect(scam.isPublic || corruption.isPublic).toBe(false);
    const offer = (item, department) => act(request, admin, item, 'offer', { department, note: 'Verified synthetic fixture' });
    const own = item => act(request, admin, item, 'accept_department');
    const assign = (item, target) => act(request, admin, item, 'assign', { staffId: target.user.id, note: 'Synthetic dispatch' });

    await act(request, admin, street, 'cancel_offer', { note: 'Check routing' });
    expect((await offer(street, 'demo-electrical')).summary.label).toBe('Awaiting department acceptance');
    await act(request, dispatcher, street, 'accept_department');
    await assign(street, worker);
    await view(request, engineer, street, '', 404);
    const staffPage = await browser.newPage();
    await open(staffPage, worker, '/assignments?case=' + street._id, 'My Assignments');
    await expect(staffPage.getByRole('heading', { name: street.title })).toBeVisible();
    await capture(staffPage, 'staff', staffPage.getByRole('button', { name: 'Accept assignment', exact: true }));
    await staffPage.getByRole('button', { name: 'Back to cases' }).click();
    await staffPage.getByRole('button', { name: /1 Awaiting acceptance/ }).click();
    await expect(staffPage.getByLabel('Cases', { exact: true }).getByRole('button')).toHaveCount(1);
    await staffPage.locator('.dw-case').first().click();
    await staffPage.getByRole('button', { name: 'Back to cases' }).click();
    await staffPage.getByRole('button', { name: 'Clear filters' }).click();
    await staffPage.locator('.dw-case').first().click();
    await staffPage.getByRole('button', { name: 'Accept assignment', exact: true }).click();
    await expect(staffPage.getByRole('link', { name: 'Open directions' })).toBeVisible();
    await expect(staffPage.getByRole('button', { name: 'Submit completion', exact: true })).toBeVisible();
    await staffPage.getByRole('button', { name: 'Record update' }).click();
    await staffPage.getByLabel('Update type').selectOption('progress');
    await staffPage.getByLabel('Internal note').fill('Access checked on site');
    await staffPage.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(staffPage.getByText('Case updated.', { exact: true })).toBeVisible();
    const blocked = await act(request, worker, street, 'update', { kind: 'blocker', note: 'Lift unavailable' });
    expect(blocked.state).toBe('blocked');
    const asOf = new Date(Date.parse(blocked.clocks.resolution.dueAt) + 1);
    await runIsolatedScheduler(asOf);
    const alerts = (await (await view(request, dispatcher, street)).json()).events.filter(event => event.clockId === blocked.clocks.resolution.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].recipient).toBe('review');
    const alertPage = await browser.newPage();
    await alertPage.clock.setFixedTime(asOf);
    await open(alertPage, dispatcher, '/assignments?case=' + street._id, 'My Assignments');
    await expect(alertPage.getByText(/overdue escalation alerts/)).toBeVisible();
    await alertPage.locator('.dw-timeline summary').click();
    const alertNote = alertPage.getByText('Internal overdue alert for review in demo-electrical');
    await expect(alertNote).toBeVisible();
    await alertNote.scrollIntoViewIfNeeded();
    await alertPage.screenshot({ path: 'test-results/fresh-escalation.png' });
    await alertPage.close();
    const transfer = await offer(street, 'demo-works');
    expect(transfer.owner.id).toBe('demo-electrical');
    expect(transfer.offer.policy.id).toBe('demo-works');
    const transferred = await act(request, dispatcher, street, 'accept_department');
    expect(transferred.clocks.resolution.dueAt).toEqual(blocked.clocks.resolution.dueAt);
    await view(request, worker, street, '', 404);
    await assign(street, worker);
    const pending = await (await view(request, admin, street)).json();
    const assignRequest = () => request.post(root + '/department-work/' + street._id + '/assign', {
        headers: headers(admin), data: { version: pending.version, staffId: engineer.user.id, note: 'Concurrent dispatch test' },
    });
    const simultaneous = await Promise.all([assignRequest(), assignRequest()]);
    expect(simultaneous.map(response => response.status()).sort()).toEqual([200, 409]);
    const offered = await simultaneous.find(response => response.ok()).json();
    await view(request, worker, street, '', 404);
    const denied = await request.post(root + '/department-work/' + street._id + '/accept_staff', {
        headers: headers(worker), data: { version: offered.version },
    });
    expect(denied.status()).toBe(404);
    await act(request, engineer, street, 'accept_staff');
    await act(request, engineer, street, 'estimate', { amount: 100, note: 'Synthetic lamp fitting' });
    await act(request, dispatcher, street, 'decide_expense', { decision: 'approved', note: 'Demo approval' });

    const ready = await (await view(request, engineer, street)).json();
    const completed = await request.post(root + '/department-work/' + street._id + '/complete', {
        headers: headers(engineer), multipart: { version: String(ready.version), note: 'Restored luminaire and checked operation.',
            actualExpense: '75', evidence: { name: 'synthetic.jpg', mimeType: 'image/jpeg', buffer: photo } },
    });
    expect(completed.status(), await completed.text()).toBe(200);
    await view(request, worker, street, '/evidence', 404);
    await view(request, citizen, street, '/evidence', 404);
    expect(await (await view(request, admin, street, '/evidence')).body()).toEqual(photo);
    const snapshot = await request.get(root + '/dashboard/citizen', { headers: headers(citizen) });
    expect(snapshot.status()).toBe(200);
    const { latestComplaints } = await snapshot.json();
    expect(latestComplaints.every(caseRow => !caseRow.workflow && !caseRow.workEvidence)).toBe(true);
    await act(request, engineer, street, 'review', { decision: 'approve', note: 'Self review' }, 403);
    const returned = await act(request, dispatcher, street, 'review', { decision: 'return', note: 'Include a load check' });
    expect(returned.feedback).toBe('Include a load check');
    await act(request, engineer, street, 'complete', { note: 'Load check passed.' });
    const adminPage = await browser.newPage();
    await open(adminPage, admin, '/department-work?case=' + street._id, 'Department Operations');
    await expect(adminPage.getByRole('heading', { name: street.title })).toBeVisible();
    await capture(adminPage, 'admin', adminPage.getByRole('button', { name: 'Review completion', exact: true }));
    await adminPage.setViewportSize({ width: 1440, height: 1000 });
    await adminPage.getByLabel('Search cases').fill(street.complaintId);
    await expect(adminPage.locator('.dw-case')).toHaveCount(1);
    await adminPage.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(adminPage.getByRole('heading', { name: street.title })).toBeVisible();
    await adminPage.getByLabel('Search cases').fill('missing case 123456');
    await expect(adminPage.getByRole('heading', { name: 'No matching cases' })).toBeVisible();
    await adminPage.getByRole('button', { name: 'Clear filters' }).click();
    await adminPage.getByLabel('Complaint status').selectOption('Resolved');
    await expect(adminPage.locator('.dw-case').first()).toContainText('Outside department workflow');
    await adminPage.getByRole('button', { name: 'Clear filters' }).click();
    await adminPage.getByLabel('Department', { exact: true }).selectOption('demo-works');
    await expect(adminPage.locator('.dw-case')).toHaveCount(1);
    await adminPage.getByRole('button', { name: 'Team & Access' }).click();
    const create = adminPage.getByRole('button', { name: 'Create staff account' });
    await capture(adminPage, 'team', create);
    await create.click();
    const editor = adminPage.getByRole('dialog');
    await capture(adminPage, 'editor', editor.getByLabel('Name', { exact: true }));
    await editor.getByRole('button', { name: 'Create account' }).click();
    await expect(editor.getByLabel('Name', { exact: true })).toBeFocused();
    await editor.getByLabel('Name', { exact: true }).fill('Demo Relief Officer');
    await editor.getByLabel('Email', { exact: true }).fill('relief@example.test');
    await editor.locator('input[name="password"]').fill(password);
    await editor.getByRole('button', { name: 'Show password' }).click();
    await expect(editor.locator('input[name="password"]')).toHaveAttribute('type','text');
    await editor.getByLabel('Staff specialization').selectOption('Restricted Reviewer');
    await editor.getByLabel('Approved for access').check();
    await editor.getByRole('button', { name: 'Create account' }).click();
    await expect(editor).toHaveCount(0);
    await expect(create).toBeFocused();
    await adminPage.getByLabel('Search team').fill('Relief');
    await expect(adminPage.locator('.dw-member')).toHaveCount(1);
    await expect(adminPage.locator('.dw-member')).toContainText('No departments');
    await adminPage.getByRole('button', { name: 'Edit Demo Relief Officer' }).click();
    const restrictedGrants = editor.locator('details').filter({ hasText: 'Telangana Demo Restricted Review' });
    await restrictedGrants.locator('summary').click();
    await restrictedGrants.getByLabel('Work assignments').check();
    await restrictedGrants.getByLabel('Access restricted cases').check();
    await editor.getByLabel('Account active').uncheck();
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect(editor).toContainText('Deactivate this account');
    await expect(editor).toContainText('Grant access restricted cases');
    await editor.getByRole('button', { name: 'Confirm changes' }).click();
    await expect(adminPage.locator('.dw-member')).toContainText('Inactive');
    await act(request, dispatcher, street, 'review', { decision: 'approve', note: 'Independent sign-off', citizenUpdate: 'Streetlight restored.' });
    const citizenPage = await browser.newPage();
    await open(citizenPage, citizen, '/citizen');
    const outcomes = citizenPage.getByRole('region', { name: 'Department case progress' });
    const approved = outcomes.filter({ hasText: 'Streetlight restored.' });
    await expect(approved).toBeVisible({ timeout: 30000 });
    await approved.scrollIntoViewIfNeeded();
    await capture(citizenPage, 'citizen', approved);
    await approved.getByRole('button', { name: 'Confirm outcome' }).click();
    await expect(approved).toContainText('Closed');
    await approved.locator('summary').click();
    await approved.getByLabel('Reason for reopening').fill('Lamp failed again overnight');
    await approved.getByRole('button', { name: 'Reopen case' }).click();
    await expect(outcomes.filter({ hasText: 'Awaiting staff assignment' })).toBeVisible();
    const reopened = await (await view(request, admin, street)).json();
    expect(reopened.complaintId).toBe(street.complaintId);
    expect(reopened.events.map(entry => entry.action)).toEqual(expect.arrayContaining(['Outcome Approved', 'Outcome Confirmed', 'Case Reopened']));

    await offer(service, 'demo-services');
    await own(service);
    await assign(service, officer);
    await act(request, officer, service, 'accept_staff');
    await act(request, officer, service, 'update', { kind: 'information', note: 'Check the receipt', citizenUpdate: 'Please provide the filing date.' });
    await act(request, citizen, service, 'reply_information', { note: 'I filed the synthetic application on Monday.' });
    await act(request, officer, service, 'complete', { note: 'The certificate was issued.' });
    await act(request, admin, service, 'review', { decision: 'approve', note: 'Verified service outcome', citizenUpdate: 'Certificate available.' });

    for (const item of [scam, corruption]) {
        await offer(item, 'demo-restricted');
        await own(item);
        await assign(item, reviewer);
        await view(request, ordinary, item, '', 404);
        const tracked = await request.get(root + '/complaints/track/' + item.complaintId, { headers: headers(ordinary) });
        expect(tracked.status()).toBe(403);
        await act(request, reviewer, item, 'accept_staff');
        const { version } = await (await view(request, reviewer, item)).json();
        const restrictedCompletion = await request.post(root + '/department-work/' + item._id + '/complete', {
            headers: headers(reviewer), multipart: { version: String(version), note: 'Protected reporting guidance recorded.',
                evidence: { name: 'synthetic.jpg', mimeType: 'image/jpeg', buffer: photo } },
        });
        expect(restrictedCompletion.status(), await restrictedCompletion.text()).toBe(200);
        await view(request, ordinary, item, '/evidence', 404);
        await view(request, citizen, item, '/evidence', 404);
        expect(await (await view(request, admin, item, '/evidence')).body()).toEqual(photo);
        const result = await act(request, admin, item, 'review', { decision: 'approve', note: 'Internal follow-up reviewed.' });
        expect(result.summary.citizenUpdate).toContain('confidential follow-up');
        expect(result.summary.officialReceiptVerified).toBe(false);
    }
    const publicResponse = await request.get(root + '/complaints');
    expect(await publicResponse.text()).not.toMatch(/Financial cyber scam|Public-servant bribery allegation/);

    const accounts = await (await request.get(root + '/department-work/staff', { headers: headers(admin) })).json();
    const account = accounts.find(member => member._id === reviewer.user.id);
    const deactivated = await request.patch(root + '/department-work/staff/' + account._id, {
        headers: headers(admin), data: { memberships: account.memberships, staffLabel: account.staffLabel, active: false, isApproved: true },
    });
    expect(deactivated.status()).toBe(200);
    await view(request, reviewer, scam, '', 403);

    const legacy = cases.find(item => item.title.includes('Park footpath'));
    expect(legacy.summary).toBeUndefined();
    const legacyDetail = await (await view(request, admin, legacy)).json();
    expect(legacyDetail.reviewReason).toBeTruthy();
    await staffPage.close();
    await adminPage.close();
    await citizenPage.close();
});

test('mobile assignment retains the completion note and attachment after a recoverable failure', async ({ request, page }) => {
    const worker = await staffSession(request, 'technician');
    const fixture = { _id: 'case-ui-recovery', complaintId: 'CC-' + '1234567890'.repeat(7), title: 'Streetlight repair',
        description: 'Citizen description '.repeat(70), location: 'Junction, ' + 'LongAddress'.repeat(40),
        category: 'Infrastructure', status: 'In Progress', state: 'active', summary: { label: 'Work in progress' },
        owner: { id: 'demo-electrical', label: 'Demo Electrical' }, rights: { work: true }, version: 1 };
    let release;
    const loading = new Promise(resolve => { release = resolve; });
    await page.route('**/api/department-work', async route => {
        await loading;
        await route.fulfill({ json: { cases: [fixture], queues: [] } });
    });
    await page.route('**/api/department-work/case-ui-recovery/complete', route =>
        route.fulfill({ status: 503, json: { message: 'Evidence storage temporarily unavailable.' } }));
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, worker, '/assignments?case=case-ui-recovery', 'My Assignments');
    await expect(page.getByRole('status')).toContainText('Loading workspace');
    release();
    await page.getByRole('button', { name: 'Submit completion' }).click();
    const note = page.getByLabel('Repair and verification note');
    await note.fill('Load check complete.');
    const evidence = page.getByLabel('Optional JPEG evidence');
    await evidence.setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('invalid') });
    expect(await evidence.evaluate(input => input.validity.valid)).toBe(false);
    await evidence.setInputFiles({ name: 'repair-'.repeat(25) + '.jpg', mimeType: 'image/jpeg', buffer: photo });
    await expect(page.getByAltText('Selected completion evidence')).toBeVisible();
    await expect.poll(() => page.getByAltText('Selected completion evidence').evaluate(image => image.naturalWidth)).toBe(2);
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Evidence storage temporarily unavailable');
    await expect(note).toHaveValue('Load check complete.');
    expect(await evidence.evaluate(input => input.files.length)).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('routing review explains missing queues and hands off to a configured dispatcher', async ({ request, page, browser }) => {
    const admin = await staffSession(request, 'official', true);
    const dispatcher = await staffSession(request, 'dispatcher');
    const workUrl = '/api/department-work';
    const response = await request.get(workUrl, { headers: headers(admin) });
    expect(response.status()).toBe(200);
    const { cases, queues } = await response.json();
    const item = cases.find(row => row.title === '[Demo] Jubilee Hills streetlight');
    expect(item).toMatchObject({ demo: true, rights: { offer: true }, reviewReason: expect.any(String) });
    expect(queues).toContainEqual(expect.objectContaining({ id: 'demo-electrical', demo: true }));

    // Simulate missing live configuration in the view while keeping the actual test database isolated.
    await page.route(workUrl, async route => {
        const response = await route.fetch();
        const data = await response.json();
        await route.fulfill({ response, json: { ...data, cases: data.cases.map(row => row._id === item._id ? { ...row, demo: false } : row), queues: [] } });
    });
    await open(page, admin, '/department-work?case=' + item._id, 'Department Operations');
    const detail = page.getByRole('article').filter({ has: page.getByRole('heading', { name: item.title, exact: true }) });
    await expect(detail).toContainText('No live department queues are configured.');
    await expect(detail).toContainText('DEPARTMENT_WORKFLOW_JSON');
    await expect(detail.getByText('No action is available to your account at this stage.')).toHaveCount(0);
    await expect(detail.getByRole('button', { name: 'Offer to department' })).toHaveCount(0);

    await page.unroute(workUrl);
    await page.route(workUrl, async route => {
        const response = await route.fetch();
        const data = await response.json();
        const otherQueues = data.queues.filter(queue => !queue.categories.includes(item.category));
        await route.fulfill({ response, json: { ...data, queues: otherQueues } });
    });
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(detail).toContainText('No Infrastructure department queue is configured for this demo case.');
    await expect(detail.getByRole('button', { name: 'Offer to department' })).toHaveCount(0);

    await page.unroute(workUrl);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await detail.getByRole('button', { name: 'Offer to department' }).click();
    await detail.getByLabel('Receiving department').selectOption('demo-electrical');
    await detail.getByLabel('Internal reason').fill('Synthetic routing handoff for the isolated demo.');
    await detail.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(detail).toContainText('Pending acceptance by Telangana Demo Electrical');
    const offered = await (await view(request, admin, item)).json();
    expect(offered.offer.policy).toMatchObject({ id: 'demo-electrical', demo: true });

    const dispatcherPage = await browser.newPage();
    try {
        await open(dispatcherPage, dispatcher, '/assignments?case=' + item._id, 'My Assignments');
        const dispatcherCase = dispatcherPage.getByRole('article').filter({ has: dispatcherPage.getByRole('heading', { name: item.title, exact: true }) });
        await dispatcherCase.getByRole('button', { name: 'Accept department ownership' }).click();
        await expect(dispatcherCase).toContainText('Awaiting staff assignment');
        const assigned = await (await view(request, admin, item)).json();
        expect(assigned.owner).toMatchObject({ id: 'demo-electrical', demo: true });
        expect(assigned.routingStatus).toBe('assigned');
    } finally { await dispatcherPage.close(); }
});
