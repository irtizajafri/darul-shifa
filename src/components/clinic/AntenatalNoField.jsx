import { useEffect, useState } from 'react';
import { API_BASE_URL } from '../../config';
import { useAuthStore } from '../../store/useAuthStore';
import { isSuperAdminUser } from './BackDateField';
import { canAdmin } from '../../utils/permissions';
import './AutoNumberField.scss';

// Antenatal # (owner, 2026-12-04): given on save — year / that year's number /
// overall number, e.g. 2026/00593/6472 (numbering.service.js, migration 092).
// Everyone sees the number the next save will get; only the Super Admin may
// type one instead (blank = automatic). `date` is the registration date: its
// year is the number's year.

const API = `${API_BASE_URL}/api/clinic`;
const POLL_MS = 5000;

export default function AntenatalNoField({ value = '', onChange, date = '', refreshKey = 0, className = '', style }) {
  const user = useAuthStore((s) => s.user);
  // Typing an Antenatal #: the Super Admin, or Admin → "Antenatal # haath se".
  const superAdmin = isSuperAdminUser(user) || canAdmin(user, 'antenatal-number');
  const [next, setNext] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    const run = async () => {
      try {
        const res = await fetch(`${API}/numbers/antenatal/next?date=${encodeURIComponent(date || '')}`);
        const j = await res.json();
        if (live && res.ok && j?.data?.number) setNext(String(j.data.number));
      } catch { /* the next try will show it */ }
    };
    run();
    const t = setInterval(() => { if (!document.hidden) run(); }, POLL_MS);
    window.addEventListener('focus', run);
    return () => { live = false; clearInterval(t); window.removeEventListener('focus', run); };
  }, [date, refreshKey, tick]);

  if (!superAdmin) {
    return (
      <input
        className={`${className} anf-auto`}
        style={style}
        value={next}
        readOnly
        tabIndex={-1}
        title="Antenatal # is set automatically — Save gives this (or the next) number"
      />
    );
  }
  return (
    <input
      className={`${className} anf-sa`}
      style={style}
      value={value}
      placeholder={next}
      onChange={(e) => onChange?.(e.target.value.trim())}
      onFocus={() => setTick((t) => t + 1)}
      title={`Leave empty to set the Antenatal # automatically (${next || '…'})`}
    />
  );
}
