import { useState, useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useModuleStore } from '../../store/useModuleStore';
import { useAuthStore } from '../../store/useAuthStore';
import { hasAccounts } from '../../utils/permissions';
import PageLoader from '../../components/ui/PageLoader';
// Darul Shifa 35-years logo (owner, 2026-11-21).
import hospitalLogo from '../../assets/logo.svg';
import {
  Settings,
  FileText,
  Search,
  BarChart3,
  Building2,
  Users,
  ArrowLeft,
} from 'lucide-react';
import './AccountsModuleDashboard.scss';

const accountTypes = [
  {
    key: 'corporate',
    title: 'Corporate',
    icon: Building2,
    desc: 'Panel companies — panel patients, panel GRNs, panel cheques & their vouchers',
  },
  {
    key: 'non-corporate',
    title: 'Cash GL',
    icon: Users,
    desc: 'Cash book — cash patients, cash GRNs, salaries & day-to-day expenses and income',
  },
];

const subModules = [
  {
    title: 'Parameters',
    icon: Settings,
    desc: 'Chart of Accounts, cost centres & master configuration',
    path: (type) => `/accounts/${type}/parameters`,
  },
  {
    title: 'Transactions',
    icon: FileText,
    desc: 'Journal, payment & receipt vouchers, bank & cash entries',
    path: (type) => `/accounts/${type}/transactions`,
  },
  {
    title: 'Inquiry',
    icon: Search,
    desc: 'Account ledger, bank statement & transaction history',
    path: (type) => `/accounts/${type}/inquiry`,
  },
  {
    title: 'Reports',
    icon: BarChart3,
    desc: 'Trial Balance, Profit & Loss, Balance Sheet',
    path: (type) => `/accounts/${type}/reports`,
  },
];

export default function AccountsModuleDashboard() {
  const [loading, setLoading] = useState(true);
  const { setModule } = useModuleStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  // Each book shows only with its own permission (owner, 2026-11-23).
  const visibleTypes = accountTypes.filter((a) => user?.isSuperAdmin || hasAccounts(user, a.key));
  // The picked book (Cash GL / Corporate) lives in the address, ?book=…
  // (owner, 2026-12-14): it was only this page's own state, so Back from
  // Reports / Transactions came to the book choice instead of the book's
  // menu. A book without permission shows the choice instead.
  const bookParam = searchParams.get('book');
  const selected = visibleTypes.some((a) => a.key === bookParam) ? bookParam : null;
  const openBook = (key) => navigate(`/accounts-module?book=${key}`, { state: { fromBookChoice: true } });
  // The menu's own Back = Chrome's Back (one step) when it was opened from the
  // choice; opened any other way, go to the choice without adding a step.
  const backToChoice = () => {
    if (location.state?.fromBookChoice) navigate(-1);
    else navigate('/accounts-module', { replace: true });
  };

  useEffect(() => {
    setModule('accounts');
    const t = setTimeout(() => setLoading(false), 400);
    return () => clearTimeout(t);
  }, [setModule]);

  if (loading) return <PageLoader />;

  if (selected) {
    const type = accountTypes.find((a) => a.key === selected);
    return (
      <div className="accounts-module-dashboard">
        <div className="dashboard-header">
          <img src={hospitalLogo} alt="Darul Shifa General Hospital" className="dashboard-header-logo" />
        </div>

        <div className="section-header">
          <button className="back-btn" onClick={backToChoice}>
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <div className="section-title">
            <type.icon className="w-5 h-5" />
            <h2>{type.title}</h2>
          </div>
        </div>

        <div className="submodule-grid">
          {subModules.map((sm) => (
            <div
              key={sm.title}
              className="submodule-card"
              onClick={() => navigate(sm.path(selected))}
            >
              <div className="submodule-icon">
                <sm.icon className="w-6 h-6" />
              </div>
              <h3>{sm.title}</h3>
              <p>{sm.desc}</p>
              <button
                className="submodule-btn"
                onClick={(e) => { e.stopPropagation(); navigate(sm.path(selected)); }}
              >
                Open {sm.title} →
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="accounts-module-dashboard">
      <div className="dashboard-header">
        <img src={hospitalLogo} alt="Darul Shifa General Hospital" className="dashboard-header-logo" />
      </div>

      <div className="accounts-type-grid">
        {visibleTypes.map((a) => (
          <div
            key={a.key}
            className="accounts-type-card"
            onClick={() => openBook(a.key)}
          >
            <div className="type-icon">
              <a.icon className="w-8 h-8" />
            </div>
            <h3>{a.title}</h3>
            <p>{a.desc}</p>
            <button className="type-btn">
              Open {a.title} →
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
