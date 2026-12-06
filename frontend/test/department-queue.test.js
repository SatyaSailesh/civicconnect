import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminQueues, staffQueues, inQueue, nextStep, stage } from '../src/pages/departmentQueue.js';

const offer = { policy: { label: 'Receiving department' } };
const active = { status: 'In Progress', state: 'active', owner: { id: 'source' }, assignee: 'staff', rights: { work: true } };

test('department offers, individual acceptance, and unassigned ownership are distinct queues', () => {
    const transfer = { ...active, offer };
    assert.equal(inQueue(transfer, 'Awaiting department acceptance'), true);
    assert.equal(inQueue(transfer, 'Awaiting staff acceptance'), false);
    assert.equal(inQueue(transfer, 'Awaiting acceptance'), false);
    assert.equal(inQueue({ ...transfer, rights: { acceptDepartment: true } }, 'Awaiting acceptance'), true);
    assert.equal(inQueue({ ...active, state: 'staff_offered' }, 'Awaiting acceptance'), true);
    assert.equal(inQueue({ ...active, state: 'unassigned', assignee: null }, 'Unassigned'), true);
    assert.equal(inQueue({ ...active, state: 'review' }, 'Awaiting review'), true);
});
test('terminal complaints never contribute to active queues, including stale overdue clocks', () => {
    for (const status of ['Resolved', 'Withdrawn', 'Rejected']) {
        const ended = { ...active, status, offer, clocks: { resolution: { dueAt: '2020-01-01' } } };
        for (const queue of [...adminQueues, ...staffQueues]) assert.equal(inQueue(ended, queue), false);
    }
    assert.equal(inQueue({ ...active, clocks: { resolution: { dueAt: '2020-01-01' } } }, 'Overdue'), true);
});
test('legacy and reoffered cases describe the actual enrollment state', () => {
    assert.equal(stage({ status: 'Resolved' }), 'Outside department workflow');
    assert.equal(nextStep({ status: 'Resolved' }), 'No further department action.');
    assert.equal(stage({ state: 'routing_review', offer }), 'Awaiting department acceptance');
});
