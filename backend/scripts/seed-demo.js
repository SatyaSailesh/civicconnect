require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Complaint = require('../models/Complaint');

async function main() {
    const uri = process.env.MONGO_URI || '';
    // Explicitly refuse remote, production, or ambiguous targets. Never delete existing data.
    if (!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/civicconnect_demo(?:\?.*)?$/.test(uri)) {
        throw new Error('Demo seeding requires mongodb://127.0.0.1:<port>/civicconnect_demo');
    }
    await mongoose.connect(uri);
    await Promise.all([User.init(), Complaint.init()]);
    const password = await bcrypt.hash('Demo-password-2026!', 12);
    for (const [email, name, role, isApproved] of [
        ['citizen@example.test', 'Demo Citizen', 'citizen', true],
        ['other@example.test', 'Second Citizen', 'citizen', true],
        ['official@example.test', 'Demo Official', 'admin', true],
        ['pending@example.test', 'Pending Official', 'admin', false],
    ]) {
        await User.updateOne({ email }, { $setOnInsert: { email, name, password, role, isApproved, aadhaarVerified: false } }, { upsert: true });
    }
    const roles = [
        ['technician', 'Demo Technician', 'Field Technician', ['demo-electrical', 'demo-works'], ['work']],
        ['engineer', 'Demo Works Technician', 'Field Technician', ['demo-works'], ['work']],
        ['officer', 'Demo Case Officer', 'Case Officer', ['demo-services'], ['work']],
        ['dispatcher', 'Demo Dispatcher', 'Case Officer', ['demo-electrical', 'demo-works', 'demo-services'], ['dispatch', 'review', 'expense']],
        ['reviewer', 'Demo Restricted Reviewer', 'Restricted Reviewer', ['demo-restricted'], ['work', 'restricted']],
        ['ordinary', 'Demo General Case Officer', 'Case Officer', ['demo-restricted'], ['work', 'dispatch']],
    ];
    for (const [alias, name, staffLabel, departments, capabilities] of roles) {
        const email = alias + '@example.test';
        await User.updateOne({ email }, { $setOnInsert: { email, name, staffLabel, password, role: 'department_staff',
            isApproved: true, active: true, memberships: departments.map(department => ({ department, capabilities })) } }, { upsert: true });
    }
    const citizen = await User.findOne({ email: 'citizen@example.test' });
    for (const [title, status, isPublic] of [
        ['[Demo] Park footpath repair', 'Pending', false],
        ['[Demo] Waste collection request', 'In Progress', true],
        ['[Demo] Water tap repaired', 'Resolved', false],
    ]) {
        if (await Complaint.exists({ user: citizen._id, title })) continue;
        await Complaint.create({ user: citizen._id, title, status, isPublic,
            description: 'Synthetic portfolio demonstration. No real personal data.',
            category: 'Public Service', location: 'Demo Park, Example Road, Hyderabad',
            city: 'Hyderabad', lat: 17.385, lng: 78.4867,
            history: [{ action: 'Created', description: 'Synthetic demo complaint.', performedBy: 'Demo Citizen' },
                ...(status === 'Pending' ? [] : [{ action: status === 'Resolved' ? 'Complaint Resolved' : 'Status Updated', description: `Demo status: ${status}`, performedBy: 'Demo Official' }])],
        });
    }
    const workflowFixtures = [
        ['[Demo] Jubilee Hills streetlight', 'Infrastructure', { subtype: 'Streetlight', assetReference: 'DEMO-POLE-41' }],
        ['[Demo] MeeSeva certificate delay', 'Public Service', { serviceName: 'Demo residence certificate', channel: 'online', applicationReference: 'DEMO-MS-41' }],
        ['[Demo] Financial cyber scam', 'Scam', { channel: 'online', approximateDate: '2026-01-01' }],
        ['[Demo] Public-servant bribery allegation', 'Corruption', { departmentOrService: 'Synthetic office', approximateDate: '2026-01-01' }],
    ];
    for (const [title, category, categoryDetails] of workflowFixtures) {
        if (await Complaint.exists({ user: citizen._id, title })) continue;
        const site = category === 'Infrastructure' ? { location: 'Synthetic junction, Telangana', locationNote: 'Near demo library',
            lat: 17.43, lng: 78.41, city: 'Hyderabad', state: 'Telangana' } : {};
        await Complaint.create({ user: citizen._id, title, category, categoryDetails, ...site, isPublic: false, demoWorkflowCase: true,
            description: 'Synthetic Telangana demonstration. No actual authority, event or personal data.',
            history: [{ action: 'Submitted', description: 'Demo case received by CivicConnect.', performedBy: 'CivicConnect' }],
        });
    }
    console.log('Demo ready. Accounts: citizen@example.test, other@example.test, official@example.test, pending@example.test');
    console.log('Use the local sign-in details in docs/DEPARTMENT-STAFF-DEMO.md.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
