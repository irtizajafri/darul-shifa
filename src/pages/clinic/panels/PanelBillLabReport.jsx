import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { Printer, Save, X } from 'lucide-react';
import { confirmDialog } from '../../../components/ui/ConfirmDialog';
import { useAuthStore } from '../../../store/useAuthStore';
import { openPrintWindow, printHtml } from '../../../utils/printRelay';
import { API_BASE_URL } from '../../../config';
import { flagFor } from '../../lab/labApi';
import { buildPanelBillLabHtml } from './panelBillLabPrint';
import { fullPatientName } from '../../../utils/patientName';
import '../../lab/Lab.scss';

// Panels → Billing → Laboratory popup → Result / Print (owner, 2026-12-08).
// The lab report for the Laboratory items on this bill, one per date: a
// hand-typed Serial #, hand-typed results, the test lines / units / ranges
// and departments from Laboratories → Setup, shown department-wise and
// printed in the department-wise lab format. Its own API and tables — it
// never touches Laboratories results, Lab Billing or slips, and never changes
// the bill. Opens over the Laboratory popup; closes only from ✕ / Close.

const API = `${API_BASE_URL}/api/panel-bill-lab`;

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok === false) throw new Error(json?.message || `Request failed (${res.status})`);
  return json.data;
}

const isParam = (p) => (p.kind || 'param') === 'param';
const labDayLabel = (iso) => new Date(`${iso}T12:00:00+05:00`)
  .toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' });
const fmtStamp = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

const entriesFrom = (rep) => Object.fromEntries(rep.tests.map((t) => [t.itemId, {
  values: Object.fromEntries((t.result?.values || []).filter((v) => v.parameterId).map((v) => [v.parameterId, v.value || ''])),
  remarks: t.result?.remarks || '',
}]));

// Only what the backend saves: the Serial #, typed values of current lines, remarks.
const comparable = (rep, entries, serial) => JSON.stringify([String(serial || '').trim(), rep?.tests.map((t) => {
  const e = entries[t.itemId] || { values: {}, remarks: '' };
  return [t.itemId, t.parameters.filter(isParam).map((p) => String(e.values[p.id] ?? '').trim()), String(e.remarks || '').trim()];
}) || []]);

// Department sections in the print's order: categories by their order, tests
// in bill order; a test with no department is its own section.
function departments(tests) {
  const out = [];
  const byName = new Map();
  tests.forEach((t, at) => {
    const name = String(t.categoryName || '').trim();
    if (!name) { out.push({ key: `t-${t.itemId}`, title: t.name, sort: Infinity, at, tests: [t], none: true }); return; }
    const k = name.toLowerCase();
    if (!byName.has(k)) {
      const d = { key: `d-${k}`, title: name, sort: Number.isFinite(t.categorySort) ? t.categorySort : 1e9, at, tests: [] };
      byName.set(k, d);
      out.push(d);
    }
    byName.get(k).tests.push(t);
  });
  return out.sort((a, b) => (a.sort - b.sort) || (a.at - b.at));
}

export default function PanelBillLabReport({ sourceType, parentId, dates, initialDate, title, onClose }) {
  const { user } = useAuthStore();
  const userName = user?.name || user?.username || user?.email || '';
  const [day, setDay] = useState(initialDate);
  const [report, setReport] = useState(null);
  const [entries, setEntries] = useState({});
  const [serial, setSerial] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const savedRef = useRef('');
  const bodyRef = useRef(null);

  const apply = (r) => {
    const e = entriesFrom(r);
    const sn = r.report?.serialNo || '';
    setReport(r);
    setEntries(e);
    setSerial(sn);
    savedRef.current = comparable(r, e, sn);
  };

  const load = useCallback(async (d) => {
    setLoading(true);
    try {
      apply(await api(`/${sourceType}/${parentId}/${d}`));
    } catch (e) {
      setReport(null);
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [sourceType, parentId]);

  useEffect(() => { load(day); }, [day, load]);

  const dirty = report ? comparable(report, entries, serial) !== savedRef.current : false;
  const discardOk = async () => !dirty || confirmDialog({
    title: 'Could not save the result', message: 'Discard the changes?', confirmLabel: 'Discard', danger: true,
  });

  const changeDay = async (d) => {
    if (d === day || !(await discardOk())) return;
    setDay(d);
  };
  const close = async () => {
    if (await discardOk()) onClose();
  };

  const setValue = (itemId, paramId, value) => setEntries((es) => ({
    ...es, [itemId]: { ...es[itemId], values: { ...es[itemId].values, [paramId]: value } },
  }));
  const setRemarks = (itemId, value) => setEntries((es) => ({ ...es, [itemId]: { ...es[itemId], remarks: value } }));

  // Enter moves to the next result box, for quick entry down the list.
  const onResultKey = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.target.tagName === 'TEXTAREA') return;
    e.preventDefault();
    const boxes = [...(bodyRef.current?.querySelectorAll('[data-result-box]') || [])];
    boxes[boxes.indexOf(e.target) + 1]?.focus();
  };

  const save = async () => {
    const body = {
      userName,
      serialNo: serial,
      tests: report.tests.map((t) => ({ itemId: t.itemId, values: entries[t.itemId].values, remarks: entries[t.itemId].remarks })),
    };
    const saved = await api(`/${sourceType}/${parentId}/${day}`, { method: 'PUT', body });
    apply(saved);
    return saved;
  };

  const onSave = async () => {
    setSaving(true);
    try {
      await save();
      toast.success('Result saved');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  // The print window opens on the click itself, before any await, or the
  // browser blocks it as an unrequested popup.
  const onSaveAndPrint = async () => {
    const win = openPrintWindow();
    setSaving(true);
    try {
      const data = dirty ? await save() : report;
      if (!data.tests.some((t) => t.result?.status === 'done')) {
        win?.close();
        toast.error('Save the result of at least one test before printing');
        return;
      }
      printHtml(buildPanelBillLabHtml({ visit: data.visit, serialNo: data.report?.serialNo || '', tests: data.tests, printedBy: userName }), undefined, win);
      api(`/${sourceType}/${parentId}/${day}/printed`, { method: 'POST' }).catch(() => {});
    } catch (e) {
      win?.close();
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const v = report?.visit;
  const group = v?.patientGroup;

  return createPortal(
    <div className="pnb-modal-overlay pnb-labrep-overlay">
      <div className="pnb-modal pnb-labrep">
        <div className="pnb-modal-head">
          <span>Lab Report{title ? ` — ${title}` : ''}</span>
          <button type="button" onClick={close} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="pnb-modal-body pnb-labrep-body" ref={bodyRef}>
          <div className="pnb-labrep-top">
            <label className="pnb-labrep-field">
              <span>Date</span>
              {dates.length > 1 ? (
                <select value={day} onChange={(e) => changeDay(e.target.value)} disabled={saving}>
                  {dates.map((d) => <option key={d} value={d}>{labDayLabel(d)}</option>)}
                </select>
              ) : <b>{labDayLabel(day)}</b>}
            </label>
            <label className="pnb-labrep-field">
              <span>Serial #</span>
              <input value={serial} onChange={(e) => setSerial(e.target.value)} maxLength={40} placeholder="Enter the Serial #" disabled={!report} />
            </label>
            {v && (
              <div className="pnb-labrep-who">
                <b>{fullPatientName(v.patientType, v.patientName)}</b>
                <span>{[v.age, v.gender].filter(Boolean).join(' / ')}</span>
                <span>{v.billNoLabel} {v.billNo}</span>
                {v.panelName && <span>{v.panelName}</span>}
                <span className="lab-count">Range: {group || '—'} (for H/L)</span>
              </div>
            )}
          </div>

          {loading ? (
            <p className="pnb-labrep-empty">Loading…</p>
          ) : !report ? (
            <p className="pnb-labrep-empty">Could not open the report</p>
          ) : report.tests.length === 0 ? (
            <p className="pnb-labrep-empty">No Laboratory tests on this date</p>
          ) : departments(report.tests).map((dep) => (
            <div key={dep.key} className="pnb-labrep-dept">
              <h3>{dep.title}{dep.none && <small> — no department in Laboratories Setup; prints on its own page</small>}</h3>
              {dep.tests.map((t) => {
                const e = entries[t.itemId] || { values: {}, remarks: '' };
                const done = t.result?.status === 'done';
                const hasLines = t.parameters.some(isParam);
                return (
                  <section className="lab-test" key={t.itemId}>
                    <div className="lab-test-head">
                      <h3>{t.name}</h3>
                      {t.code && <span className="meta">{t.code}</span>}
                      {t.sampleType && <span className="lab-badge">{t.sampleType}</span>}
                      <div className="end">
                        {t.result?.updatedByName && <span className="meta">{t.result.updatedByName}, {fmtStamp(t.result.updatedAt)}</span>}
                        <span className={`lab-badge lab-badge--${done ? 'done' : 'pending'}`}>{done ? 'Done' : 'Pending'}</span>
                      </div>
                    </div>
                    <div className="lab-test-body">
                      {!hasLines ? (
                        <>
                          <p className="lab-hint" style={{ marginBottom: 6 }}>
                            {t.subDeptId
                              ? 'Laboratories Setup has no lines for this test — write the result below.'
                              : 'This name is not in the Clinic Laboratory list — write the result below.'}
                          </p>
                          {t.parameters.filter((p) => p.kind === 'note').map((p) => (
                            <p key={p.id} className="lab-note-line">{p.name && <b>{p.name}: </b>}{p.noteText}</p>
                          ))}
                          <textarea className="lab-input" rows={4} style={{ width: '100%' }} value={e.remarks}
                            onChange={(ev) => setRemarks(t.itemId, ev.target.value)} placeholder="Result / report" aria-label={`${t.name} result`} />
                        </>
                      ) : (
                        <>
                          <div className="table-wrap">
                            <table className="lab-table">
                              <thead>
                                <tr>
                                  <th style={{ width: '30%' }}>Test</th>
                                  <th style={{ width: 150 }}>Result</th>
                                  <th style={{ width: 34 }} />
                                  <th style={{ width: 90 }}>Unit</th>
                                  <th>Reference range</th>
                                </tr>
                              </thead>
                              <tbody>
                                {t.parameters.map((p) => {
                                  if (p.kind === 'heading') return <tr key={p.id} className="lab-group-row"><td colSpan={5}>{p.name}</td></tr>;
                                  if (p.kind === 'note') {
                                    return <tr key={p.id}><td colSpan={5} className="lab-note-line">{p.name && <b>{p.name}: </b>}{p.noteText}</td></tr>;
                                  }
                                  const value = e.values[p.id] ?? '';
                                  const flag = p.resultType === 'number' ? flagFor(value, p.referenceRange, group) : '';
                                  return (
                                    <Fragment key={p.id}>
                                      <tr>
                                        <td>{p.name}</td>
                                        <td>
                                          {p.resultType === 'select' ? (
                                            <select className="lab-select lab-input--sm lab-result-input" data-result-box value={value}
                                              onChange={(ev) => setValue(t.itemId, p.id, ev.target.value)} onKeyDown={onResultKey} aria-label={p.name}>
                                              <option value="">—</option>
                                              {p.options.map((o) => <option key={o} value={o}>{o}</option>)}
                                            </select>
                                          ) : (
                                            <input className={`lab-input lab-input--sm lab-result-input ${flag ? `lab-value--${flag}` : ''}`} data-result-box value={value}
                                              inputMode={p.resultType === 'number' ? 'decimal' : undefined}
                                              onChange={(ev) => setValue(t.itemId, p.id, ev.target.value)} onKeyDown={onResultKey} aria-label={p.name} />
                                          )}
                                        </td>
                                        <td>{flag && <span className={`lab-flag lab-flag--${flag}`}>{flag}</span>}</td>
                                        <td className="muted">{p.unit || ''}</td>
                                        <td className="lab-ranges-text">{p.referenceRange || '—'}</td>
                                      </tr>
                                    </Fragment>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                          <label className="lab-field" style={{ marginTop: 10 }}>
                            <span>Remarks</span>
                            <input className="lab-input" value={e.remarks} onChange={(ev) => setRemarks(t.itemId, ev.target.value)} placeholder="Any note (optional)" />
                          </label>
                        </>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          ))}
        </div>

        <div className="pnb-pkg-footer">
          <button type="button" className="pnb-btn" onClick={close}>Close</button>
          <span className="pnb-labrep-state">
            {dirty ? 'Unsaved changes' : 'All changes saved'}
            {report?.report?.printCount ? ` · printed ${report.report.printCount} time(s)` : ''}
          </span>
          <button type="button" className="pnb-btn" onClick={onSave} disabled={saving || !dirty || !report}><Save size={14} /> Save</button>
          <button type="button" className="pnb-add-btn" onClick={onSaveAndPrint} disabled={saving || !report || !report.tests.length}>
            <Printer size={14} /> {dirty ? 'Save & Print' : 'Print'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
