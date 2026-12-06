import { useState } from 'react';
import api from '../services/api';
import '../pages/DepartmentWorkspace.css';

export default function DepartmentOutcome({ complaint, onUpdate }) {
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [reason, setReason] = useState('');
    const summary = complaint.workflowSummary;
    if (!summary) return null;

    async function act(action) {
        setBusy(true);
        setError('');
        try {
            const path = '/department-work/' + complaint._id;
            const { data } = await api.get(path);
            await api.post(path + '/' + action, { version: data.version, note: reason });
            setReason('');
            await onUpdate();
        } catch (failure) { setError(failure.response?.data?.message || 'Unable to update this case.'); }
        finally { setBusy(false); }
    }
    const canReopen = complaint.status === 'Resolved' && ['citizen_review', 'closed'].includes(summary.state);

    return <section className="dw-citizen" aria-label="Department case progress">
        <small>CivicConnect case progress{summary.demo && ' · Demo'}</small>
        <strong>{complaint.status === 'Withdrawn' ? 'Withdrawn' : summary.label}</strong>
        <span>Accountable department · {summary.department || 'No department has accepted'}</span>
        {summary.referenceStatus === 'unverified' && <span>External reference supplied, verification pending.</span>}
        {summary.pendingDepartment && complaint.status !== 'Withdrawn' && <span>Awaiting acceptance: {summary.pendingDepartment}</span>}
        {(summary.citizenUpdate || summary.needsInformation) && <p>{summary.citizenUpdate || summary.needsInformation}</p>}
        {canReopen && <p>{summary.state === 'closed' ? 'You confirmed the outcome. You can reopen this case if the issue returns.' : 'Confirm the outcome or reopen this case if more work is needed.'}</p>}
        {summary.needsInformation && complaint.status === 'In Progress' && <form onSubmit={event => { event.preventDefault(); act('reply_information'); }}>
            <label>Private reply<textarea required maxLength={1500} value={reason} onChange={event => setReason(event.target.value)} /></label>
            <button type="submit" disabled={busy || !reason.trim()}>Send reply</button>
        </form>}
        {summary.state === 'citizen_review' && canReopen && <button className="dw-primary" type="button" disabled={busy} onClick={() => act('confirm')}>Confirm outcome</button>}
        {canReopen && <details><summary>Reopen case</summary><form onSubmit={event => { event.preventDefault(); act('reopen'); }}>
            <label>Reason for reopening<textarea required maxLength={1500} value={reason} onChange={event => setReason(event.target.value)} /></label>
            <button type="submit" disabled={busy || !reason.trim()}>Reopen case</button>
        </form></details>}
        {busy && <p role="status">Updating case…</p>}
        {error && <p role="alert" className="dw-warning">{error}</p>}
    </section>;
}
