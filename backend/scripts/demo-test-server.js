const { MongoMemoryServer } = require('mongodb-memory-server');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

async function main() {
    const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', dbName: 'civicconnect_demo' } });
    let portFile;
    try {
        // Only the Playwright launcher shares the ephemeral database port with its worker.
        const run = process.env.CIVICCONNECT_BROWSER_RUN;
        if (run && /^[a-f0-9-]{36}$/.test(run)) {
            const file = path.join(require('node:os').tmpdir(), 'civicconnect-browser-' + run + '.port');
            fs.writeFileSync(file, String(mongo.instanceInfo.port), { flag: 'wx' });
            portFile = file;
        }
        const cwd = path.resolve(__dirname, '..');
        const demoEnv = dotenv.parse(fs.readFileSync(path.join(cwd, '.env.demo.example')));
        const uploadEnv = process.env.CIVICCONNECT_TEST_UPLOADS === '1' && fs.existsSync(path.join(cwd, '.env'))
            ? dotenv.parse(fs.readFileSync(path.join(cwd, '.env'))) : {};
        const env = { ...process.env, ...demoEnv,
            NODE_ENV: 'development', TRUST_PROXY: 'false',
            CIVICCONNECT_ISOLATED_DEMO: '1',
            CLOUDINARY_CLOUD_NAME: uploadEnv.CLOUDINARY_CLOUD_NAME || '',
            CLOUDINARY_API_KEY: uploadEnv.CLOUDINARY_API_KEY || '',
            CLOUDINARY_API_SECRET: uploadEnv.CLOUDINARY_API_SECRET || '',
            EMAIL_USER: '', EMAIL_PASS: '',
            MONGO_URI: mongo.getUri('civicconnect_demo'), PORT: '5001', FRONTEND_URL: 'http://localhost:5174',
            HYDERABAD_PILOT_COVERAGE_JSON: '[]',
            DEPARTMENT_WORKFLOW_JSON: JSON.stringify(require('./department-demo.json')),
        };
        execFileSync(process.execPath, ['scripts/seed-demo.js'], { cwd, env, stdio: 'inherit' });
        // Running twice verifies that repeat seeding is non-destructive.
        execFileSync(process.execPath, ['scripts/seed-demo.js'], { cwd, env, stdio: 'inherit' });
        const child = spawn(process.execPath, ['server.js'], { cwd, env, stdio: 'inherit' });
        let stopping = false;
        function stop() { stopping = true; child.kill(); }
        process.once('SIGTERM', stop);
        process.once('SIGINT', stop);
        try {
            const [code] = await once(child, 'exit');
            process.exitCode = stopping ? 0 : code ?? 1;
        } finally {
            process.removeListener('SIGTERM', stop);
            process.removeListener('SIGINT', stop);
        }
    } finally {
        if (portFile) fs.rmSync(portFile, { force: true });
        await mongo.stop();
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
