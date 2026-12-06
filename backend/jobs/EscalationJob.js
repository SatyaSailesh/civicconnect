const cron = require('node-cron');
const { escalateDepartmentWork } = require('./departmentEscalation');

async function runEscalation() {
    try { await escalateDepartmentWork(); }
    catch (error) { console.error('Department deadline check failed:', error.name); }
}

function startEscalationJob() {
    cron.schedule('0 * * * *', runEscalation);
    runEscalation();
}

module.exports = { startEscalationJob };
