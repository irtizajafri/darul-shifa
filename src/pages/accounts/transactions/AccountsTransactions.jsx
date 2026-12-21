import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, TrendingUp, TrendingDown, Printer, Landmark, Upload, SlidersHorizontal, FileText, CheckSquare, BookOpen, GitCompareArrows, FolderOpen } from 'lucide-react';
import './AccountsTransactions.scss';
import { useAuthStore } from '../../../store/useAuthStore';
import { hasAccounts, accountsPermissionFor } from '../../../utils/permissions';
import { useTabBack } from '../../../utils/tabHistory';

const ITEMS = [
  {
    key: 'voucher-income',
    label: 'Voucher Entry — Income',
    icon: TrendingUp,
    desc: 'Record income receipts against income categories and payee heads',
  },
  {
    key: 'voucher-expense',
    label: 'Voucher Entry — Expense',
    icon: TrendingDown,
    desc: 'Record expense payments against accounts and payee heads',
  },
  {
    key: 'expense-drafts',
    label: 'Pending Drafts',
    icon: FileText,
    desc: 'Day Close income voucher (check, edit, Post Now) and pending expense drafts (auto-post at 8:00 AM by Main GL)',
  },
  {
    key: 'cheque-presentation',
    label: 'Presented / Unpresented Cheques',
    icon: CheckSquare,
    desc: 'Mark Voucher Expense cheques presented with their Present Date',
  },
  {
    key: 'cheque-printing',
    label: 'Cheque Printing',
    icon: Printer,
    desc: 'Print cheques from serial ranges linked to bank accounts',
  },
  {
    key: 'bank-deposit',
    label: 'Bank Deposit',
    icon: Landmark,
    desc: 'Record cash or cheque deposits into bank accounts',
  },
  // Upload Bank Statement card hidden (owner, 2026-11-24) — the page and its
  // route stay; uncomment to show the card again.
  // {
  //   key: 'bank-statement',
  //   label: 'Upload Bank Statement',
  //   icon: Upload,
  //   desc: 'Import bank statement file to reconcile transactions',
  // },
  {
    key: 'bank-book',
    label: 'Bank Book',
    icon: BookOpen,
    desc: 'One bank account\'s money in and out with the running balance',
  },
  {
    key: 'bank-reconciliation',
    label: 'Bank Reconciliation',
    icon: GitCompareArrows,
    desc: 'Match the uploaded bank statement with deposits, vouchers and cheques',
  },
  {
    key: 'statement-pdfs',
    label: 'Bank Statement PDFs',
    icon: FolderOpen,
    desc: 'Each bank\'s (and JazzCash\'s) monthly statement PDF — upload once, open any month of any year',
  },
  {
    key: 'deposit-adjustment',
    label: 'Bank Deposit Adjustment',
    icon: SlidersHorizontal,
    desc: 'Adjust or correct previously recorded bank deposit entries',
  },
];

export default function AccountsTransactions() {
  const { entityType } = useParams();
  const user = useAuthStore((st) => st.user);
  // Only the screens this book's permission allows (owner, 2026-11-23).
  const items = ITEMS.filter((item) => {
    if (user?.isSuperAdmin) return true;
    const { subModule, tab } = accountsPermissionFor(`transactions/${item.key}`);
    return hasAccounts(user, entityType, subModule, tab);
  });
  const navigate = useNavigate();
  const { goBack } = useTabBack();

  const label = entityType === 'corporate' ? 'Corporate' : 'Cash GL';

  return (
    <div className="acc-transactions">
      <div className="acc-transactions__header">
        <button className="acc-transactions__back" onClick={() => goBack(`/accounts-module?book=${entityType}`)}>
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <div>
          <h2>Transactions</h2>
          <p>{label}</p>
        </div>
      </div>

      <div className="acc-transactions__grid">
        {items.map((item) => (
          <div
            key={item.key}
            className="acc-transactions__card"
            onClick={() => navigate(`/accounts/${entityType}/transactions/${item.key}`)}
          >
            <div className="acc-transactions__icon">
              <item.icon className="w-5 h-5" />
            </div>
            <h3>{item.label}</h3>
            <p>{item.desc}</p>
            <button
              className="acc-transactions__btn"
              onClick={(e) => { e.stopPropagation(); navigate(`/accounts/${entityType}/transactions/${item.key}`); }}
            >
              Open →
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
