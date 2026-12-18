import toast from 'react-hot-toast';
import { confirmDialog } from '../../../components/ui/ConfirmDialog';
import { API_BASE_URL } from '../../../config';

const API = `${API_BASE_URL}/api/accounts`;

// Account Allocation rename / delete rules (see getAllocationUsage on the
// server): refused outright when a voucher line or pending draft sits on it
// or anything under it; otherwise the user is told exactly what goes —
// a rename wipes everything under it, a delete removes it and everything
// under it, List Attachments links / names included — and asked once.
// Returns true when the change may go ahead.
const CHILD_LABEL = { 'main-gl': 'Sub GL', 'sub-gl': 'Main Account', 'main-account': 'Sub Account' };

function describe(u, links) {
  const parts = [
    u.under.subGl && `${u.under.subGl} Sub GL`,
    u.under.mainAccount && `${u.under.mainAccount} Main Account`,
    u.under.subAccount && `${u.under.subAccount} Sub Account`,
  ].filter(Boolean);
  const linkParts = [
    links.headLinks && `${links.headLinks} head link(s) in List Attachments`,
    links.payeeNames && `${links.payeeNames} payee name`,
  ].filter(Boolean);
  return { parts, linkParts };
}

export async function guardAllocationChange(level, id, action) {
  let u;
  try {
    const res = await fetch(`${API}/allocation-usage?level=${level}&id=${id}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    u = json.data;
  } catch (err) {
    toast.error(err.message || 'Could not check');
    return false;
  }

  const verb = action === 'rename' ? 'edit' : 'delete';
  if (u.locked) {
    const used = [u.voucherLines && `${u.voucherLines} voucher line`, u.pendingDrafts && `${u.pendingDrafts} pending draft`].filter(Boolean).join(' and ');
    toast.error(`${u.label} "${u.name}" (or the accounts under it) has ${used} made on it — cannot ${verb}`, { duration: 6000 });
    return false;
  }

  const { parts, linkParts } = describe(u, action === 'rename' ? u.onRename : u.onDelete);
  const linkNote = linkParts.length ? `\n\n${linkParts.join(' and ')} will be removed too.` : '';

  if (action === 'rename') {
    if (!parts.length && !linkParts.length) return true;
    return confirmDialog({
      title: `Edit ${u.label}?`,
      message: `Renaming "${u.name}" deletes the ${parts.join(', ')} under it.${linkNote}\n\nYou will have to create new ${CHILD_LABEL[level]} (and the accounts under them) under the new name. Continue?`,
      confirmLabel: 'Yes, edit',
      danger: true,
    });
  }

  return confirmDialog({
    title: `Delete ${u.label}?`,
    message: `"${u.name}" will be deleted${parts.length ? `, together with the ${parts.join(', ')} under it` : ''}.${linkNote}\n\nContinue?`,
    confirmLabel: 'Delete',
    danger: true,
  });
}
