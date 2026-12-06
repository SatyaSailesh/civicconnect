import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import DashboardLayout from '../layouts/DashboardLayout';
import DepartmentCase from '../components/DepartmentCase';
import DepartmentTeam from '../components/DepartmentTeam';
import { useAuth } from '../context/auth';
import api from '../services/api';
import { adminQueues, staffQueues, inQueue, stage, isRestricted, deadlines, clockNames, formatDate, locationSummary, nextStep } from './departmentQueue';
import './DepartmentWorkspace.css';

export default function DepartmentWorkspace() {
    const { user } = useAuth();
    const admin = user?.role === 'admin';
    const [params, setParams] = useSearchParams();
    const team = admin && params.get('view') === 'team';
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [updated, setUpdated] = useState('');
    const [query, setQuery] = useState('');
    const [queue, setQueue] = useState('');
    const [status, setStatus] = useState('');
    const [dept, setDept] = useState('');
    const requestId = useRef(0);
    const backRef = useRef(null);
    const lastSelected = useRef('');
    const refresh = useCallback(async () => {
        const id = ++requestId.current;
        setLoading(true);
        try {
            const [work, staff] = await Promise.all([api.get('/department-work'), admin && api.get('/department-work/staff')]);
            if (id !== requestId.current) return;
            setData({ ...work.data, accounts: staff?.data || [] });
            setError('');
            setUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        } catch (failure) {
            if (id !== requestId.current) return;
            setError(failure.response?.data?.message || 'Could not load the workspace. Refresh to retry.');
            if ([401, 403].includes(failure.response?.status)) setData(null);
        } finally { if (id === requestId.current) setLoading(false); }
    }, [admin]);
    useEffect(() => {
        const timer = setTimeout(refresh, 0);
        return () => clearTimeout(timer);
    }, [refresh]);
    const all = data?.cases || [];
    const queues = admin ? adminQueues : staffQueues;
    const departments = new Map();
    all.forEach(item => [item.owner, item.offer?.policy].filter(Boolean).forEach(q => departments.set(q.id, q.label)));
    const cases = all.filter(item => inQueue(item, queue) && (!status || item.status === status) &&
        (!dept || item.owner?.id === dept || item.offer?.policy.id === dept) &&
        [item.complaintId, item.title, item.category, item.description, item.location, item.owner?.label, item.categoryDetails?.applicationReference, item.categoryDetails?.serviceName]
            .join(' ').toLowerCase().includes(query.trim().toLowerCase()));
    const selected = cases.find(item => item._id === params.get('case'));
    const active = selected || cases[0];
    const filtered = Boolean(query || queue || status || dept);
    const title = team ? 'Team & Access' : admin ? 'Department Operations' : 'My Assignments';
    function clear() { setQuery(''); setQueue(''); setStatus(''); setDept(''); }
    function choose(item) {
        lastSelected.current = item._id;
        setParams({ case: item._id });
        if (window.matchMedia('(max-width: 900px)').matches) requestAnimationFrame(() => {
            backRef.current?.focus(); window.scrollTo({ top: 0, behavior: 'instant' });
        });
    }
    function back() {
        const id = lastSelected.current || selected?._id;
        setParams({});
        requestAnimationFrame(() => document.getElementById('case-' + id)?.focus());
    }
    const alerted = all.filter(item => inQueue(item, 'Overdue') && item.events?.some(entry => entry.recipient && deadlines(item).some(([, clock]) => clock.id === entry.clockId)));
    return <DashboardLayout workspace={title}><div className={'dw-page' + (selected && !team ? ' dw-selected' : '')}>
        <header className="dw-page-head"><div><h1>{title}</h1><p>{team ? 'Manage staff accounts, memberships and permissions.' : admin ? 'Route cases, assign staff and review department work.' : 'Accept assignments and follow up on work in your queues.'}</p></div>
            {admin && <button onClick={() => { const next = new URLSearchParams(params); if (team) next.delete('view'); else next.set('view', 'team'); setParams(next); }}>{team ? '← Department Operations' : 'Team & Access'}</button>}</header>
        {error && <p role="alert" className="dw-warning">{error} <button onClick={refresh}>Retry</button></p>}
        {!data ? !error && <p role="status">Loading workspace…</p> : team ? <DepartmentTeam accounts={data.accounts} data={data} refresh={refresh} /> : <>
            <div className="dw-list-tools"><section className="dw-metrics" aria-label="Work queues">{queues.map(label =>
                <button key={label} aria-pressed={queue === label} onClick={() => setQueue(queue === label ? '' : label)}><strong>{all.filter(item => inQueue(item, label)).length}</strong><span>{label}</span></button>)}</section>
            <div className="dw-toolbar"><label>Search cases<input type="search" value={query} placeholder="Tracking ID, title or keyword" onChange={e => setQuery(e.target.value)} /></label>
                <label>Complaint status<select value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>{['Pending', 'In Progress', 'Resolved', 'Withdrawn', 'Rejected'].map(s => <option key={s}>{s}</option>)}</select></label>
                <label>Department<select aria-label="Department" value={dept} onChange={e => setDept(e.target.value)}><option value="">All departments</option>{[...departments].map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label>
                <button disabled={loading} onClick={refresh}>{loading ? 'Refreshing…' : 'Refresh'}</button></div>
                <div className="dw-results"><span aria-live="polite">{cases.length} {cases.length === 1 ? 'case' : 'cases'}{queue && ' · ' + queue}</span>
                {filtered && <button onClick={clear}>Clear filters</button>}<small role="status">{loading ? 'Updating…' : 'Updated ' + updated}</small></div>
            {alerted.length > 0 && <details className="dw-alerts"><summary>{alerted.length} overdue escalation alerts</summary>{alerted.map(item => <button key={item._id} onClick={() => { clear(); choose(item); }}>Review {item.complaintId}</button>)}</details>}</div>
            {!cases.length ? <section className="dw-surface dw-empty"><h2>{filtered ? 'No matching cases' : 'Your queue is clear'}</h2><p>{filtered ? 'Adjust your search or clear the filters.' : 'Cases appear here when they are available to your account.'}</p></section> :
            <div className="dw-grid"><section className="dw-list" aria-label="Cases">{cases.map(item => {
                const due = deadlines(item)[0];
                return <button id={'case-' + item._id} key={item._id} className="dw-case" aria-pressed={item._id === active?._id} onClick={() => choose(item)}>
                    <span className="dw-row"><span className="dw-id">{item.complaintId}</span><span className="dw-badge">{item.status}</span></span>
                    <strong>{item.title}</strong><small>{item.category}{isRestricted(item) && ' · Restricted access'}</small>
                    <span className="dw-stage">{item.offer && item.owner ? 'Transfer awaiting acceptance' : stage(item)}</span>
                    <small>{item.owner?.label || item.offer?.policy.label || (item.reviewReason ? 'Administrator routing queue' : 'No accountable department')}</small>
                    {!admin && <small>{locationSummary(item) && locationSummary(item) + ' · '}{nextStep(item)}</small>}
                    {due && <small className={inQueue(item, 'Overdue') ? 'dw-warning' : ''}>{inQueue(item, 'Overdue') ? 'Overdue' : clockNames[due[0]] + ' due'} · {formatDate(due[1].dueAt)}</small>}
                </button>;
            })}</section><div className="dw-detail-wrap"><button className="dw-back" ref={backRef} onClick={back}>← Back to cases</button>
                {active && <DepartmentCase key={active._id} item={active} queues={data.queues} onChange={refresh} />}</div></div>}
        </>}</div></DashboardLayout>;
}
