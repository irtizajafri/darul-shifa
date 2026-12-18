import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, CheckCircle2, Monitor, RefreshCw, Search, Shield, ShieldOff, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { API_BASE_URL } from '../../config';
import { confirmDialog } from '../../components/ui/ConfirmDialog';
import './ConnectedDevices.scss';

// Super Admin → Connected PCs (owner, 2026-11-20): every PC that has used the
// HMS, by IP — online now (seen in the last 3 minutes), last user, MAC — and
// Allow / Block for each. "Approved PCs only" makes a new PC wait until it's
// allowed here. The server and the PC you are on can never be blocked.

const API = `${API_BASE_URL}/api/devices`;
// Printer setup by script (migration 087; IT page → counter-printers / server-printers).
const PRINT_SETUP = { 'counter-done': 'Counter ready — server-printers pending', ready: 'Printer ready', failed: 'Printer problem' };
const fmtWhen = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
function ago(d, now) {
  const s = Math.max(0, Math.round((now - new Date(d).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} days ago`;
}
const STATUS = { allowed: 'Allowed', blocked: 'Blocked', pending: 'Waiting approval' };

async function call(path, method = 'GET', body) {
  const res = await fetch(`${API}${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j?.ok === false) throw new Error(j?.message || 'Request failed');
  return j.data;
}

export default function ConnectedDevices() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const [q, setQ] = useState('');
  const [names, setNames] = useState({});
  // Direct printing (migration 084): each PC's thermal / normal printer as the
  // server sees it; the server's own printer list is offered to pick from.
  const [prn, setPrn] = useState({});
  const [serverPrinters, setServerPrinters] = useState([]);
  useEffect(() => {
    fetch(`${API_BASE_URL}/api/print/printers`)
      .then((r) => r.json())
      .then((j) => setServerPrinters(Array.isArray(j?.data) ? j.data : []))
      .catch(() => {});
  }, []);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const d = await call('');
      setData(d);
    } catch (e) {
      if (!quiet) toast.error(e.message);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => load(true), 20000);
    return () => clearInterval(t);
  }, [load]);

  const now = data ? new Date(data.now).getTime() : Date.now();
  const devices = useMemo(() => {
    const list = data?.devices || [];
    const t = q.trim().toLowerCase();
    return t ? list.filter((d) => [d.ip, d.name, d.macAddress, d.lastUserName, d.lastUserEmail].some((v) => String(v || '').toLowerCase().includes(t))) : list;
  }, [data, q]);
  const counts = useMemo(() => {
    const list = data?.devices || [];
    return {
      online: list.filter((d) => d.online).length,
      total: list.length,
      blocked: list.filter((d) => d.status === 'blocked').length,
      pending: list.filter((d) => d.status === 'pending').length,
    };
  }, [data]);

  const update = async (d, patch, okMsg) => {
    setBusy(d.id);
    try {
      await call(`/${d.id}`, 'PUT', patch);
      if (okMsg) toast.success(okMsg);
      await load(true);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };
  const label = (d) => d.name || d.ip;
  const block = async (d) => {
    const ok = await confirmDialog({ title: `Block ${label(d)}?`, message: `HMS stops working on this PC (${d.ip}) — no login either. Anyone logged in now is signed out.`, confirmLabel: 'Block', danger: true });
    if (ok) update(d, { status: 'blocked' }, `${label(d)} blocked`);
  };
  const allow = (d) => update(d, { status: 'allowed' }, `${label(d)} allowed`);
  const toggleProtect = (d) => update(d, { protected: !d.protected }, d.protected ? 'Protection hata di' : `${label(d)} is protected — it is never blocked`);
  const saveName = (d) => {
    const v = names[d.id];
    if (v === undefined || v === (d.name || '')) return;
    update(d, { name: v }, 'Name saved');
  };
  const savePrinter = (d, key) => {
    const v = prn[d.id]?.[key];
    if (v === undefined || v.trim() === (d[key] || '')) return;
    update(d, { [key]: v.trim() }, v.trim() ? 'Printer saved' : 'Printer removed — this PC will show the print dialog');
  };
  const forget = async (d) => {
    const ok = await confirmDialog({ title: `Remove ${label(d)} from the list?`, message: 'It is only removed from the list. If this PC opens HMS again it comes back into the list.', confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    setBusy(d.id);
    try { await call(`/${d.id}`, 'DELETE'); await load(true); } catch (e) { toast.error(e.message); } finally { setBusy(null); }
  };
  const toggleApproval = async () => {
    const on = !data.approvalMode;
    const ok = await confirmDialog(on
      ? { title: 'Approved PCs only?', message: `After this, a NEW PC cannot run HMS until you "Allow" it here. PCs already "Allowed" in the list keep working. This PC (${data.myIp}) and the server are always allowed.`, confirmLabel: 'Turn on' }
      : { title: 'Turn approval off?', message: 'Every new PC can run HMS straight away again (blocked PCs stay blocked).', confirmLabel: 'Turn off' });
    if (!ok) return;
    try { await call('/settings', 'PUT', { approvalMode: on }); toast.success(on ? 'Approved PCs only now' : 'Approval off'); await load(true); } catch (e) { toast.error(e.message); }
  };

  return (
    <div className="cpc">
      <div className="cpc__head">
        <div>
          <h1><Monitor size={20} /> Connected PCs</h1>
          <p>Every PC that runs HMS. Online = seen in the last 3 minutes. HMS does not run on a blocked PC.</p>
        </div>
        <button type="button" className="cpc__btn" onClick={() => load()} disabled={loading}><RefreshCw size={14} /> Refresh</button>
      </div>

      {data && (
        <>
          <div className="cpc__stats">
            <div><span>Online now</span><b className="cpc__on">{counts.online}</b></div>
            <div><span>Total PCs</span><b>{counts.total}</b></div>
            <div><span>Blocked</span><b className={counts.blocked ? 'cpc__bad' : ''}>{counts.blocked}</b></div>
            <div><span>Waiting for approval</span><b className={counts.pending ? 'cpc__warn' : ''}>{counts.pending}</b></div>
            <div><span>This PC</span><b className="cpc__mono">{data.myIp}</b></div>
          </div>

          <div className={`cpc__mode${data.approvalMode ? ' cpc__mode--on' : ''}`}>
            <div>
              <b>Approved PCs only: {data.approvalMode ? 'ON' : 'OFF'}</b>
              <span>{data.approvalMode ? 'A new PC goes to "Waiting for approval" — HMS does not run on it until it is allowed.' : 'Right now every new PC can run HMS straight away.'}</span>
              {data.guardOff && <span className="cpc__bad">DEVICE_GUARD=off on the server — blocking is not working right now.</span>}
            </div>
            <button type="button" className="cpc__btn" onClick={toggleApproval}>{data.approvalMode ? 'Turn off' : 'Turn on'}</button>
          </div>

          <div className="cpc__card">
            <label className="cpc__search">
              <Search size={14} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by IP, name, MAC or user" aria-label="Search PCs" />
            </label>
            <div className="table-wrap">
              <table className="cpc__table">
                <thead>
                  <tr><th>Online</th><th>PC name</th><th>IP</th><th>MAC</th><th>Last user</th><th>Last seen</th><th>First seen</th><th className="r">Calls</th><th title="Thermal & Save and Save & Print go straight to these printers — empty = print dialog">Printers</th><th>Access</th><th /></tr>
                </thead>
                <tbody>
                  {!devices.length && <tr><td colSpan={11} className="cpc__empty">{q ? 'Nothing found.' : 'No PC recorded yet.'}</td></tr>}
                  {devices.map((d) => {
                    const locked = d.isServer || d.isMe || d.protected;
                    return (
                      <tr key={d.id} className={d.status === 'blocked' ? 'is-blocked' : d.status === 'pending' ? 'is-pending' : ''}>
                        <td className="nowrap">
                          <span className={`cpc__dot${d.online ? ' cpc__dot--on' : ''}`} aria-hidden="true" />
                          <span className="cpc__muted">{d.online ? 'Online' : ago(d.lastSeenAt, now)}</span>
                        </td>
                        <td>
                          <input
                            className="cpc__name"
                            value={names[d.id] ?? d.name ?? ''}
                            placeholder="enter a name"
                            onChange={(e) => setNames((n) => ({ ...n, [d.id]: e.target.value }))}
                            onBlur={() => saveName(d)}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                            aria-label={`Name for ${d.ip}`}
                          />
                        </td>
                        <td className="cpc__mono">
                          {d.ip}
                          <div className="cpc__tags">
                            {d.isServer && <span className="cpc__tag cpc__tag--server">Server</span>}
                            {d.isMe && <span className="cpc__tag cpc__tag--me">This PC</span>}
                            {d.protected && <span className="cpc__tag cpc__tag--prot">Protected</span>}
                          </div>
                        </td>
                        <td className="cpc__mono cpc__muted">{d.macAddress || '—'}</td>
                        <td>{d.lastUserName || '—'}{d.lastUserEmail && d.lastUserEmail !== d.lastUserName ? <div className="cpc__muted">{d.lastUserEmail}</div> : null}</td>
                        <td className="nowrap">{fmtWhen(d.lastSeenAt)}</td>
                        <td className="nowrap cpc__muted">{fmtWhen(d.firstSeenAt)}</td>
                        <td className="r">{Number(d.requestCount || 0).toLocaleString()}</td>
                        <td>
                          <div className="cpc__printers">
                            {[['thermalPrinter', 'Thermal'], ['normalPrinter', 'Normal']].map(([key, lbl]) => (
                              <label key={key} className="cpc__prn">
                                <span>{lbl}</span>
                                <input
                                  list="cpc-server-printers"
                                  value={prn[d.id]?.[key] ?? d[key] ?? ''}
                                  placeholder="print dialog"
                                  onChange={(e) => setPrn((m) => ({ ...m, [d.id]: { ...m[d.id], [key]: e.target.value } }))}
                                  onBlur={() => savePrinter(d, key)}
                                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                  aria-label={`${lbl} printer for ${d.ip}`}
                                />
                              </label>
                            ))}
                            {d.printSetup && (
                              <div className={`cpc__prn-status cpc__prn-status--${d.printSetup}`} title={d.printNote || ''}>
                                {PRINT_SETUP[d.printSetup] || d.printSetup}
                                {d.printSetup !== 'ready' && d.printNote ? ` — ${d.printNote}` : ''}
                              </div>
                            )}
                          </div>
                        </td>
                        <td><span className={`cpc__pill cpc__pill--${d.status}`}>{STATUS[d.status] || d.status}</span></td>
                        <td>
                          <div className="cpc__actions">
                          {d.status !== 'allowed' && (
                            <button type="button" className="cpc__btn cpc__btn--sm cpc__btn--ok" onClick={() => allow(d)} disabled={busy === d.id}><CheckCircle2 size={13} /> Allow</button>
                          )}
                          {d.status === 'allowed' && !locked && (
                            <button type="button" className="cpc__btn cpc__btn--sm cpc__btn--bad" onClick={() => block(d)} disabled={busy === d.id}><Ban size={13} /> Block</button>
                          )}
                          {!d.isServer && (
                            <button type="button" className="cpc__btn cpc__btn--sm" onClick={() => toggleProtect(d)} disabled={busy === d.id} title={d.protected ? 'Remove protection' : 'Protected: never blocked (e.g. the dev PC)'}>
                              {d.protected ? <ShieldOff size={13} /> : <Shield size={13} />}
                            </button>
                          )}
                          {!d.isMe && (
                            <button type="button" className="cpc__btn cpc__btn--sm" onClick={() => forget(d)} disabled={busy === d.id} title="Remove from list" aria-label={`Forget ${d.ip}`}><Trash2 size={13} /></button>
                          )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <datalist id="cpc-server-printers">
              {serverPrinters.map((p) => <option key={p} value={p} />)}
            </datalist>
            <p className="cpc__note">
              Printers: this PC's "Thermal & Save" and "Save & Print" go straight to these printers, with no dialog. Write the name exactly as the printer was added on the server (e.g. <code>\\RECEPTION1\THERMAL</code>). Leave empty for the print dialog.
            </p>
            <p className="cpc__note">This is only HMS access. Blocking the PC's internet and USB is done by the checklist (<code>/it/</code>) scripts.</p>
          </div>
        </>
      )}
      {!data && loading && <p className="cpc__empty">Loading…</p>}
    </div>
  );
}
