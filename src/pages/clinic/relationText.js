import { nameWithoutTitle } from '../../utils/patientName';

// Relation line on admission prints / screens (owner, 2026-10-21): use the
// admission's own Relation (type + name, filled on Admission / Admission
// Adjustment — or from the panel pick) instead of guessing S/o / D/o from
// Sex and printing Responsible Party. Older admissions saved before the
// Relation field was in use fall back to Responsible Party.
const TYPE_LABEL = { son: 'S/o', daughter: 'D/o', wife: 'W/o', husband: 'H/o', father: 'F/o', mother: 'M/o', self: 'Self' };

export function relationTypeLabel(type, fallback = 'S/o') {
  const v = String(type || '').trim();
  if (!v) return fallback;
  if (/^[a-z]\/o$/i.test(v)) return v.charAt(0).toUpperCase() + '/o';
  return TYPE_LABEL[v.toLowerCase()] || v;
}

// → { label: 'W/o', name: 'ABBAS ALI' }
// Relation "Self" (owner, 2026-12-21): "Self — SYED ASGHAR ALI", the patient's
// own name without its title, as the old software printed it — it used to
// fall back to S/o + Responsible Party when no relation name was typed.
export function relationParts(admission, fallbackLabel = 'S/o') {
  const name = String(admission?.relationName || '').trim();
  if (String(admission?.relationType || '').trim().toLowerCase() === 'self') {
    return { label: 'Self', name: name || nameWithoutTitle(admission?.patientName) };
  }
  if (name) return { label: relationTypeLabel(admission.relationType, fallbackLabel), name };
  return { label: fallbackLabel, name: admission?.responsibleParty || '' };
}
