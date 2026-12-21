// Patient name with its title, printed once (owner, 2026-12-18). Title "Mr" +
// name "MR SANA HAIDER" used to print "Mr MR SANA HAIDER". When the name
// already starts with a title, that one is kept and the Title / Patient Type
// is not added again. The name's own title is usually the right one: the
// form's "Mr" / "MAST" is only the default ("Mr" + "MS. MESHA ANJUM").
// The server has the same rule: hospital-hms-backend/src/utils/patientName.js.

const NAME_TITLE_RE = /^(?:MASTER|MAST|MRS|MR|MISS|MST|MS|BABY|B\/O|INFANT|DR|PROF)(?:\.\s*|\s+)(?=\S)/i;

/** True when the name itself starts with a title ("MR ALI", "MRS. SANA", "B/O YASMEEN"). */
export function nameHasTitle(name) {
  return NAME_TITLE_RE.test(String(name ?? '').trim());
}

/** The title to show before this name: '' when the name already has one. */
export function titleFor(title, name) {
  return nameHasTitle(name) ? '' : String(title ?? '').trim();
}

/** "MR SYED ALI" → "SYED ALI": the name with its own leading title taken off. */
export function nameWithoutTitle(name) {
  return String(name ?? '').trim().replace(NAME_TITLE_RE, '').trim();
}

/** "Mr" + "ALI" → "Mr ALI"; "Mr" + "MR ALI" → "MR ALI". */
export function fullPatientName(title, name) {
  const n = String(name ?? '').trim();
  return [titleFor(title, n), n].filter(Boolean).join(' ');
}

/**
 * A typed name that starts with one of the form's titles → { title, name }
 * with the title moved to the form's Title / Patient Type list; null when
 * the name has no title the form offers (DR / MST stay in the name).
 * `options` is the form's list, e.g. ['Mr', 'Ms', 'Mrs', 'Master', 'Baby'] or
 * ['MAST', 'MR', 'MRS', 'MISS', 'MS', 'BABY', 'BABY OF', 'INFANT'].
 */
export function splitTypedTitle(name, options) {
  const raw = String(name ?? '');
  const m = raw.trim().match(/^(MASTER|MAST|MRS|MR|MISS|MS|BABY)(?:\.\s*|\s+)(?=\S)/i);
  if (!m) return null;
  const word = m[1].toUpperCase();
  const wanted = { MASTER: ['MASTER', 'MAST'], MAST: ['MAST', 'MASTER'], MRS: ['MRS'], MR: ['MR'], MISS: ['MISS', 'MS'], MS: ['MS'], BABY: ['BABY'] }[word];
  const title = wanted.map((w) => (options || []).find((o) => String(o).toUpperCase() === w)).find(Boolean);
  if (!title) return null;
  const rest = raw.trim().slice(m[0].length).trim();
  // "BABY OF FATIMA" → the OPD "BABY OF" option, name "FATIMA".
  const babyOf = word === 'BABY' && (options || []).find((o) => String(o).toUpperCase() === 'BABY OF');
  const ofRest = rest.match(/^OF\s+(?=\S)/i);
  if (babyOf && ofRest) return { title: babyOf, name: rest.slice(ofRest[0].length).trim() };
  return { title, name: rest };
}

/**
 * When staff leave the name box: a title typed into the name ("MR ALI")
 * moves to the form's title list (Title "Mr", name "ALI"), so the saved name
 * carries no title. Sex follows the title, except Baby, which says nothing.
 * Returns the same form object when there is nothing to move.
 */
export function moveTitleOutOfName(form, { options, titleKey, nameKey = 'patientName', genderFor }) {
  const s = splitTypedTitle(form?.[nameKey], options);
  if (!s) return form;
  const g = /^baby/i.test(s.title) ? null : genderFor?.(s.title);
  return { ...form, [titleKey]: s.title, [nameKey]: s.name, ...(g ? { gender: g } : {}) };
}
