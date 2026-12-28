import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import useFilterState from '../../../hooks/useFilterState';

// Un-Presented Cheque List — filter first, then the report (owner,
// 2026-12-28). Voucher Date and Cheque Date ranges, each with its own tick:
// a range counts only while ticked, both ticked = both must match. Nothing
// ticked = the whole list, as before (owner chose this default, so an old
// un-presented cheque never hides behind this month's dates).

const pad = (n) => String(n).padStart(2, '0');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const firstOfMonth = () => `${localToday().slice(0, 8)}01`;

const fieldLabelStyle = { display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 600, color: '#334155', minWidth: 130, cursor: 'pointer' };
const rowStyle = { display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.85rem' };
const dateInputStyle = (on) => ({ width: '100%', padding: '0.4rem 0.6rem', border: '1px solid #94a3b8', borderRadius: 4, fontSize: '0.82rem', color: on ? '#1e293b' : '#94a3b8', background: on ? '#fff' : '#f1f5f9' });

function RangeRow({ label, on, setOn, from, setFrom, to, setTo }) {
  return (
    <div style={rowStyle}>
      <label style={fieldLabelStyle}>
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        {label}
      </label>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1 }}>
        <span style={{ fontSize: '0.75rem', color: '#64748b' }}>From</span>
        <div style={{ flex: 1 }}>
          <input type="date" value={from} disabled={!on} onChange={(e) => setFrom(e.target.value)} style={dateInputStyle(on)} aria-label={`${label} From`} />
        </div>
        <span style={{ fontSize: '0.75rem', color: '#64748b' }}>To</span>
        <div style={{ flex: 1 }}>
          <input type="date" value={to} disabled={!on} onChange={(e) => setTo(e.target.value)} style={dateInputStyle(on)} aria-label={`${label} To`} />
        </div>
      </div>
    </div>
  );
}

export default function UnpresentedChequeFilter() {
  const { entityType } = useParams();
  const navigate = useNavigate();

  const [useVoucher, setUseVoucher]   = useFilterState('useVoucher', false);
  const [voucherFrom, setVoucherFrom] = useFilterState('voucherFrom', firstOfMonth());
  const [voucherTo, setVoucherTo]     = useFilterState('voucherTo', localToday(), { follows: voucherFrom });
  const [useCheque, setUseCheque]     = useFilterState('useCheque', false);
  const [chequeFrom, setChequeFrom]   = useFilterState('chequeFrom', firstOfMonth());
  const [chequeTo, setChequeTo]       = useFilterState('chequeTo', localToday(), { follows: chequeFrom });

  const handleOk = (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    for (const [on, label, from, to, fromKey, toKey] of [
      [useVoucher, 'Voucher Date', voucherFrom, voucherTo, 'voucherFrom', 'voucherTo'],
      [useCheque, 'Cheque Date', chequeFrom, chequeTo, 'chequeFrom', 'chequeTo'],
    ]) {
      if (!on) continue;
      if (!from || !to) { toast.error(`Enter both ${label} From and To`); return; }
      if (from > to) { toast.error(`${label} From is after To`); return; }
      params.set(fromKey, from);
      params.set(toKey, to);
    }
    const qs = params.toString();
    navigate(`/accounts/${entityType}/reports/un-presented-cheque-list/view${qs ? `?${qs}` : ''}`);
  };

  return (
    <div style={{ padding: '2rem' }}>
      {/* Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', color: '#64748b', marginBottom: '1.25rem' }}>
        <button type="button" onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem' }}>
          <ArrowLeft size={13} /> Reports
        </button>
        <span>›</span>
        <span style={{ color: '#1e293b', fontWeight: 600 }}>Un-Presented Cheque List</span>
      </div>

      {/* Title */}
      <div style={{ fontWeight: 800, fontSize: '1.15rem', color: '#1e293b', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '1.5rem' }}>
        Un-Presented Cheque List
      </div>

      {/* Filter box — same look as Cheque Wise Voucher Summary */}
      <form onSubmit={handleOk} style={{ border: '2px solid #94a3b8', borderRadius: 6, overflow: 'hidden', maxWidth: 640, background: '#fff' }}>
        <div style={{ background: '#e2e8f0', borderBottom: '1px solid #94a3b8', padding: '0.4rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <AlertCircle size={14} color="#475569" />
          <span style={{ fontSize: '0.78rem', color: '#334155', fontWeight: 600 }}>Reports › Un-Presented Cheque List</span>
        </div>

        <div style={{ padding: '1.25rem 1.5rem 1rem' }}>
          <RangeRow label="Voucher Date" on={useVoucher} setOn={setUseVoucher} from={voucherFrom} setFrom={setVoucherFrom} to={voucherTo} setTo={setVoucherTo} />
          <RangeRow label="Cheque Date" on={useCheque} setOn={setUseCheque} from={chequeFrom} setFrom={setChequeFrom} to={chequeTo} setTo={setChequeTo} />

          <div style={{ fontSize: '0.74rem', color: '#64748b', marginBottom: '0.6rem' }}>
            Nothing ticked shows every un-presented cheque.
          </div>

          {/* Footer row — button right-aligned */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid #e2e8f0', paddingTop: '0.85rem', marginTop: '0.5rem' }}>
            <button
              type="submit"
              style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', background: '#334155', color: '#fff', border: 'none', borderRadius: 5, padding: '0.45rem 1.1rem', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', letterSpacing: '0.03em' }}
            >
              <AlertCircle size={13} /> Un-Presented Cheque List
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
