import assert from 'node:assert/strict';
import process from 'node:process';
import test from 'node:test';
import viteConfig from '../vite.config.js';

test('demo uses its own local API through the Vite proxy, regardless of overrides', () => {
    const previous = process.env.VITE_API_URL;
    try {
        process.env.VITE_API_URL = 'https://unrelated.example/api';
        const demo = viteConfig({ command: 'serve', mode: 'demo' });
        assert.equal(demo.define['import.meta.env.VITE_API_URL'], '"/api"');
        assert.equal(demo.server.proxy['/api'], 'http://127.0.0.1:5001');

        process.env.VITE_API_URL = '';
        const development = viteConfig({ command: 'serve', mode: 'development' });
        assert.equal(development.define['import.meta.env.VITE_API_URL'], '"/api"');
        assert.equal(development.server.proxy['/api'], 'http://127.0.0.1:5000');
    } finally {
        if (previous === undefined) delete process.env.VITE_API_URL;
        else process.env.VITE_API_URL = previous;
    }
});

test('production builds require a valid HTTPS API URL permitted by Vercel CSP', () => {
    const previous = process.env.VITE_API_URL;
    const buildConfig = () => viteConfig({ command: 'build', mode: 'production' });
    try {
        process.env.VITE_API_URL = ' ';
        assert.throws(buildConfig, /Missing VITE_API_URL/);

        for (const value of ['/api', 'http://localhost:5000/api', 'https://service.onrender.com', 'https://service.onrender.com/api?query=1']) {
            process.env.VITE_API_URL = value;
            assert.throws(buildConfig, /Invalid VITE_API_URL/);
        }

        process.env.VITE_API_URL = 'https://onrender.com.unrelated.example/api';
        assert.throws(buildConfig, /blocked by the Content-Security-Policy/);

        process.env.VITE_API_URL = ' https://service.onrender.com/api/ ';
        const production = buildConfig();
        assert.equal(production.define['import.meta.env.VITE_API_URL'], '"https://service.onrender.com/api"');
        assert.match(production.preview.headers['Content-Security-Policy'], /connect-src 'self' https:\/\/\*\.onrender\.com\b/);
        assert.doesNotMatch(production.preview.headers['Content-Security-Policy'], /localhost/);
    } finally {
        if (previous === undefined) delete process.env.VITE_API_URL;
        else process.env.VITE_API_URL = previous;
    }
});
