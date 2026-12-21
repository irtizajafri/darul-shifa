// OPD slip for an admitted patient (owner, 2026-12-18): picking a Panel
// admission file under "Admit Patient" makes the slip a Panel slip, with
// company / employee / dependent from the file and no panel popup, and locks
// it there (form.admitPanelFile). Picking a cash file after it, or unticking
// Admit Patient, puts the form back on its normal category. The server
// refuses a cash slip for a Panel file (createOpdVisit).
// categoryKey / normalValue: 'patientCategory' / 'normal' on the OPD forms,
// 'billingType' / 'cash' on the Ambulance slip.

export function leavePanelFile(categoryKey = 'patientCategory', normalValue = 'normal') {
  return { [categoryKey]: normalValue, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null, panelLabel: '', admitPanelFile: false };
}

/** Form fields to merge after the admission `adm` was picked. */
export function admitPanelFields(adm, form, categoryKey = 'patientCategory', normalValue = 'normal') {
  if (String(adm?.patientCategory || '').toLowerCase() === 'panel') {
    return {
      [categoryKey]: 'panel',
      employeeId: null,
      panelCompanyId: adm.panelCompanyId ?? null,
      panelEmployeeId: adm.panelEmployeeId ?? null,
      panelDependentId: adm.panelDependentId ?? null,
      panelLabel: adm.panelLabel || '',
      admitPanelFile: true,
    };
  }
  return form?.admitPanelFile ? leavePanelFile(categoryKey, normalValue) : {};
}

export const PANEL_FILE_NOTE = 'Panel file — slip is Panel';
