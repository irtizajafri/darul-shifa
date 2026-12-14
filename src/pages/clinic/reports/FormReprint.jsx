import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Binoculars, X } from 'lucide-react';
import JsBarcode from 'jsbarcode';
import { API_BASE_URL } from '../../../config';
import { useAuthStore } from '../../../store/useAuthStore';
import { buildCrfPrintDocument, buildEcgPrintDocument } from '../clinicalRecordPrintUtils';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import useModalKeys from '../../../hooks/useModalKeys';
import { openPrintWindow } from '../../../utils/printRelay';
import './ReprintFilter.scss';
import './FormReprint.scss';

import useFilterState from '../../../hooks/useFilterState';
// Reports → Form Reprint (owner, 2026-12-02). Reprints only a slip's A4 form —
// never the slip — the same form the OPD screen printed with it:
//   Consultant OPD → "CONSULTANT OPD FORM", Emergency → "EMERGENCY FORM",
//   Miscellaneous ECG slip → ECG Report, any other department → its "… FORM".
// Any slip opens, whatever its department. Optional vital signs print on the
// form's VITAL SIGNS lines and are saved with the slip (ECG has none). The OPD
// screens' own form print is unchanged.

const API = `${API_BASE_URL}/api/clinic`;

const todayStr = () => new Date().toISOString().split('T')[0];
const tomorrowStr = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().split('T')[0]; };
const fmtDay = (iso) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : '');
function fmtWhen(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  // Excel rows carry a day only (midnight UTC); everything else its time.
  const dayOnly = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
  return d.toLocaleString('en-GB', {
    timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric',
    ...(dayOnly ? {} : { hour: '2-digit', minute: '2-digit', hour12: false }),
  });
}

// Same ECG test as GeneralOPD.
const normDeptName = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const VITALS = [
  { key: 'bloodPressure',   label: 'Blood Pressure',   unit: 'mmHg', placeholder: '120/80' },
  { key: 'pulseRate',       label: 'Pulse Rate',       unit: 'bpm',  placeholder: '72' },
  { key: 'temperature',     label: 'Temperature',      unit: '°F',   placeholder: '98.6' },
  { key: 'weight',          label: 'Weight',           unit: 'kg',   placeholder: '70' },
  { key: 'respiratoryRate', label: 'Respiratory Rate', unit: '/min', placeholder: '18' },
  { key: 'spo2',            label: 'SpO2',             unit: '%',    placeholder: '98' },
];
const EMPTY_VITALS = Object.fromEntries(VITALS.map((v) => [v.key, '']));
const BP_RE = /^\d{2,3}\s*\/\s*\d{2,3}$/;
const NUM_RE = /^\d{1,3}(\.\d{1,2})?$/;

// Which form this slip printed with.
function formOf(visit) {
  const dept = String(visit?.department || '').trim();
  const key = dept.toLowerCase();
  if (key === 'miscellaneous' && (visit?.doctors || []).some((d) => normDeptName(d.subDept?.name) === 'ecg')) {
    return { kind: 'ecg', label: 'ECG Report' };
  }
  if (key === 'emergency') return { kind: 'crf', label: 'Emergency Form', title: 'EMERGENCY FORM', barcode: false };
  const name = dept || 'OPD';
  return { kind: 'crf', label: `${name} Form`, title: `${name.toUpperCase()} FORM`, barcode: true };
}

function barcodeOf(serialNo) {
  try {
    const canvas = document.createElement('canvas');
    JsBarcode(canvas, String(serialNo), { format: 'CODE128', width: 2, height: 48, displayValue: true, fontSize: 11, margin: 4 });
    return canvas.toDataURL('image/png');
  } catch { return ''; }
}

export default function FormReprint() {
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [slipNo, setSlipNo] = useState('');
  const [rec, setRec] = useState(null);          // { source, visitId, visit, vitals }
  const [vitals, setVitals] = useState(EMPTY_VITALS);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fromDate, setFromDate] = useFilterState('fromDate', todayStr());
  const [toDate, setToDate] = useFilterState('toDate', tomorrowStr(), { follows: fromDate });
  // The search popup (binoculars), same list as Reports → Reprint (slips).
  const [finderOpen, setFinderOpen] = useState(false);
  const [finderQ, setFinderQ] = useState('');
  const [list, setList] = useState(null);
  const [listLoading, setListLoading] = useState(false);
  const closeFinder = () => setFinderOpen(false);
  useModalKeys({ active: finderOpen, onEsc: closeFinder });

  useEffect(() => {
    if (!finderOpen) return undefined;
    let off = false;
    const term = finderQ.trim();
    const t = setTimeout(async () => {
      setListLoading(true);
      try {
        const qs = new URLSearchParams({ kind: 'slip', q: term, from: fromDate, to: toDate });
        const res = await fetch(`${API}/reprint/search?${qs}`);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.message || 'List load nahi hui');
        if (!off) setList(json.data?.rows || []);
      } catch {
        if (!off) setList([]);
      } finally {
        if (!off) setListLoading(false);
      }
    }, term ? 350 : 0);
    return () => { off = true; clearTimeout(t); };
  }, [finderOpen, finderQ, fromDate, toDate]);

  const form = rec ? formOf(rec.visit) : null;
  const hasVitals = form?.kind === 'crf';

  async function load(picked) {
    const no = String(typeof picked === 'string' ? picked : slipNo).trim();
    if (!no) { toast.error('Slip # likhein ya list se chunein'); return; }
    setLoading(true);
    try {
      const res = await fetch(`${API}/opd/form-reprint/${encodeURIComponent(no)}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Slip nahi mili');
      setRec(json.data);
      setVitals({ ...EMPTY_VITALS, ...(json.data?.vitals || {}) });
    } catch (err) {
      setRec(null);
      toast.error(err.message || 'Slip nahi mili');
    } finally {
      setLoading(false);
    }
  }

  const openFinder = () => { setFinderQ(slipNo.trim()); setList(null); setFinderOpen(true); };
  const pickRow = (row) => { setSlipNo(row.no); setFinderOpen(false); load(row.no); };
  const onSlipChange = (v) => { setSlipNo(v); if (rec) setRec(null); };
  const setVital = (key) => (e) => setVitals((s) => ({ ...s, [key]: e.target.value }));

  function vitalsError() {
    for (const v of VITALS) {
      const val = String(vitals[v.key] || '').trim();
      if (!val) continue;
      if (v.key === 'bloodPressure' ? !BP_RE.test(val) : !NUM_RE.test(val)) {
        return `${v.label}: ${v.key === 'bloodPressure' ? '120/80 jaisa likhein' : 'sirf number likhein (jaise 98.6)'}`;
      }
    }
    return null;
  }

  async function handlePrint() {
    if (!rec) { toast.error('Pehle Slip # daal kar Enter dabayein'); return; }
    const bad = hasVitals ? vitalsError() : null;
    if (bad) { toast.error(bad); return; }
    // The print window is opened on the click, before any await (popup blockers).
    const w = openPrintWindow('width=900,height=1000', { targets: ['normal'] });
    setBusy(true);
    try {
      let saved = rec.vitals;
      if (hasVitals) {
        const res = await fetch(`${API}/opd/form-reprint/vitals`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: rec.source, visitId: rec.visitId, vitals }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.message || 'Vitals save nahi hue — form print nahi hua');
        saved = json.data;
        setRec((r) => (r ? { ...r, vitals: saved } : r));
      }
      const { visit } = rec;
      const printedBy = user?.name || user?.username || user?.email || '';
      const html = form.kind === 'ecg'
        ? buildEcgPrintDocument({ visit, barcodeDataUrl: barcodeOf(visit.serialNo), printedBy })
        : buildCrfPrintDocument({
          visit,
          consultantName: visit.doctors?.[0]?.doctor?.name || '',
          barcodeDataUrl: form.barcode ? barcodeOf(visit.serialNo) : '',
          formTitle: form.title,
          vitals: saved || null,
        });
      if (w.isServerPrint) {
        w.serverPrint([{ html, target: 'normal' }]);
      } else {
        w.document.write(html);
        w.document.close();
      }
    } catch (err) {
      w.close();
      toast.error(err.message || 'Form print nahi hua');
    } finally {
      setBusy(false);
    }
  }

  const v = rec?.visit;
  const doctorNames = [...new Set((v?.doctors || []).map((d) => d.doctor?.name).filter(Boolean))].join(', ');
  const savedBy = rec?.vitals?.updatedByName;
  const savedAt = rec?.vitals?.updatedAt ? fmtWhen(rec.vitals.updatedAt) : '';

  return (
    <div className="rpf-page">
      <ClinicMenuBar />

      <div className="rpf-center">
        <div className="rpf-window frp-window">
          <div className="rpf-titlebar">Reports — Form Reprint</div>

          <div className="rpf-body">
            <div className="rpf-row">
              <label htmlFor="frp-no">Slip #</label>
              <input
                id="frp-no"
                value={slipNo}
                onChange={(e) => onSlipChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && load()}
                placeholder="e.g. 2826042 — Enter dabayein"
                autoComplete="off"
                autoFocus
              />
              <button type="button" className="rpf-find" onClick={openFinder} title="Slip dhoondein" aria-label="Slip dhoondein">
                <Binoculars size={16} />
              </button>
            </div>

            {!rec && (
              <p className="frp-hint">{loading ? 'Slip khul rahi hai…' : 'Slip # daal kar Enter dabayein — us slip ka A4 form khulega (slip nahi chhapegi).'}</p>
            )}

            {rec && (
              <>
                <div className="frp-info">
                  <div className="frp-info__form">{form.label}</div>
                  <dl>
                    <dt>Slip #</dt><dd>{v.serialNo}</dd>
                    <dt>Patient</dt><dd>{v.patientName || '—'}</dd>
                    <dt>Department</dt><dd>{v.department || '—'}</dd>
                    {doctorNames && (<><dt>Doctor</dt><dd>{doctorNames}</dd></>)}
                    <dt>Date</dt><dd>{fmtWhen(v.createdAt)}</dd>
                  </dl>
                </div>

                {hasVitals ? (
                  <fieldset className="frp-vitals">
                    <legend>Vital Signs <span>(optional)</span></legend>
                    {VITALS.map((f) => (
                      <label key={f.key} className="frp-vital">
                        <span className="frp-vital__label">{f.label}</span>
                        <input
                          value={vitals[f.key]}
                          onChange={setVital(f.key)}
                          placeholder={f.placeholder}
                          inputMode={f.key === 'bloodPressure' ? 'text' : 'decimal'}
                          maxLength={f.key === 'bloodPressure' ? 7 : 6}
                          autoComplete="off"
                        />
                        <span className="frp-vital__unit">{f.unit}</span>
                      </label>
                    ))}
                    <p className="frp-saved">
                      {savedBy || savedAt
                        ? `Aakhri dafa save: ${savedBy || '—'}${savedAt ? `, ${savedAt}` : ''}`
                        : 'Print dabane pe vitals is slip ke saath save ho jayenge.'}
                    </p>
                  </fieldset>
                ) : (
                  <p className="frp-hint">ECG Report form me Vital Signs ka khana nahi hota — sirf form chhapega.</p>
                )}
              </>
            )}
          </div>

          <div className="rpf-actions">
            <button className="rpf-btn rpf-btn--view" onClick={rec ? handlePrint : () => load()} disabled={busy || loading}>
              {busy ? 'Printing…' : loading ? 'Loading…' : rec ? 'Print Form' : 'Kholein'}
            </button>
            <button className="rpf-btn rpf-btn--close" onClick={() => navigate(-1)}>Close</button>
          </div>
        </div>
      </div>

      {finderOpen && (
        <div className="rpf-finder__overlay" onClick={closeFinder}>
          <div className="rpf-finder" role="dialog" aria-modal="true" aria-label="Slip dhoondein" onClick={(e) => e.stopPropagation()}>
            <div className="rpf-finder__title">
              <span><Binoculars size={15} /> Slip dhoondein</span>
              <button type="button" className="rpf-finder__close" onClick={closeFinder} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="rpf-finder__bar">
              <input
                value={finderQ}
                onChange={(e) => setFinderQ(e.target.value)}
                placeholder="Slip #, MR # ya naam"
                aria-label="Slip #, MR # ya naam"
                autoFocus
              />
              <label>From <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></label>
              <label>To <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></label>
            </div>
            <div className="rpf-finder__info">
              <span>{finderQ.trim() ? `"${finderQ.trim()}" — sab dino me` : `${fmtDay(fromDate)} se ${fmtDay(toDate)} tak`}</span>
              <span>{listLoading ? 'Dhoond raha hai…' : `${list?.length || 0} mile`}</span>
            </div>
            <div className="rpf-finder__scroll">
              <table>
                <thead>
                  <tr><th>Slip #</th><th>Date</th><th>Patient</th><th>Department</th><th className="r">Amount</th></tr>
                </thead>
                <tbody>
                  {list && !list.length && !listLoading && (
                    <tr><td colSpan={5} className="rpf-finder__empty">Kuch nahi mila — number / naam ya dates badal ke dekhein</td></tr>
                  )}
                  {(list || []).map((r, i) => (
                    <tr key={`${r.no}-${r.date}-${i}`} onClick={() => pickRow(r)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') pickRow(r); }}>
                      <td className="rpf-finder__no">{r.no}</td>
                      <td className="nowrap">{fmtWhen(r.date)}</td>
                      <td>{r.patientName}</td>
                      <td>{r.detail}</td>
                      <td className="r">{Number(r.amount || 0).toLocaleString('en-PK')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="rpf-finder__hint">Jis slip ka form chahiye us pe click karein — woh khul jayegi.</p>
          </div>
        </div>
      )}
    </div>
  );
}
