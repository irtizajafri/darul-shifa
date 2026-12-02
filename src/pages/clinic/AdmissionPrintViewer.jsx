import { useEffect, useRef, useState } from 'react';
import { Printer, X, Check } from 'lucide-react';
import useModalKeys from '../../hooks/useModalKeys';
import { openPrintWindow } from '../../utils/printRelay';
import './AdmissionPrintViewer.scss';

// After an admission is saved (owner, 2026-12-02): the A6 deposit slip and
// the A4 Admission Form open here together, like Panel Billing's Report
// Viewer — but each prints on its own, from its own button, whichever is
// wanted (one at a time, never both in one print). Each goes to this PC's
// normal printer when one is set (Connected PCs), else the print dialog.
//
// docs: [{ key, label, size: 'a6' | 'a4', html }]
export default function AdmissionPrintViewer({ title, docs, onClose }) {
  const [activeKey, setActiveKey] = useState(docs[0]?.key);
  const [sent, setSent] = useState({});
  useModalKeys({ active: true, onEsc: onClose });
  const active = docs.find((d) => d.key === activeKey) || docs[0];
  // Focus moves into the viewer when it opens — otherwise it stays on the
  // Admission screen's Save & Print button behind it, and an Enter would
  // run Save again on the (now empty) form.
  const boxRef = useRef(null);
  useEffect(() => { boxRef.current?.focus(); }, []);

  // Opened on the click itself (popup blockers); the HTML is already built.
  function printDoc(doc) {
    const w = openPrintWindow(doc.size === 'a4' ? 'width=900,height=1000' : 'width=640,height=520', { targets: ['normal'] });
    if (w.isServerPrint) {
      w.serverPrint([{ html: doc.html, target: 'normal' }]);
    } else {
      w.document.write(doc.html);
      w.document.close();
    }
    setSent((s) => ({ ...s, [doc.key]: true }));
  }

  return (
    <div className="apv-overlay">
      <div className="apv" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={boxRef}>
        <div className="apv__head">
          <span>{title}</span>
          <button type="button" className="apv__x" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="apv__tabs" role="tablist">
          {docs.map((d) => (
            <button
              key={d.key}
              type="button"
              role="tab"
              aria-selected={d.key === active.key}
              className={`apv__tab ${d.key === active.key ? 'apv__tab--on' : ''}`}
              onClick={() => setActiveKey(d.key)}
            >
              {d.label}
              {sent[d.key] && <span className="apv__sent"><Check size={12} /> Print bheja</span>}
            </button>
          ))}
        </div>

        <div className="apv__preview">
          {/* sandbox: the print HTML's own auto-print script must not run here. */}
          <iframe
            key={active.key}
            title={active.label}
            sandbox=""
            srcDoc={active.html}
            className={`apv__frame apv__frame--${active.size}`}
          />
        </div>

        <div className="apv__foot">
          {docs.map((d) => (
            <button key={d.key} type="button" className="apv__btn apv__btn--print" onClick={() => printDoc(d)}>
              <Printer size={14} /> Print {d.short || d.label}
            </button>
          ))}
          <button type="button" className="apv__btn apv__btn--close" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
