// Patient Category of an admission. One list for the Admission form and
// Admission Adjustment. They used to keep separate copies, and JazzCash
// (2f54c90) only reached the Admission form (owner, 2026-12-23). Online
// added the same day: a cash file whose advance is paid online.
// Values are what ClinicAdmission.patientCategory stores.
export const ADMISSION_CATEGORIES = [
  { value: 'staff',         label: 'Staff' },
  { value: 'panel',         label: 'Panel' },
  { value: 'complementary', label: 'Compl.' },
  { value: 'private',       label: 'Private' },
  { value: 'cc',            label: 'CC' },
  { value: 'jazzcash',      label: 'JazzCash' },
  { value: 'online',        label: 'Online' },
];
