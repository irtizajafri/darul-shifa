import { useState } from 'react';

import toast from 'react-hot-toast';
import { useShallow } from 'zustand/react/shallow';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import { useAuthStore } from '../../../store/useAuthStore';
import { useClinicStore } from '../../../store/useClinicStore';
import { buildReprint, REPRINT_POPUP_FEATURES } from '../reports/reprintPrinters';
import { printedByCode } from '../../../utils/printedBy';
import { openPrintWindow } from '../../../utils/printRelay';
import { PanelReportViewer } from './PanelBilling';
import { fetchPanelDummyDischargeCert, printPanelDummyDischargeCert } from './panelDummyDischargeCertPrint';
import '../reports/ReprintFilter.scss';
import './PanelReprint.scss';
import { API_BASE_URL } from '../../../config';
import { useTabBack } from '../../../utils/tabHistory';

const API = `${API_BASE_URL}/api/clinic`;


// Panels > Reports > Reprint Panel Bill/Form (owner, 2026-10-27) — Clinic's
// Report > Reprint for panel files only. Admission Form, Provisional Bill and
// Discharge Certificate print exactly as Clinic's Reprint does
// (reprintPrinters.js); Diagnostic Bill, Pharmacy Bill and the Front Bill
// (Billing Covering Page) open in Panel Billing's own Report Viewer — the
// Diagnostic / Pharmacy lines are the Provisional Bill's tabs.
const DOC_TYPES = [
  { value: 'admission',   label: 'Admission Form' },
  { value: 'provisional', label: 'Provisional Bill' },
  { value: 'diagnostic',  label: 'Diagnostic Bill', panel: true },
  { value: 'medicine',    label: 'Pharmacy Bill', panel: true },
  { value: 'covering',    label: 'Front Bill', panel: true },
  { value: 'discharge',   label: 'Discharge Certificate' },
  // The dummy one printed from Panel Billing (its saved details).
  { value: 'billingDc',   label: 'Billing Discharge Cert.' },
];

export default function PanelReprint() {
  const { closeReport } = useTabBack();
  const { user } = useAuthStore();
  const { fetchPanelAdmissionBilling } = useClinicStore(useShallow((s) => ({ fetchPanelAdmissionBilling: s.fetchPanelAdmissionBilling })));

  const [admitNo, setAdmitNo] = useState('');
  const [docType, setDocType] = useState('admission');
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState(null); // { bill, reports }

  async function assertPanelFile(no) {
    const res = await fetch(`${API}/admission/by-number/${encodeURIComponent(no)}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.data) throw new Error(json.message || 'No record found for this Admission #');
    if (json.data.patientCategory !== 'panel') throw new Error(`Admission # ${no} is not a panel file`);
  }

  async function handleView() {
    const no = admitNo.trim();
    if (!no) { toast.error('Enter the Admission #'); return; }
    const type = DOC_TYPES.find((d) => d.value === docType);

    if (type.panel) {
      setBusy(true);
      try {
        await assertPanelFile(no);
        const bill = await fetchPanelAdmissionBilling(no, { report: true });
        setViewer({ bill, reports: [docType] });
      } catch (err) {
        toast.error(err.message || `Could not load ${type.label}`);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (docType === 'billingDc') {
      const w = openPrintWindow('width=700,height=900');
      setBusy(true);
      try {
        const d = await fetchPanelDummyDischargeCert(no);
        if (!d.saved) throw new Error('This file\'s Billing Discharge Certificate has not been printed yet — print it from Panels → Billing first');
        printPanelDummyDischargeCert(d.saved, d.admissionNo, user?.name || user?.username || user?.email || '', w);
      } catch (err) {
        w.close();
        toast.error(err.message || 'Could not reprint');
      } finally {
        setBusy(false);
      }
      return;
    }

    // Opened on the click, before any await, so popup blockers allow it.
    const w = openPrintWindow(REPRINT_POPUP_FEATURES[docType] || 'width=900,height=1000');
    setBusy(true);
    try {
      await assertPanelFile(no);
      const printedBy = docType === 'discharge' ? printedByCode(user) : (user?.name || user?.username || user?.email || '');
      const { html } = await buildReprint(docType, no, printedBy, { category: 'panel' });
      w.document.write(html);
      w.document.close();
    } catch (err) {
      w.close();
      toast.error(err.message || `Could not reprint ${type.label}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rpf-page">
      <ClinicMenuBar />

      <div className="rpf-center prp-center">
        <div className="rpf-window">
          <div className="rpf-titlebar">Reprint Panel Bill / Form</div>

          <div className="rpf-body">
            <div className="rpf-row">
              <label>Admission #</label>
              <input
                value={admitNo}
                onChange={(e) => setAdmitNo(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleView()}
                placeholder="e.g. 174628"
              />
            </div>

            <div className="rpf-radio-grid">
              {DOC_TYPES.map((t) => (
                <label key={t.value} className="rpf-radio">
                  <input type="radio" name="panelDocType" checked={docType === t.value} onChange={() => setDocType(t.value)} />
                  {t.label}
                </label>
              ))}
            </div>
          </div>

          <div className="rpf-actions">
            <button className="rpf-btn rpf-btn--view" onClick={handleView} disabled={busy}>
              {busy ? 'Loading…' : 'View'}
            </button>
            <button className="rpf-btn rpf-btn--close" onClick={() => closeReport('/clinic-module')}>Close</button>
          </div>
        </div>
      </div>

      {viewer && <PanelReportViewer bill={viewer.bill} reports={viewer.reports} onClose={() => setViewer(null)} />}
    </div>
  );
}
