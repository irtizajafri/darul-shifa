// Administrative Expense by department (owner, 2026-12-04; migration 094).
// A doctor's admin charge applies on a slip when it is switched on for the
// doctor (Doctor Parameters) and their department list is empty — every
// department, as before — or holds the slip's department. E.g. a doctor who
// is a Consultant and also a Sonologist: ticked for Consultant OPD only, so
// their Ultrasound slips carry no admin charge.
// Same rule as the server's adminExpenseApplies (clinic.service.js).

const norm = (s) => String(s || '').trim().toLowerCase();

// The slip screens' own department names (what slips store) — the choices on
// the Doctor Parameters form.
export const SLIP_DEPARTMENTS = [
  'Consultant OPD', 'General OPD', 'Emergency', 'Dental OPD',
  'Ultra Sound, Echo & Color Doppler', 'Laboratory', 'Radiology',
  'Blood Bank', 'Therapy', 'Miscellaneous',
];

export function adminExpenseApplies(doctor, departmentName) {
  if (!doctor?.administrativeExpenseEnabled) return false;
  const list = Array.isArray(doctor.adminExpenseDepartments) ? doctor.adminExpenseDepartments : [];
  return !list.length || list.some((d) => norm(d) === norm(departmentName));
}
