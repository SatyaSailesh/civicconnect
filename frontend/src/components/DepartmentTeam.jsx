import { useEffect, useRef, useState } from 'react';
import api from '../services/api';
import { isOpen } from '../pages/departmentQueue';

const specializations = ['Field Technician', 'Case Officer', 'Restricted Reviewer'];
const grants = { dispatch: 'Dispatch cases', work: 'Work assignments', review: 'Review completion', expense: 'Approve expenses', restricted: 'Access restricted cases' };
const endpoint = '/department-work/staff';

function Editor({ account, queues, onClose, onSaved }) {
    const dialog = useRef(null);
    const [memberships, setMemberships] = useState(account?.memberships || []);
    const [visible, setVisible] = useState(false);
    const [confirm, setConfirm] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
        const node = dialog.current;
        const trigger = document.activeElement;
        node.showModal();
        return () => { node.close(); trigger?.focus(); };
    }, []);
    function toggle(id, capability) {
        const current = memberships.find(row => row.department === id)?.capabilities || [];
        const next = current.includes(capability) ? current.filter(value => value !== capability) : [...current, capability];
        setMemberships([...memberships.filter(row => row.department !== id), ...(next.length ? [{ department: id, capabilities: next }] : [])]);
    }
    function changes(payload) {
        const list = [];
        if (account?.active !== payload.active && account) list.push(payload.active ? 'Activate this account' : 'Deactivate this account and end staff access');
        if (account?.isApproved !== payload.isApproved && account) list.push(payload.isApproved ? 'Approve sign-in' : 'Remove approval for sign-in');
        for (const queue of queues) {
            for (const [key, label] of Object.entries(grants)) {
                const before = Boolean(account?.memberships.find(row => row.department === queue.id)?.capabilities.includes(key));
                const after = Boolean(memberships.find(row => row.department === queue.id)?.capabilities.includes(key));
                if (before !== after && (account || key === 'restricted')) list.push(queue.label + ' · ' + (after ? 'Grant ' : 'Remove ') + label.toLowerCase());
            }
        }
        return list;
    }
    async function save(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const values = Object.fromEntries(new FormData(form));
        const payload = { ...values, memberships, isApproved: values.isApproved === 'on', active: values.active === 'on' };
        const diff = changes(payload);
        if (diff.length && !confirm) { setConfirm(diff); return; }
        setBusy(true);
        setError('');
        try {
            if (account) await api.patch(endpoint + '/' + account._id, payload);
            else await api.post(endpoint, payload);
            await onSaved(account ? 'Staff account updated.' : 'Staff account created.');
        } catch (failure) { setError(failure.response?.data?.message || 'Could not save. Your entries are still here.'); setConfirm(null); }
        finally { setBusy(false); }
    }
    return <dialog ref={dialog} className="dw-dialog" aria-labelledby="team-editor-title" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
        <form onSubmit={save}>
            <header className="dw-dialog-head"><div><small>Team &amp; Access</small><h2 id="team-editor-title">{confirm ? 'Confirm access changes' : account ? 'Edit staff account' : 'Create staff account'}</h2></div>
                <button type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}>×</button></header>
            <div hidden={Boolean(confirm)} className="dw-dialog-body">
                <fieldset><legend>Account information</legend><div className="dw-pair">
                    <label>Name<input name="name" required maxLength={100} pattern=".*\S.*" defaultValue={account?.name} /></label>
                    <label>Email<input name="email" type="email" required maxLength={254} defaultValue={account?.email} /></label>
                </div>{!account && <label>Temporary password <small>At least 12 characters, up to 72 bytes.</small><span className="dw-password"><input name="password" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={12} onInput={e => e.target.setCustomValidity(new TextEncoder().encode(e.target.value).length > 72 ? 'Use up to 72 bytes.' : '')} />
                    <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>{visible ? 'Hide' : 'Show'}</button></span></label>}</fieldset>
                <fieldset><legend>Specialization</legend><label>Staff specialization<select name="staffLabel" defaultValue={account?.staffLabel || 'Case Officer'}>{specializations.map(value => <option key={value}>{value}</option>)}</select></label><small>Access comes from the capabilities selected below.</small></fieldset>
                <fieldset><legend>Departments and capabilities</legend><small>Select a capability to add membership in that department.</small>
                    {queues.map(q => <details key={q.id} className="dw-grants"><summary>{q.label} <span>{memberships.find(row => row.department === q.id)?.capabilities.length || 0} selected</span></summary>
                        {Object.entries(grants).filter(([key]) => key !== 'restricted' || q.categories.some(c => ['Scam', 'Corruption'].includes(c)) || memberships.find(row => row.department === q.id)?.capabilities.includes(key)).map(([key, label]) => <label className={'dw-check ' + (key === 'restricted' ? 'dw-sensitive' : '')} key={key}><input type="checkbox" checked={Boolean(memberships.find(row => row.department === q.id)?.capabilities.includes(key))} onChange={() => toggle(q.id, key)} />{label}</label>)}
                    </details>)}</fieldset>
                <fieldset><legend>Approval and account status</legend><div className="dw-pair"><label className="dw-check"><input name="isApproved" type="checkbox" defaultChecked={account?.isApproved} />Approved for access</label><label className="dw-check"><input type="checkbox" name="active" defaultChecked={account?.active ?? true} />Account active</label></div></fieldset>
            </div>
            {confirm && <section className="dw-dialog-body" role="alert"><p>These changes take effect when you confirm.</p><ul>{confirm.map(change => <li key={change}>{change}</li>)}</ul></section>}
            {error && <p role="alert" className="dw-warning">{error}</p>}
            <footer><button type="button" disabled={busy} onClick={() => confirm ? setConfirm(null) : onClose()}>{confirm ? 'Back to editing' : 'Cancel'}</button>
                <button className="dw-primary" disabled={busy}>{busy ? 'Saving…' : confirm ? 'Confirm changes' : account ? 'Save changes' : 'Create account'}</button></footer>
        </form>
    </dialog>;
}

export default function DepartmentTeam({ accounts, data, refresh }) {
    const [editor, setEditor] = useState(undefined);
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('');
    const [notice, setNotice] = useState('');
    const label = id => data.queues.find(q => q.id === id)?.label || id;
    const filtered = accounts.filter(a => (!status || (status === 'inactive' ? !a.active : !a.isApproved)) &&
        [a.name, a.email, a.staffLabel, ...a.memberships.map(m => label(m.department))].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
    const counts = new Map();
    for (const item of data.cases) if (isOpen(item) && item.assignee) counts.set(item.assignee, (counts.get(item.assignee) || 0) + 1);
    return <section className="dw-surface">
        <div className="dw-row dw-section-head"><h2>Staff directory</h2><button className="dw-primary" onClick={() => setEditor(null)}>Create staff account</button></div>
        <div className="dw-toolbar"><label>Search team<input type="search" placeholder="Name, email or department" value={search} onChange={e => setSearch(e.target.value)} /></label><label>Account status<select value={status} onChange={e => setStatus(e.target.value)}><option value="">All accounts</option><option value="inactive">Inactive</option><option value="pending">Awaiting approval</option></select></label><small>{filtered.length} shown</small></div>
        {notice && <p role="status" className="dw-feedback">{notice}</p>}
        {filtered.length === 0 && <p className="dw-empty">No staff accounts match this view.</p>}
        {filtered.map(a => <article className="dw-member" key={a._id}><div><strong>{a.name}</strong><small>{a.staffLabel} · {a.email}</small></div>
            <div>{a.memberships.map(m => label(m.department)).join(', ') || 'No departments'}<small>{counts.get(a._id) || 0} active assignments</small></div>
            <div className="dw-badges"><span className="dw-badge">{a.isApproved ? 'Approved' : 'Awaiting approval'}</span><span className={'dw-badge ' + (a.active ? 'dw-green' : '')}>{a.active ? 'Active' : 'Inactive'}</span></div>
            <button aria-label={'Edit ' + a.name} onClick={() => setEditor(a)}>Edit</button></article>)}
        {editor !== undefined && <Editor queues={data.queues} account={editor} onClose={() => setEditor(undefined)} onSaved={async message => { setEditor(undefined); setNotice(message); await refresh(); }} />}
    </section>;
}
