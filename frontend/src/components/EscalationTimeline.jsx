export default function EscalationTimeline({ escalationLevel = 1, status }) {
    return <p className="text-sm text-slate-300">{status}{escalationLevel > 1
        ? ' - Historical internal escalation level ' + escalationLevel : ' - No historical escalation level'}</p>;
}
