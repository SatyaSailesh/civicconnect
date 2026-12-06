import { lazy, Suspense, useEffect, useState } from 'react';
import api from '../services/api';
import { clockNames, deadlines, formatDate, isRestricted, locationSummary, nextStep, stage } from '../pages/departmentQueue';
const endpoint = '/department-work';
const InteractiveMap = lazy(() => import('./InteractiveMap'));
const message = failure => failure.response?.data?.message || 'Could not complete the request. Please retry.';
function ActionForm({ title, fields = [], submit, busy }) {
    const [preview, setPreview] = useState('');
    const [kind, setKind] = useState('');
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
    function selectFile(event) {
        const input = event.target;
        const file = input.files[0];
        const invalid = file && (file.type !== 'image/jpeg' || file.size > 1048576);
        input.setCustomValidity(invalid ? 'Choose a JPEG up to 1 MB.' : '');
        if (invalid) input.reportValidity();
        setPreview(file && !invalid ? URL.createObjectURL(file) : '');
    }
    return <form className="dw-action-form" onSubmit={event => { event.preventDefault(); submit(new FormData(event.currentTarget)); }}>
        <h4>{title}</h4>
        {fields.map(({ name, label, type = 'text', options, optional }) => <label key={name}>{label}
            {options ? <select name={name} required onChange={e => { if (['kind', 'decision'].includes(name)) setKind(e.target.value); }}><option value="">Choose…</option>{options.map(([value, caption]) =>
                <option key={value} value={value}>{caption}</option>)}</select>
                : type === 'textarea' ? <textarea name={name} required={!optional || (['information', 'approve'].includes(kind) && name === 'citizenUpdate')} disabled={name === 'citizenUpdate' && kind === 'return'} maxLength={1400} rows={2} />
                : <input name={name} type={type} required={!optional} onChange={type === 'file' ? selectFile : undefined} min={type === 'number' ? '0' : undefined}
                    step={type === 'number' ? '.01' : undefined} accept={type === 'file' ? 'image/jpeg' : undefined} />}
        </label>)}
        {preview && <img className="dw-preview" src={preview} alt="Selected completion evidence" />}<button className="dw-primary" disabled={busy} type="submit">Submit</button>
    </form>;
}
const noteField = (label = 'Internal reason') => ({ name: 'note', label, type: 'textarea' });
const citizenField = { name: 'citizenUpdate', label: 'Update visible to the reporting citizen', type: 'textarea', optional: true };

export default function CaseDetail({ item, queues, onChange }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [progress, setProgress] = useState(null);
    const [selected, setSelected] = useState('');
    const [showMap, setShowMap] = useState(false);
    const [candidates, setCandidates] = useState([]);
    const { rights, state, offer } = item;
    const dispatch = rights.dispatch && item.owner;
    const assignable = dispatch && ['unassigned', 'staff_offered', 'active', 'blocked'].includes(state);
    const actionable = ['Pending', 'In Progress'].includes(item.status);
    const working = rights.work && ['active', 'blocked'].includes(state);
    useEffect(() => {
        if (!assignable) return;
        let current = true;
        api.get(endpoint + '/' + item._id + '/assignees').then(({ data }) => { if (current) setCandidates(data); })
            .catch(failure => { if (current) setError(message(failure)); });
        return () => { current = false; };
    }, [item._id, item.version, assignable]);

    async function submit(action, formData) {
        setError('');
        setBusy(true);
        try {
            const values = Object.fromEntries(formData);
            const file = values.evidence;
            delete values.evidence;
            values.version = item.version;
            let body = values;
            if (file?.size) {
                body = new FormData();
                Object.entries(values).forEach(([key, value]) => body.append(key, value));
                body.append('evidence', file);
            }
            await api.post(endpoint + '/' + item._id + '/' + action, body, file?.size ? {
                onUploadProgress: e => setProgress(e.progress == null ? null : Math.round(e.progress * 100)),
            } : undefined);
            setNotice('Case updated.');
            setSelected('');
            await onChange();
        } catch (failure) {
            setError(message(failure));
            if (failure.response?.status === 409) await onChange();
        } finally { setBusy(false); setProgress(null); }
    }

    async function download() {
        try {
            const { data } = await api.get(endpoint + '/' + item._id + '/evidence', { responseType: 'blob' });
            const url = URL.createObjectURL(data);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'completion-evidence.jpg';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (failure) { setError(message(failure)); }
    }

    const queuesInMode = queues.filter(queue => Boolean(queue.demo) === item.demo);
    const options = queuesInMode.filter(queue => queue.id !== item.owner?.id && queue.categories.includes(item.category))
        .map(queue => [queue.id, queue.label + (queue.demo ? ' (demo)' : '')]);
    const routingBlocked = actionable && rights.offer && item.reviewReason && !item.owner && !offer && options.length === 0;
    const restricted = isRestricted(item);
    const primary = offer && rights.acceptDepartment ? 'accept_department' : rights.work && state === 'staff_offered' ? 'accept_staff'
        : rights.review && state === 'review' ? 'review' : rights.decideExpense ? 'decide_expense'
        : working ? 'update' : assignable && !item.assignee ? 'assign' : !item.owner && !offer ? 'offer' : '';
    const available = [];
    const action = (key, title, fields = []) => available.push({ key, title, fields });
    const directions = !item.locationNeedsReview && Number.isFinite(item.lat) && Math.abs(item.lat) <= 90 && Number.isFinite(item.lng) && Math.abs(item.lng) <= 180;
    const detailLabels = { serviceOffice: 'Issuing office / mandal', applicationDate: 'Application date', subtype: 'Issue', assetReference: 'Asset reference', serviceName: 'Service', channel: 'Channel',
        applicationReference: 'Application reference', approximateDate: 'Approximate date', departmentOrService: 'Office or service' };

    if (!offer && options.length > 0 && (rights.offer || (dispatch && !restricted)) && !['review', 'citizen_review', 'closed'].includes(state)) action('offer', item.owner ? 'Offer transfer' : 'Offer to department', [{ name: 'department', label: 'Receiving department', options }, noteField()]);
    if (offer && rights.acceptDepartment) action('accept_department', 'Accept department ownership');
    if (offer && rights.acceptDepartment) action('decline_department', 'Decline department offer', [noteField()]);
    if (offer && (rights.offer || dispatch)) action('cancel_offer', 'Cancel department offer', [noteField()]);
    if (assignable && candidates.some(candidate => candidate.id !== item.assignee)) action('assign', item.assignee ? 'Reassign staff' : 'Assign staff', [
                { name: 'staffId', label: 'Staff member', options: candidates.filter(candidate => candidate.id !== item.assignee).map(candidate => [candidate.id, candidate.name + ' · ' + candidate.label]) }, noteField()]);
    if (rights.work && state === 'staff_offered') action('accept_staff', 'Accept assignment');
    if (working) action('update', 'Record update', [{ name: 'kind', label: 'Update type', options: [
                ['progress', 'Progress'], ['blocker', 'Blocker'], ...(item.category === 'Public Service' ? [['information', 'Request information']] : [])] }, noteField('Internal note'), ...(restricted ? [] : [citizenField])]);
    if (working && !['pending', 'approved'].includes(item.estimate?.decision)) action('estimate', 'Request expense approval', [
                { name: 'amount', label: 'Estimated cost (₹)', type: 'number' }, noteField('Purpose')]);
    if (rights.decideExpense) action('decide_expense', 'Decide expense', [
                { name: 'decision', label: 'Decision', options: [['approved', 'Approve'], ['declined', 'Decline']] }, noteField()]);
    if (working && !offer && item.estimate?.decision !== 'pending') action('complete', 'Submit completion', [
                noteField(item.category === 'Infrastructure' ? 'Repair and verification note' : 'Internal outcome note'),
                ...(item.category !== 'Public Service' ? [{ name: 'evidence', label: 'Optional JPEG evidence (up to 1 MB)', type: 'file', optional: true }] : []),
                ...(item.estimate?.decision === 'approved' ? [{ name: 'actualExpense', label: 'Actual expense (₹)', type: 'number', optional: true },
                    { name: 'expenseReference', label: 'Private expense receipt reference', optional: true }] : [])]);
    if (rights.review && state === 'review') action('review', 'Review completion', [
                { name: 'decision', label: 'Decision', options: [['approve', 'Approve'], ['return', 'Return for more work']] }, noteField('Internal review feedback'), ...(restricted ? [] : [citizenField])]);
    const chosen = available.find(a => a.key === selected);
    const primaryAction = available.find(a => a.key === primary);
    const secondary = available.filter(a => a !== primaryAction);
    const actionButton = a => <button key={a.key} disabled={busy}
        aria-expanded={a.fields.length ? selected === a.key : undefined}
        className={a === primaryAction ? 'dw-primary' : ['decline_department', 'cancel_offer'].includes(a.key) ? 'dw-danger' : ''}
        onClick={() => {
            setError(''); setNotice('');
            if (a.fields.length) setSelected(selected === a.key ? '' : a.key);
            else submit(a.key, new FormData());
        }}>{a.title}</button>;
    const form = chosen && <ActionForm key={chosen.key} title={chosen.title} fields={chosen.fields} busy={busy} submit={data => submit(chosen.key, data)} />;
    return <article className="dw-surface dw-detail">
        <header><div className="dw-row"><span className="dw-id">{item.complaintId}</span><span className="dw-badge">{item.status}</span></div>
            <h2>{item.title}</h2><div className="dw-badges"><span>{item.category}</span>{restricted && <span className="dw-badge dw-sensitive">Restricted access</span>}{item.demo && <span className="dw-badge">Demo</span>}</div></header>
        <section className="dw-responsibility"><h3>Responsibility</h3><dl className="dw-pair">
            <div><dt>Accountable department</dt><dd>{item.owner?.label || (item.reviewReason ? 'CivicConnect administrator routing queue' : 'No department has accepted')}</dd></div>
            <div><dt>Assigned staff</dt><dd>{item.assigneeName || (item.assignee ? 'Assigned staff member' : (rights.viewOffer || rights.acceptDepartment) && !rights.dispatch && item.owner ? 'Outside this routing brief' : 'Unassigned')}</dd></div>
            <div><dt>Workflow stage</dt><dd>{stage(item)}</dd></div>
            {item.routingStatus && <div><dt>Routing status</dt><dd>{({ review: 'Under review', suggested: 'Department suggested', routed: 'Routed', assigned: 'Assigned' })[item.routingStatus]}</dd></div>}
            {deadlines(item).map(([key, clock]) => <div key={key}><dt>{clockNames[key]} deadline</dt><dd className={Date.parse(clock.dueAt) < Date.now() ? 'dw-warning' : ''}>{Date.parse(clock.dueAt) < Date.now() && 'Overdue · '}{formatDate(clock.dueAt)}{clock.escalatedAt && (clock.configurationIssue ? ' · Administrator action required' : ' · Internal alert recorded')}{clock.configurationIssue && <small>{clock.configurationIssue}</small>}</dd></div>)}
        </dl>
        {item.reviewReason && <p>{item.reviewReason}</p>}
        {offer && <p>Pending acceptance by <strong>{offer.policy.label}</strong>. {item.owner && item.owner.label + ' remains responsible until acceptance.'}</p>}
        {routingBlocked ? <div className="dw-next">
            <div><b>Next step</b> <span className="dw-warning">{queuesInMode.length
                ? `No ${item.category} department queue is configured for this ${item.demo ? 'demo' : 'live'} case.`
                : `No ${item.demo ? 'demo' : 'live'} department queues are configured.`}</span>
                <p>{item.demo ? 'Use the isolated demo backend with its synthetic department configuration, then refresh Department Operations.'
                    : <>Ask the server operator to configure an authorized receiving queue for {item.category} in <code>DEPARTMENT_WORKFLOW_JSON</code>, then refresh Department Operations. Verify the recipient before offering this case.</>}</p>
            </div>
        </div> : <div className="dw-next"><div><b>Next step</b> {nextStep(item)}</div>{actionable && primaryAction && actionButton(primaryAction)}</div>}
        {chosen && chosen === primaryAction && form}</section>
        <section><h3>Case information</h3>{item.description ? <p className="dw-wrap">{item.description}</p> : <small>Only the routing brief is available.</small>}
        <dl>{Object.entries(item.categoryDetails || {}).map(([key, value]) => typeof value === 'string' && value && detailLabels[key] &&
            <div key={key}><dt>{detailLabels[key]}</dt><dd>{value}</dd></div>)}</dl>
        {item.category !== 'Infrastructure' && item.location && <details><summary>Reported location</summary><p>{item.location}</p>{item.locationNote && <p>{item.locationNote}</p>}</details>}
        {item.category === 'Infrastructure' && <div className="dw-location"><h4>Location</h4>{item.location && <details><summary>{locationSummary(item)} · Full address</summary><p>{item.location}</p></details>}
            {item.locationNote && <p>Landmark · {item.locationNote}</p>}
            {directions ? <div className="dw-badges"><a className="dw-button" href={'https://www.google.com/maps/dir/?api=1&destination=' + item.lat + '%2C' + item.lng} target="_blank" rel="noreferrer">Open directions</a><button aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>{showMap ? 'Hide case map' : 'Show case map'}</button></div> : <small>Confirmed coordinates unavailable.</small>}
            {directions && showMap && <Suspense fallback={<p role="status">Loading map…</p>}><InteractiveMap complaints={[item]} /></Suspense>}</div>}</section>
        {item.feedback && <aside className="dw-feedback"><b>Review feedback</b><p>{item.feedback}</p></aside>}
        {actionable && !routingBlocked && (secondary.length > 0 || !primaryAction) && <section><h3>Workflow actions</h3><div className="dw-action-buttons">{secondary.map(actionButton)}</div>
            {!available.length && <small>{assignable && !item.assignee ? 'No eligible staff in this department.' : 'No action is available to your account at this stage.'}</small>}
            {chosen && chosen !== primaryAction && form}
        </section>}
        {(busy || notice) && <p role="status" className="dw-feedback">{busy ? progress == null ? 'Saving…' : 'Uploading evidence · ' + progress + '%' : notice}</p>}
        {error && <p role="alert" className="dw-warning">{error}</p>}
        {(item.estimate || item.completion || item.officialReceipt) && <section><h3>Review record</h3>
            {item.estimate && <p>Expense estimate · ₹{item.estimate.amountPaise / 100} · {item.estimate.decision}{item.estimate.actualPaise != null && ' · Actual ₹' + item.estimate.actualPaise / 100}{item.estimate.receiptReference && ' · Receipt ' + item.estimate.receiptReference}</p>}
            {item.completion && <p>Completion · {item.completion.note}</p>}
            {item.completion?.hasEvidence && (rights.offer || rights.review || rights.work) && <button onClick={download}>Download protected evidence</button>}
            {item.officialReceipt && <p>Unverified external reference · {item.officialReceipt.reference}</p>}</section>}
        {Boolean(item.events?.length) && <details className="dw-timeline"><summary>Internal timeline · {item.events.length} entries</summary><ol>{[...item.events].reverse().map((entry, index) =>
            <li key={index}><strong>{entry.action}</strong><small>{formatDate(entry.timestamp)}</small>{entry.note && <p className="dw-wrap">{entry.note}</p>}</li>)}</ol></details>}
    </article>;
}
