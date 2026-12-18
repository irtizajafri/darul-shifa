// Patient name with its title, printed once (owner, 2026-12-18). Title "Mr" +
// name "MR SANA HAIDER" used to print "Mr MR SANA HAIDER". When the name
// already starts with a title, that one is kept and the Title / Patient Type
// is not added again. The name's own title is usually the right one: the
// form's "Mr" / "MAST" is only the default ("Mr" + "MS. MESHA ANJUM").
// The website has the same rule: src/utils/patientName.js.

const NAME_TITLE_RE = /^(?:MASTER|MAST|MRS|MR|MISS|MST|MS|BABY|B\/O|INFANT|DR|PROF)(?:\.\s*|\s+)(?=\S)/i;

/** True when the name itself starts with a title ("MR ALI", "MRS. SANA", "B/O YASMEEN"). */
const nameHasTitle = (name) => NAME_TITLE_RE.test(String(name ?? '').trim());

/** "Mr" + "ALI" → "Mr ALI"; "Mr" + "MR ALI" → "MR ALI". */
function fullPatientName(title, name) {
  const n = String(name ?? '').trim();
  const t = nameHasTitle(n) ? '' : String(title ?? '').trim();
  return [t, n].filter(Boolean).join(' ');
}

module.exports = { nameHasTitle, fullPatientName };
