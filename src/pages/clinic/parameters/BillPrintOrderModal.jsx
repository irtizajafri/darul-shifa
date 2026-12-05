import { useState } from 'react';
import { ArrowUp, ArrowDown, ChevronsUp } from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { confirmDialog } from '../../../components/ui/ConfirmDialog';
import { useClinicStore } from '../../../store/useClinicStore';

// Bill Heads → Print Order (owner, 2026-12-05; migration 095). The printed
// Medical Bill and Discharge Bill list their rows in this order (see
// ../billPrintOrder.js) — e.g. Package 01 first, then Consultant Visit Normal.
// Up / down arrows like Laboratory's parameters; "top" for long lists. Only
// the print uses it — the bill screens and amounts are unchanged.

// Arranged heads in their saved order, then the rest A → Z.
function startOrder(billHeads) {
  const active = billHeads.filter((h) => h.status === 'active');
  const placed = active.filter((h) => Number.isInteger(h.billPrintOrder)).sort((a, b) => a.billPrintOrder - b.billPrintOrder);
  const name = (h) => String(h.description || h.headCode || '');
  const rest = active.filter((h) => !Number.isInteger(h.billPrintOrder)).sort((a, b) => name(a).localeCompare(name(b)));
  return [...placed, ...rest];
}

export default function BillPrintOrderModal({ billHeads, onClose }) {
  const saveOrder = useClinicStore((s) => s.saveBillHeadPrintOrder);
  const [rows, setRows] = useState(() => startOrder(billHeads));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastMoved, setLastMoved] = useState(null);

  const moveTo = (from, to) => {
    if (to < 0 || to >= rows.length || to === from) return;
    setRows((rs) => {
      const next = [...rs];
      const [row] = next.splice(from, 1);
      next.splice(to, 0, row);
      return next;
    });
    setLastMoved(rows[from].id);
    setDirty(true);
  };

  const close = async () => {
    if (dirty && !(await confirmDialog({ title: 'Tarteeb save nahi hui', message: 'Jo tabdeeli ki hai woh save nahi hui. Band kar dein?', confirmLabel: 'Band karein', danger: true }))) return;
    onClose();
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveOrder(rows.map((r) => r.id));
      toast.success('Print Order save ho gaya — bill ki print isi tarteeb se aayegi');
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={close} title="Bill Print Order" size="lg">
      <p className="cpp-order-note">
        Medical Bill aur Discharge Bill ki <strong>print</strong> mein rows is tarteeb se aayengi. Sirf print badalti hai — bill ki screen aur amounts wahi rehte hain.
      </p>
      <div className="cpp-order-list">
        <table className="cpp-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Head Code</th>
              <th>Description</th>
              <th className="cpp-actions-col">Move</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((h, i) => (
              <tr key={h.id} className={h.id === lastMoved ? 'cpp-order-moved' : undefined}>
                <td className="cpp-num">{i + 1}</td>
                <td><strong>{h.headCode}</strong></td>
                <td>
                  {h.description}
                  {!Number.isInteger(h.billPrintOrder) && <span className="cpp-order-new" title="Is head ki jagah abhi save nahi hui">naya</span>}
                </td>
                <td className="cpp-order-move">
                  <div className="cpp-order-btns">
                    <button type="button" className="cpp-btn-icon" title="Sab se upar" aria-label="Sab se upar" disabled={i === 0} onClick={() => moveTo(i, 0)}><ChevronsUp className="w-3.5 h-3.5" /></button>
                    <button type="button" className="cpp-btn-icon" title="Upar" aria-label="Upar" disabled={i === 0} onClick={() => moveTo(i, i - 1)}><ArrowUp className="w-3.5 h-3.5" /></button>
                    <button type="button" className="cpp-btn-icon" title="Neeche" aria-label="Neeche" disabled={i === rows.length - 1} onClick={() => moveTo(i, i + 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <Button label="Cancel" variant="secondary" onClick={close} />
        <Button label="Save Order" onClick={save} loading={saving} disabled={!rows.length} />
      </div>
    </Modal>
  );
}
