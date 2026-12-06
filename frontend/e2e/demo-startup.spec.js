import { expect, test } from '@playwright/test';

test('documented demo commands start the isolated API and authenticate through the frontend proxy', async ({ request }) => {
    const health = await request.get('http://127.0.0.1:5001/health');
    expect(health.status()).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok' });

    const home = await request.get('/');
    expect(home.status()).toBe(200);
    expect(home.headers()['content-security-policy']).toContain("connect-src 'self'");

    const capabilities = await request.get('/api/capabilities');
    expect(capabilities.status()).toBe(200);
    expect(await capabilities.json()).toMatchObject({ email: false, verification: 'synthetic-demo-only' });

    const login = await request.post('/api/auth/login', {
        data: { email: 'citizen@example.test', password: 'Demo-password-2026!', role: 'citizen' },
    });
    expect(login.status()).toBe(200);
    const { token } = await login.json();
    const account = await request.get('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
    expect(account.status()).toBe(200);
    expect(await account.json()).toMatchObject({ email: 'citizen@example.test', role: 'citizen' });
});
