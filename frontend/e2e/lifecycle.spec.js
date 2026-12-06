import { test, expect } from '@playwright/test';

test('citizen and official complete a private streetlight complaint', async ({ browser }) => {
    const citizenContext = await browser.newContext();
    const officialContext = await browser.newContext();
    await citizenContext.grantPermissions(['geolocation'], { origin: 'http://localhost:5174' });
    await citizenContext.setGeolocation({ latitude: 17.39, longitude: 78.49 });
    const citizen = await citizenContext.newPage();
    const official = await officialContext.newPage();
    const pageErrors = [];
    for (const page of [citizen, official]) page.on('pageerror', error => pageErrors.push(error.message));
    // Verify resilience when the optional map provider is unavailable.
    await citizen.route('**/nominatim.openstreetmap.org/**', route => route.abort());
    await citizen.route('**/tile.openstreetmap.org/**', route => route.abort());
    await citizen.route('**/api/complaints/locations/search**', route => {
        if (new URL(route.request().url()).searchParams.get('query') === 'provider-failure')
            return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Place search is temporarily unavailable. Enter a landmark and locality for location review.' }) });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [
            { placeId: 'north-gate', displayName: 'Community Library, North Junction, Hyderabad', locality: 'North Junction', city: 'Hyderabad', district: 'Hyderabad', state: 'Telangana', pincode: '500001', lat: 17.385, lng: 78.486 },
            { placeId: 'demo-gate', displayName: 'Community Library, Demo Junction, Hyderabad', locality: 'Demo Junction', city: 'Hyderabad', district: 'Hyderabad', state: 'Telangana', pincode: '500002', lat: 17.386, lng: 78.487 },
        ] }) });
    });
    await official.route('**/tile.openstreetmap.org/**', route => route.abort());
    async function login(page, email, admin = false) {
        await page.goto('http://localhost:5174/login', { waitUntil: 'domcontentloaded' });
        if (admin) await page.getByRole('button', { name: /Official/ }).click();
        await page.getByPlaceholder('name@example.com').fill(email);
        await page.locator('input[type="password"]').last().fill('Demo-password-2026!');
        if (admin) await page.getByPlaceholder('Enter your authority verification code').fill('demo-official-code');
        const response = page.waitForResponse(response => response.url().endsWith('/api/auth/login'), { timeout: 30000 });
        await page.getByRole('button', { name: /Sign In to Dashboard/ }).click();
        expect((await response).status()).toBe(200);
        await expect(page).toHaveURL(admin ? /\/admin$/ : /\/citizen$/, { timeout: 15000 });
    }
    try {
        await citizen.goto('/login', { waitUntil: 'domcontentloaded' });
        await citizen.getByPlaceholder('name@example.com').fill('citizen@example.test');
        await citizen.locator('input[type="password"]').fill('Demo-password-2026!');
        const loginApi = '**/api/auth/login';
        await citizen.route(loginApi, route => route.abort());
        await citizen.getByRole('button', { name: /Sign In to Dashboard/ }).click();
        await expect(citizen.getByText('The CivicConnect API is unavailable.', { exact: false })).toBeVisible();
        await citizen.unroute(loginApi);
        await login(citizen, 'citizen@example.test');
        await citizen.getByText('Verify Aadhaar →').click();
        await citizen.getByPlaceholder('XXXX XXXX XXXX').fill('000000000001');
        await citizen.getByRole('button', { name: /Verify/, exact: false }).last().click();
        await expect(citizen.getByRole('button', { name: /New Complaint/ })).toBeEnabled();
        await citizen.getByRole('button', { name: /New Complaint/ }).click();
        await citizen.getByPlaceholder('e.g. Broken street light on MG Road').fill('Streetlight out at Demo Junction');
        await citizen.getByPlaceholder('Describe the issue in detail...').fill('Synthetic demo: streetlight beside the community library is not working.');
        await citizen.getByLabel('Issue subtype').selectOption('Streetlight');
        await citizen.getByLabel('Place or address search').fill('community library');
        await citizen.getByRole('button', { name: 'Search places' }).click();
        const firstPlaceResults = citizen.getByRole('listbox', { name: 'Matching places' }).getByRole('option');
        await expect(firstPlaceResults).toHaveCount(2);
        await firstPlaceResults.filter({ hasText: 'Demo Junction' }).click();
        await citizen.getByLabel('Choose complaint location on map').click({ position: { x: 200, y: 110 } });
        await citizen.getByRole('button', { name: 'Confirm this pin' }).click();
        await expect(citizen.getByRole('status').filter({ hasText: 'Map pin confirmed' })).toBeVisible();
        const pilotGuidance = citizen.getByRole('region', { name: 'Hyderabad streetlight guidance' });
        await expect(pilotGuidance).toContainText('No staff-verified pilot boundary is configured');
        await citizen.screenshot({ path: 'test-results/complaint-form-desktop.png', fullPage: true });
        await citizen.setViewportSize({ width: 390, height: 844 });
        await citizen.screenshot({ path: 'test-results/complaint-form-mobile.png' });
        expect(await citizen.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
        await citizen.setViewportSize({ width: 1280, height: 720 });
        await citizen.getByLabel('City or locality').fill('Demo City');
        await expect(citizen.getByRole('region', { name: 'Hyderabad streetlight guidance' })).toHaveCount(0);
        await expect(citizen.getByRole('button', { name: 'Confirm this pin' })).toBeDisabled();
        await citizen.getByLabel('City or locality').fill('Hyderabad');
        await citizen.getByLabel('Place or address search').fill('community library');
        await citizen.getByRole('button', { name: 'Search places' }).click();
        await citizen.getByRole('listbox', { name: 'Matching places' }).getByRole('option').filter({ hasText: 'Demo Junction' }).click();
        await citizen.getByLabel('Choose complaint location on map').click({ position: { x: 200, y: 110 } });
        await citizen.getByRole('button', { name: 'Confirm this pin' }).click();
        await expect(citizen.getByRole('region', { name: 'Hyderabad streetlight guidance' })).toContainText('No staff-verified pilot boundary is configured');
        await citizen.getByRole('button', { name: /Submit Complaint/ }).click();
        const confirmation = citizen.getByRole('status').filter({ hasText: 'Submitted to CivicConnect' });
        await expect(confirmation).toBeVisible();
        await confirmation.scrollIntoViewIfNeeded();
        await citizen.screenshot({ path: 'test-results/fresh-submission.png' });
        const id = (await confirmation.innerText()).match(/CC-\d{4}-\d+/)[0];
        await confirmation.getByRole('button', { name: /Copy tracking ID/ }).click();
        await expect(confirmation).toContainText(/Copied|Select the ID/);
        const token = await citizen.evaluate(() => localStorage.getItem('token'));
        const savedReports = await citizen.request.get('http://localhost:5001/api/complaints/my', { headers: { Authorization: `Bearer ${token}` } });
        const filedReport = (await savedReports.json()).find(report => report.complaintId === id);
        expect(filedReport.lat).not.toBeNull();
        expect(filedReport.lng).not.toBeNull();

        const secondCitizenLogin = await citizen.request.post('http://localhost:5001/api/auth/login', { data: { email: 'other@example.test', password: 'Demo-password-2026!', role: 'citizen' } });
        const secondCitizenToken = (await secondCitizenLogin.json()).token;
        await citizen.request.post('http://localhost:5001/api/auth/verify-aadhaar', { headers: { Authorization: `Bearer ${secondCitizenToken}` }, data: { aadhaarNumber: '000000000002' } });
        const nearReport = await citizen.request.post('http://localhost:5001/api/complaints', {
            headers: { Authorization: `Bearer ${secondCitizenToken}` }, data: {
                title: 'Nearby public lighting report', description: 'Synthetic public report near the same location.',
                category: 'Infrastructure', infrastructureSubtype: 'Streetlight', location: 'Demo Junction, Example Road, Hyderabad', city: 'Hyderabad', state: 'Telangana',
                locationNeedsReview: false, pinConfirmed: true, lat: filedReport.lat, lng: filedReport.lng, isPublic: true,
            },
        });
        expect(nearReport.status()).toBe(201);
        await citizen.getByRole('button', { name: /New Complaint/ }).click();
        await citizen.getByPlaceholder('e.g. Broken street light on MG Road').fill('Second streetlight report');
        await citizen.getByPlaceholder('Describe the issue in detail...').fill('Checking nearby duplicate suggestions.');
        await citizen.getByLabel('Issue subtype').selectOption('Streetlight');
        await citizen.getByLabel('Place or address search').fill('community library');
        await citizen.getByRole('button', { name: 'Search places' }).click();
        const secondPlaceResults = citizen.getByRole('listbox', { name: 'Matching places' }).getByRole('option');
        await expect(secondPlaceResults).toHaveCount(2);
        await secondPlaceResults.filter({ hasText: 'Demo Junction' }).click();
        await citizen.getByLabel('Choose complaint location on map').click({ position: { x: 200, y: 110 } });
        await citizen.getByRole('button', { name: 'Confirm this pin' }).click();
        await expect(citizen.getByText('Possible matches within 300 m')).toBeVisible({ timeout: 15000 });
        await expect(citizen.getByText('Nearby public lighting report', { exact: true })).toBeVisible();
        await citizen.getByText('Nearby public lighting report', { exact: true }).locator('..').getByRole('button', { name: 'Follow progress' }).click();
        await expect(citizen.getByRole('button', { name: /Following/ })).toBeVisible();
        await citizen.getByRole('button', { name: 'Continue with a new report' }).click();
        await citizen.getByRole('button', { name: 'Cancel', exact: true }).click();
        await citizen.getByRole('heading', { name: 'Streetlight out at Demo Junction', exact: true }).click();
        await citizen.getByRole('button', { name: 'Edit complaint' }).click();
        await citizen.getByLabel('Complaint description').fill('Synthetic demo: streetlight beside the community library is not working. Corrected before staff assignment.');
        await citizen.getByRole('button', { name: 'Save changes' }).click();
        await expect(citizen.getByRole('status').filter({ hasText: 'Complaint updated.' })).toBeVisible();
        await login(official, 'official@example.test', true);
        await official.getByPlaceholder('Search by title, citizen, location, complaint ID...').fill(id);
        await official.getByText('Streetlight out at Demo Junction', { exact: true }).click();
        await official.getByRole('button', { name: /Thread/ }).click();
        const chatOpened = official.waitForResponse(response =>
            new URL(response.url()).pathname.endsWith('/toggle-chat') && response.request().method() === 'POST');
        await official.getByRole('button', { name: 'Open citizen chat' }).click();
        expect((await chatOpened).ok()).toBe(true);
        await official.getByPlaceholder('Type a message to citizen...').fill('Maintenance crew assigned.');
        await official.getByPlaceholder('Type a message to citizen...').press('Enter');
        await expect(official.getByText('Maintenance crew assigned.', { exact: true })).toBeVisible();
        await citizen.reload();
        await citizen.getByPlaceholder('Search tracking ID or title...').fill(id);
        await citizen.getByRole('button', { name: new RegExp(`Show ${id} on map`) }).click();
        await expect(citizen.locator('.leaflet-popup-content')).toContainText(id, { timeout: 15000 });
        await citizen.getByRole('heading', { name: 'Streetlight out at Demo Junction', exact: true }).last().click();
        await citizen.getByPlaceholder('Type a message to the official…').fill('Thank you. The lamp is beside the library.');
        await citizen.getByPlaceholder('Type a message to the official…').press('Enter');
        await expect(official.getByText('Thank you. The lamp is beside the library.', { exact: true })).toBeVisible({ timeout: 15000 });
        await official.getByRole('button', { name: /Update/, exact: false }).first().click();
        await official.getByRole('button', { name: 'Resolved', exact: true }).click();
        await official.getByRole('button', { name: /Save.*Notify|Save Changes/ }).click();
        await expect(official.getByRole('button', { name: 'Save Changes' })).toBeHidden();
        await official.screenshot({ path: 'test-results/official-desktop.png', fullPage: true });
        await citizen.reload();
        await citizen.locator('input').filter({ visible: true }).first().fill(id);
        await citizen.getByRole('heading', { name: 'Streetlight out at Demo Junction', exact: true }).last().click();
        await expect(citizen.getByText('Complaint Resolved', { exact: true })).toBeVisible();
        await citizen.getByRole('button', { name: /Rate This Resolution/ }).click();
        await citizen.getByRole('button', { name: 'Rate 5 stars' }).click();
        const ratingSaved = citizen.waitForResponse(response =>
            new URL(response.url()).pathname.endsWith('/rate') && response.request().method() === 'POST');
        await citizen.getByRole('button', { name: 'Submit Rating' }).click();
        expect((await ratingSaved).ok()).toBe(true);
        const tracked = await citizen.request.get(`http://localhost:5001/api/complaints/track/${id}`, { headers: { Authorization: `Bearer ${token}` } });
        expect((await tracked.json()).rating).toBe(5);
        for (const page of [citizen, official]) {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.getByRole('heading', { name: page === citizen ? 'Your Complaints' : /Authority/ }).scrollIntoViewIfNeeded();
            if (page === citizen) {
                const panel = citizen.getByRole('heading', { name: 'Your Complaints' }).locator('xpath=ancestor::div[contains(@class,"glass-panel")][1]');
                await expect(panel).toHaveCSS('opacity', '1');
            }
            await page.screenshot({ path: `test-results/${page === citizen ? 'citizen' : 'official'}-mobile.png` });
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
        }
        const denied = await citizen.request.get(`http://localhost:5001/api/complaints/track/${id}`, { headers: { Authorization: `Bearer ${secondCitizenToken}` } });
        expect(denied.status()).toBe(403);
        await citizen.reload();
        await citizen.getByRole('heading', { name: 'Streetlight out at Demo Junction', exact: true }).last().click();
        await citizen.getByRole('button', { name: 'Share on public feed', exact: true }).click();
        await expect(citizen.getByRole('button', { name: 'Make private', exact: true })).toBeVisible();
        const sharedFeed = await citizen.request.get('http://localhost:5001/api/complaints');
        const publicRecord = (await sharedFeed.json()).find(complaint => complaint.complaintId === id);
        expect(publicRecord).toBeTruthy();
        expect(publicRecord.messages).toBeUndefined();
        await citizen.getByRole('button', { name: 'Make private', exact: true }).click();
        await expect(citizen.getByRole('button', { name: 'Share on public feed', exact: true })).toBeVisible();
        const privateFeed = await citizen.request.get('http://localhost:5001/api/complaints');
        expect((await privateFeed.json()).some(complaint => complaint.complaintId === id)).toBe(false);

        await citizen.getByRole('button', { name: /New Complaint/ }).click();
        await citizen.getByPlaceholder('e.g. Broken street light on MG Road').fill('Location review fallback report');
        await citizen.getByPlaceholder('Describe the issue in detail...').fill('Synthetic report submitted after the place search provider failed.');
        await citizen.getByLabel('Issue subtype').selectOption('Streetlight');
        await citizen.getByLabel('Place or address search').fill('provider-failure');
        await citizen.getByRole('button', { name: 'Search places' }).click();
        await expect(citizen.getByRole('status').filter({ hasText: 'Place search is temporarily unavailable' })).toBeVisible();
        await citizen.getByPlaceholder('College gate, street, or landmark').fill('Second streetlight left of library gate');
        await citizen.getByLabel('City or locality').fill('Hyderabad');
        await citizen.getByLabel('State').fill('Telangana');
        await citizen.getByRole('button', { name: 'Use my current location' }).click();
        await expect(citizen.getByPlaceholder('College gate, street, or landmark')).toHaveValue('Second streetlight left of library gate');
        await expect(citizen.getByLabel('City or locality')).toHaveValue('Hyderabad');
        await expect(citizen.getByRole('status').filter({ hasText: 'GPS pin found, but address lookup is unavailable' })).toBeVisible();
        await citizen.getByRole('button', { name: 'Remove pin' }).click();
        await citizen.getByPlaceholder('College gate, street, or landmark').fill('Second streetlight left of library gate');
        await citizen.getByLabel('City or locality').fill('Hyderabad');
        await citizen.getByLabel('State').fill('Telangana');
        await citizen.getByText('Submit this written landmark and locality for location review if I cannot confirm a pin.').click();
        await citizen.getByRole('button', { name: /Submit Complaint/ }).click();
        const fallbackConfirmation = citizen.getByRole('status').filter({ hasText: 'Submitted to CivicConnect' });
        await expect(fallbackConfirmation).toBeVisible();
        const fallbackReports = await (await citizen.request.get('http://localhost:5001/api/complaints/my', { headers: { Authorization: `Bearer ${token}` } })).json();
        const reviewedLocation = fallbackReports.find(complaint => complaint.title === 'Location review fallback report');
        expect(reviewedLocation.locationNeedsReview).toBe(true);
        expect(reviewedLocation.lat).toBeNull();
        expect(reviewedLocation.lng).toBeNull();
        expect(pageErrors).toEqual([]);
    } finally { await citizenContext.close(); await officialContext.close(); }
});
