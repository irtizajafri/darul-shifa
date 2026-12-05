// Panel pick → Title / Name / Sex (owner, 2026-12-05). The picker used to put
// the panel record's title inside the name ("MR MASTER MUHAMMAD AISH") while
// the form's own Title stayed "Mr", so prints read "Mr MR MASTER …". Now the
// title goes to the Title dropdown once, and the name carries none.
//
// Title, in this order:
//  1. The name itself starts with one (MASTER, BABY, MRS, MS/MISS, MR, with or
//     without a dot) → that title, taken off the name. It says more than the
//     record's title, which is "MR" by default.
//     B/O ("baby of") → Baby, but B/O stays in the name — "Baby B/O YASMEEN",
//     not "Baby YASMEEN", whose meaning differs.
//     "BABY /O X" / "BABY /OF X" (a split B/O) → Baby, name "OF X".
//     DR / MST have no Title option, so they stay in the name.
//  2. The record's title: MR → Mr, MRS → Mrs, MS / MISS → Ms. "MR" is only the
//     default, so a record marked female gets Ms.
//  3. Nothing → Mr (Ms when the record says female).
// Sex: Mr / Master → male, Mrs / Ms → female — the title says it. Baby says
// nothing, so the record's gender is used and the screen asks staff to check
// it (most panel records keep the "male" default, even "BABY FATIMA …").
// Same Title list as the Admission screens: Mr, Ms, Mrs, Master, Baby.

const NAME_TITLES = [
  [/^MASTER(?:\.\s*|\s+)(?=\S)/i, 'Master'],
  [/^BABY(?:\.\s*|\s+)(?=\S)/i, 'Baby'],
  [/^MRS(?:\.\s*|\s+)(?=\S)/i, 'Mrs'],
  [/^MISS(?:\.\s*|\s+)(?=\S)/i, 'Ms'],
  [/^MS(?:\.\s*|\s+)(?=\S)/i, 'Ms'],
  [/^MR(?:\.\s*|\s+)(?=\S)/i, 'Mr'],
];
const RECORD_TITLES = { MR: 'Mr', MRS: 'Mrs', MS: 'Ms', MISS: 'Ms' };

/** { patientTitle, patientName, gender, checkGender } for a panel employee or dependent. */
export function panelPatient(record) {
  const raw = String(record?.name || '').trim().replace(/\s+/g, ' ');
  const female = String(record?.gender || '').trim().toLowerCase() === 'female';
  let name = raw;
  let title = null;
  for (const [re, t] of NAME_TITLES) {
    if (re.test(name)) { title = t; name = name.replace(re, '').trim(); break; }
  }
  if (title) name = name.replace(/^\/\s*OF?(?:\s+|$)/i, 'OF ').trim();
  if (!title && /^B\/O\b/i.test(name)) title = 'Baby';
  if (!title) {
    const fromRecord = RECORD_TITLES[String(record?.title || '').trim().toUpperCase().replace(/\.$/, '')];
    title = fromRecord && !(fromRecord === 'Mr' && female) ? fromRecord : (female ? 'Ms' : 'Mr');
  }
  const gender = title === 'Baby' ? (female ? 'female' : 'male') : (title === 'Mr' || title === 'Master' ? 'male' : 'female');
  return { patientTitle: title, patientName: name || raw, gender, checkGender: title === 'Baby' };
}
