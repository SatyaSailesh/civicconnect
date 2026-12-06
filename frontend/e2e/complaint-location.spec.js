import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const policies = JSON.parse(readFileSync(new URL('../../backend/scripts/department-demo.json', import.meta.url), 'utf8').trim());
const fixture = policies.find(policy => policy.demo && policy.subtype === 'Streetlight' && policy.assetReference);
const [longitude, latitude] = fixture.assetPoint;
const api = 'http://localhost:5001/api';
const password = 'Demo-password-2026!';
const searchPath = '**/api/complaints/locations/search**';
const mapLabel = 'Choose complaint location on map';
const writtenReview = /Submit this written landmark and locality for location review/;

test.beforeEach(async ({ page }) => {
    await page.route('**/tile.openstreetmap.org/**', route => route.abort());
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.getByPlaceholder('name@example.com').fill('other@example.test');
    await page.locator('input[type=password]').fill(password);
    const login = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/login');
    await page.getByRole('button', { name: /Sign In to Dashboard/ }).click();
    const { user } = await (await login).json();
    await expect(page).toHaveURL(/\/citizen$/);
    if (!user.aadhaarVerified) {
        await page.getByText('Verify Aadhaar →').click();
        await page.getByPlaceholder('XXXX XXXX XXXX').fill('000000000002');
        await page.getByRole('button', { name: /Verify/, exact: false }).last().click();
        await expect(page.getByText('Verify Aadhaar →')).toHaveCount(0);
    }
    await expect(page.getByRole('button', { name: /New Complaint/ })).toBeEnabled();
});

async function openReport(page, title) {
    await page.getByRole('button', { name: /New Complaint/ }).click();
    const form = page.getByRole('dialog', { name: 'File a Grievance' });
    await form.getByLabel('Title').fill(title);
    await form.getByPlaceholder('Describe the issue in detail...').fill('Synthetic report from the isolated browser walkthrough.');
    return form;
}

async function fillStreetlight(form, landmark = 'Synthetic entrance by the community library') {
    await form.getByLabel('Issue subtype').selectOption(fixture.subtype);
    await form.getByLabel('Written location or landmark').fill(landmark);
    await form.getByLabel('City or locality').fill(fixture.city);
    await form.getByLabel('State', { exact: true }).fill(fixture.state);
}

async function apply(form, lat, lng) {
    await form.getByLabel('Latitude', { exact: true }).fill(String(lat));
    await form.getByLabel('Longitude', { exact: true }).fill(String(lng));
    await form.getByRole('button', { name: 'Apply coordinates' }).click();
}

function submitted(response) {
    return new URL(response.url()).pathname === '/api/complaints' && response.request().method() === 'POST';
}

async function submit(page, form) {
    const response = page.waitForResponse(submitted, { timeout: 15000 });
    await form.getByRole('button', { name: /Submit Complaint/ }).click();
    const result = await response;
    expect(result.status(), await result.text()).toBe(201);
    await expect(form).toHaveCount(0);
    return result.json();
}

async function officialHeaders(request) {
    const response = await request.post(api + '/auth/login', { data: {
        email: 'official@example.test', password, role: 'admin', adminSecretCode: 'demo-official-code',
    } });
    expect(response.status()).toBe(200);
    return { Authorization: `Bearer ${(await response.json()).token}` };
}

async function readCase(request, headers, id) {
    const response = await request.get(`${api}/department-work/${id}`, { headers });
    expect(response.status()).toBe(200);
    return response.json();
}

test('streetlight map controls save the configured pin and reference and create one internal offer', async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 1220 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const searchQuery = `entrance beside pole ${fixture.assetReference}`;
    await page.route(searchPath, route => {
        expect(new URL(route.request().url()).searchParams.get('query')).toBe(searchQuery);
        return route.fulfill({ json: { results: [] } });
    });
    const form = await openReport(page, 'Fresh streetlight location walkthrough');
    await fillStreetlight(form);
    await form.getByLabel('Landmark directions').fill('Second light left of the gate');
    await form.getByLabel('Pole or asset reference').fill(fixture.assetReference);
    const search = form.getByLabel('Place or address search');
    await search.fill(searchQuery);
    await search.press('Enter');
    await expect(form.getByRole('status').filter({ hasText: 'No matching places found' })).toBeVisible();
    await expect(search).toHaveValue(searchQuery);
    await expect(form.getByLabel('Written location or landmark')).toHaveValue('Synthetic entrance by the community library');

    await form.getByRole('button', { name: 'Place pin manually on the map' }).click();
    const map = form.getByLabel(mapLabel);
    const confirm = form.getByRole('button', { name: 'Confirm this pin' });
    await expect(confirm).toBeDisabled();
    await map.click({ position: { x: 200, y: 85 } });
    await expect(map.getByTitle('Selected complaint pin')).toBeVisible();
    await confirm.click();
    await expect(form.getByRole('status').filter({ hasText: 'Map pin confirmed' })).toBeVisible();

    await form.getByRole('button', { name: 'Enter coordinates' }).click();
    await apply(form, 'Infinity', 181);
    await expect(form.getByLabel('Latitude', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(form.getByLabel('Longitude', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await apply(form, -91, 'abc');
    await expect(form.getByText('Enter a number from −90 to 90.')).toBeVisible();
    await expect(form.getByText('Enter a number from −180 to 180.')).toBeVisible();
    await expect(confirm).toBeDisabled();
    const zoomedTile = page.waitForRequest(/tile\.openstreetmap\.org\/16\//);
    await apply(form, 0, 0);
    await zoomedTile;
    await expect(form.getByText(/Pin selected.*0\.000000, 0\.000000/)).toBeVisible();
    await confirm.click();
    await expect(form.getByText(/Map pin confirmed.*0\.000000, 0\.000000/)).toBeVisible();
    const marker = map.getByTitle('Selected complaint pin');
    const { x, y, width, height } = await marker.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + 32, y + height / 2 + 18, { steps: 8 });
    await page.mouse.up();
    await expect(form.getByText(/Pin selected\. Check its position/)).toBeVisible();
    await expect(form.getByLabel('Latitude', { exact: true })).not.toHaveValue('0');
    await confirm.click();
    await form.getByLabel('City or locality').fill('Another locality');
    await expect(marker).toHaveCount(0);
    await expect(confirm).toBeDisabled();
    await expect(form.getByLabel('Latitude', { exact: true })).toHaveValue('');
    await form.getByLabel('City or locality').fill(fixture.city);
    await apply(form, latitude, longitude);
    await expect(form.getByText(/Some map tiles could not load/)).toBeVisible();
    await expect(confirm).toBeEnabled();
    await confirm.click();

    const location = form.getByRole('region', { name: 'Issue location' });
    await location.evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await page.screenshot({ path: '../docs/screenshots/complaint-location-desktop.png' });
    await location.evaluate(element => element.scrollIntoView({ block: 'end', behavior: 'instant' }));
    await page.screenshot({ path: '../docs/screenshots/complaint-location-desktop-pin.png' });
    const send = form.getByRole('button', { name: /Submit Complaint/ });
    let posts = 0;
    let allowPost;
    const hold = new Promise(resolve => { allowPost = resolve; });
    await page.route('**/api/complaints', async route => {
        if (route.request().method() !== 'POST') return route.continue();
        posts += 1;
        await hold;
        return route.continue();
    });
    const response = page.waitForResponse(submitted);
    const button = await send.boundingBox();
    await send.click();
    await expect.poll(() => posts).toBe(1);
    await expect(form.getByRole('button', { name: /Submitting/ })).toBeDisabled();
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2, { clickCount: 3 });
    allowPost();
    const result = await response;
    expect(result.status(), await result.text()).toBe(201);
    expect(result.request().postData()).toMatch(/name="pinConfirmed"\r\n\r\ntrue/);
    const created = await result.json();
    await expect(page.getByText(created.complaintId, { exact: false }).first()).toBeVisible();
    const token = await page.evaluate(() => localStorage.getItem('token'));
    const saved = await request.get(api + '/complaints/my', { headers: { Authorization: `Bearer ${token}` } });
    expect(saved.status()).toBe(200);
    const matching = (await saved.json()).filter(item => item.title === created.title);
    expect(matching).toHaveLength(1);
    expect(posts).toBe(1);
    expect(matching[0]).toMatchObject({ lat: latitude, lng: longitude, city: fixture.city, state: fixture.state,
        categoryDetails: { subtype: fixture.subtype, assetReference: fixture.assetReference }, locationNeedsReview: false });
    const detail = await readCase(request, await officialHeaders(request), created._id);
    expect(detail).toMatchObject({ demo: true, state: 'department_offered', offer: { policy: { id: fixture.id } } });
    console.log(`Verified ${created.complaintId} → ${fixture.id}`);
    expect(errors).toEqual([]);
});

test.describe('mobile citizen location and review', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('retains manual pins against late lookups and saves missing, unknown, and written locations for review', async ({ page, request }) => {
        await page.evaluate(() => {
            let denied = false;
            navigator.geolocation.getCurrentPosition = (success, error) => {
                if (!denied) { denied = true; error({ code: 1 }); }
                else window.returnDemoPosition = () => success({ coords: { latitude: 12, longitude: 77 } });
            };
        });
        let releaseSearch;
        const searchPending = new Promise(resolve => { releaseSearch = resolve; });
        await page.route(searchPath, async route => {
            await searchPending;
            await route.fulfill({ json: { results: [{ placeId: 'late', displayName: 'Late result', lat: 12, lng: 77 }] } });
        });
        const form = await openReport(page, 'Unknown pole review walkthrough');
        await fillStreetlight(form);
        await form.getByLabel('Landmark directions').fill('Second light left of the gate');
        await form.getByLabel('Pole or asset reference').fill('UNKNOWN-LOCAL-POLE');
        await form.getByRole('button', { name: 'Use my current location' }).click();
        await expect(form.getByText('Location permission denied.', { exact: false })).toBeVisible();
        await form.getByRole('button', { name: 'Use my current location' }).click();
        await expect(form.getByRole('button', { name: 'Getting current location…' })).toBeDisabled();
        await form.getByRole('button', { name: 'Enter coordinates' }).click();
        await apply(form, latitude, longitude);
        await page.evaluate(() => window.returnDemoPosition());
        await form.getByLabel('Place or address search').fill('Synthetic library');
        const lateSearch = page.waitForResponse(response => response.url().includes('/locations/search'));
        await form.getByRole('button', { name: 'Search places' }).click();
        await expect(form.getByRole('button', { name: 'Searching…' })).toBeDisabled();
        await apply(form, latitude, longitude);
        releaseSearch();
        await lateSearch;
        await expect(form.getByRole('option', { name: 'Late result' })).toHaveCount(0);
        await expect(form.getByLabel('Latitude', { exact: true })).toHaveValue(String(latitude));
        await expect(form.getByLabel('Written location or landmark')).toHaveValue('Synthetic entrance by the community library');
        const suggestionResponse = page.waitForResponse(response => response.url().includes('/complaints/duplicates?'));
        await form.getByRole('button', { name: 'Confirm this pin' }).click();
        const location = form.getByRole('region', { name: 'Issue location' });
        const footer = form.getByRole('button', { name: /Submit Complaint/ });
        for (const [target, name] of [[location, 'details'], [form.getByRole('heading', { name: 'Map pin and coordinates' }), 'pin']]) {
            await target.evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
            await expect(footer).toBeInViewport();
            await page.screenshot({ path: `../docs/screenshots/complaint-location-mobile-${name}.png` });
        }
        expect(await form.evaluate(dialog => [document.documentElement, dialog, dialog.querySelector('form')]
            .every(element => element.scrollWidth <= element.clientWidth))).toBe(true);

        const suggestions = await suggestionResponse;
        expect(suggestions.status()).toBe(200);
        if ((await suggestions.json()).matches.length) await form.getByRole('button', { name: 'Continue with a new report' }).click();
        const unknown = await submit(page, form);
        const headers = await officialHeaders(request);
        const unknownCase = await readCase(request, headers, unknown._id);
        expect(unknownCase).toMatchObject({ lat: latitude, lng: longitude, categoryDetails: { assetReference: 'UNKNOWN-LOCAL-POLE' },
            reviewReason: expect.stringContaining('No trusted asset owner') });
        expect(unknownCase.offer).toBeUndefined();

        const missing = await openReport(page, 'Missing pole review walkthrough');
        await fillStreetlight(missing);
        await missing.getByRole('button', { name: 'Enter coordinates' }).click();
        await apply(missing, 0, 0);
        await missing.getByRole('button', { name: 'Confirm this pin' }).click();
        const missingReport = await submit(page, missing);
        const missingCase = await readCase(request, headers, missingReport._id);
        expect(missingCase).toMatchObject({ lat: 0, lng: 0, reviewReason: expect.stringContaining('No trusted asset owner') });
        expect(missingCase.categoryDetails.assetReference).toBeUndefined();
        expect(missingCase.offer).toBeUndefined();

        const written = await openReport(page, 'Written streetlight review walkthrough');
        await fillStreetlight(written, 'Outside the synthetic south gate');
        await written.getByRole('button', { name: /Submit Complaint/ }).click();
        await expect(written.getByRole('alert')).toContainText('Confirm the map pin or choose to submit the written location for review');
        await written.getByRole('checkbox', { name: writtenReview }).check();
        const writtenReport = await submit(page, written);
        const reviewed = await readCase(request, headers, writtenReport._id);
        expect(reviewed).toMatchObject({ location: expect.stringContaining('Outside the synthetic south gate'), lat: null, lng: null, locationNeedsReview: true });
        expect(reviewed.offer).toBeUndefined();
    });

    test('office service and restricted reports keep their category-specific submission requirements', async ({ page }) => {
        const service = await openReport(page, 'Office Public Service walkthrough');
        await service.getByRole('button', { name: 'Public Service' }).click();
        await expect(service.getByRole('region', { name: 'Location (optional)' })).toHaveCount(0);
        await service.getByRole('button', { name: /Submit Complaint/ }).click();
        expect(await service.getByLabel('Public service name').evaluate(input => input.validity.valueMissing)).toBe(true);
        await service.getByLabel('Public service name').fill('Certificate application');
        await service.getByLabel('Where did the service issue happen?').selectOption('office');
        await service.getByLabel('Written location or landmark').fill('Synthetic service office');
        expect(await submit(page, service)).toMatchObject({ category: 'Public Service', lat: null, lng: null, location: 'Synthetic service office' });

        const scam = await openReport(page, 'In-person restricted Scam walkthrough');
        await scam.getByRole('button', { name: 'Scam' }).click();
        await expect(scam.getByRole('region', { name: 'Location (optional)' })).toHaveCount(0);
        await scam.getByLabel('How did the scam happen?').selectOption('in_person');
        await scam.getByLabel('Written location or landmark').fill('Synthetic meeting point');
        await scam.getByRole('checkbox', { name: writtenReview }).check();
        await expect(scam.locator('input[type=file]')).toHaveCount(0);
        await expect(scam.getByRole('checkbox', { name: /Share on the public feed/ })).toHaveCount(0);
        expect(await submit(page, scam)).toMatchObject({ category: 'Scam', locationNeedsReview: true, isPublic: false, lat: null });

        const corruption = await openReport(page, 'Restricted Corruption walkthrough');
        await corruption.getByRole('button', { name: 'Corruption' }).click();
        await expect(corruption.getByRole('region', { name: 'Location (optional)' })).toBeVisible();
        await expect(corruption.locator('input[type=file]')).toHaveCount(0);
        await expect(corruption.getByRole('checkbox', { name: /Share on the public feed/ })).toHaveCount(0);
        expect(await submit(page, corruption)).toMatchObject({ category: 'Corruption', location: '', isPublic: false, lat: null });
    });
});
