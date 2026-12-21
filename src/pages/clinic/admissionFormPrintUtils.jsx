import { renderToStaticMarkup } from 'react-dom/server';
import { AdmissionPrintTemplate } from './AdmissionPrintTemplate';

// Admission Form used to print via window.print() on the MAIN browser
// window (see printAdmissionForm, removed from Admission.jsx) — on Windows
// that opens a MODAL print dialog that can render behind the window,
// freezing the whole app (all tabs, not just this one) until dismissed.
// This builds a standalone popup document instead (renderToStaticMarkup +
// hand-flattened CSS from Admission.scss's old `.adm-print` block — SCSS
// nesting like `.adm-print .foo` doesn't work outside a Sass build, so it's
// written out flat here), printed the same safe way as the OPD slips.
const ADMISSION_PRINT_CSS = `
* { margin:0; padding:0; box-sizing:border-box; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #000; background: #fff; width: 190mm; margin: auto; }
.adm-print-logo-box { width: 100%; }
.adm-print-logo { width: 100%; height: 50px; }
.adm-print-info-box { position: relative; text-align: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 4px; }
.adm-print-hosp-addr { font-size: 7.5pt; color: #333; margin-top: 2px; }
.adm-print-duplicate { position: absolute; right: 0; top: 0; font-size: 9pt; font-weight: 700; border: 1.5px solid #000; padding: 2px 8px; }
.adm-print-status-bar { display: flex; justify-content: space-between; align-items: center; border: 1px solid #000; padding: 3px 8px; font-size: 9pt; margin-bottom: 0; }
.adm-print-form-title { font-size: 13pt; font-weight: 900; letter-spacing: 1px; }
.adm-print-fields { width: 100%; border-collapse: collapse; border: 1px solid #000; border-top: none; font-size: 9pt; }
.adm-print-fields td { border: 1px solid #000; padding: 3px 6px; vertical-align: top; }
.apf-lbl { font-weight: 600; white-space: nowrap; width: 18%; background: #f5f5f5; }
.apf-val { width: 32%; min-height: 16px; }
.adm-print-recv-line { border: 1px solid #000; border-top: none; padding: 3px 8px; font-size: 9pt; }
.adm-print-section-hdr { text-align: center; font-weight: 700; font-size: 9pt; border: 1px solid #000; border-top: none; padding: 2px; background: #e8e8e8; letter-spacing: 1px; }
.adm-print-history { width: 100%; border-collapse: collapse; border: 1px solid #000; border-top: none; font-size: 9pt; }
.adm-print-history td { border: 1px solid #000; padding: 3px 6px; white-space: nowrap; }
.adm-print-history tr.aph-filled td { white-space: normal; }
.dln { display: inline-block; border-bottom: 1px solid #000; vertical-align: bottom; margin-left: 4px; }
.dln-sm { width: 60px; }
.dln-md { width: 100px; }
.dln-lg { width: 180px; }
.adm-print-oath { border: 1px solid #000; border-top: none; padding: 4px 8px; }
.adm-print-oath-title { text-align: center; font-size: 11pt; font-weight: 700; margin-bottom: 2px; }
.adm-print-oath-text { font-size: 9pt; line-height: 1.5; margin: 0; }
.adm-print-sig-row { display: flex; justify-content: space-between; padding: 6px 8px; font-size: 9pt; }
.adm-print-diag { width: 100%; border-collapse: collapse; border: 1px solid #000; border-top: none; font-size: 9pt; }
.adm-print-diag td { border: 1px solid #000; padding: 4px 6px; }
.apd-lbl { font-weight: 600; white-space: nowrap; width: 18%; background: #f5f5f5; }
.apd-val { min-height: 20px; }
.apd-lbl-sm { width: 12%; }
.apd-val-sm { width: 10%; }
.apd-val--tall { min-height: 60px; }
.adm-print-footer { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 4px; }
.adm-print-form-code { font-size: 8pt; color: #333; }
.adm-print-barcode { height: 32px; }
@page { size: A4 portrait; margin: 8mm 10mm; }
/* One fixed A4 sheet (owner, 2026-10-21): the form fills the printable
   height (297mm − 2×8mm margins) and the code/barcode footer sits at the
   bottom of the page whatever the content above it. */
.adm-print { min-height: 280mm; display: flex; flex-direction: column; }
.adm-print-footer { margin-top: auto; padding-top: 4px; }
/* Fill the whole A4 sheet (owner, 2026-10-28): roomier rows and type, and
   the Diagnosis block stretches to take whatever height is left, so the
   form reaches the barcode footer instead of stopping halfway down. */
body { font-size: 11pt; }
.adm-print-logo { height: 62px; }
.adm-print-hosp-addr { font-size: 8.5pt; }
.adm-print-status-bar { padding: 6px 10px; font-size: 10pt; }
.adm-print-form-title { font-size: 15pt; }
.adm-print-fields, .adm-print-history, .adm-print-diag, .adm-print-recv-line { font-size: 10pt; }
.adm-print-fields td { padding: 7px 8px; }
.adm-print-section-hdr { font-size: 10pt; padding: 4px; }
.adm-print-history td { padding: 7px 8px; }
.adm-print-oath { padding: 8px 10px; }
.adm-print-oath-title { font-size: 13pt; margin-bottom: 4px; }
.adm-print-oath-text { font-size: 10.5pt; line-height: 1.9; }
.adm-print-sig-row { padding: 12px 10px; font-size: 10pt; }
.dln-lg { width: 230px; }
.adm-print-diag { flex: 1 1 auto; height: 30mm; }
.adm-print-diag td { padding: 6px 8px; vertical-align: top; }
.adm-print-barcode { height: 38px; }
/* History tables: fixed column widths so a wider print font can never push
   the "Sig." / "Sign." lines past the right border — each line shrinks to
   its own cell instead. */
.adm-print-history { table-layout: fixed; }
.adm-print-history td { overflow: hidden; }
.adm-print-history .dln { width: 55%; max-width: 100%; }
/* The old software's look (owner, 2026-12-21: "bilkul same"): no boxes —
   each value sits on its own underline, thin rules between the blocks. */
.adm-print-duplicate { border: none; padding: 0; font-size: 13pt; top: auto; bottom: 6px; }
.adm-print-status-bar { border: none; border-bottom: 1px solid #000; padding: 8px 4px; }
.adm-print-form-title { text-decoration: underline; }
.adm-print-fields { border: none; border-collapse: separate; border-spacing: 10px 0; margin: 4px -10px 0; width: calc(100% + 20px); }
.adm-print-fields td { border: none; padding: 7px 2px 3px; vertical-align: bottom; }
.apf-lbl { background: none; font-weight: 400; }
.adm-print-fields td.apf-val { border-bottom: 1px solid #000; }
.adm-print-recv-line { border: none; border-bottom: 1px solid #000; font-weight: 700; padding: 10px 4px 8px; }
.adm-print-section-hdr { border: none; background: none; padding: 6px 0 2px; }
.adm-print-section-hdr span { border-top: 1px solid #000; padding: 2px 40px 0; }
.adm-print-history, .adm-print-history td { border: none; }
.adm-print-history { border-bottom: 1px solid #000; }
.adm-print-history td { padding: 8px 4px; }
.adm-print-oath { border: none; }
.adm-print-diag { border: none; border-top: 1px solid #000; border-bottom: 1px solid #000; }
.adm-print-diag td { border: none; border-bottom: 1px solid #000; }
.apd-lbl { background: none; font-weight: 400; }
.adm-print-diag td.apd-lbl-sm { border-left: 1px solid #000; }
/* Long files stay on one A4 sheet (owner, 2026-12-21): the template adds
   adm-compact-1/2/3 as the Payment / Room History lines grow. */
.adm-compact-1 .adm-print-history td { padding: 4px 4px; }
.adm-compact-1 .adm-print-fields td { padding: 5px 2px 2px; }
.adm-compact-1 .adm-print-oath-text { line-height: 1.6; }
.adm-compact-1 .adm-print-sig-row { padding: 7px 10px; }
.adm-compact-1 .adm-print-diag { height: 22mm; }
.adm-compact-2 .adm-print-logo { height: 50px; }
.adm-compact-2 .adm-print-status-bar { padding: 4px 4px; }
.adm-compact-2 .adm-print-fields td { padding: 3px 2px 1px; font-size: 9.5pt; }
.adm-compact-2 .adm-print-recv-line { padding: 5px 4px 4px; }
.adm-compact-2 .adm-print-history td { padding: 2px 4px; font-size: 9pt; }
.adm-compact-2 .adm-print-oath-text { font-size: 9.5pt; line-height: 1.45; }
.adm-compact-2 .adm-print-sig-row { padding: 5px 10px; }
.adm-compact-2 .adm-print-diag { height: 18mm; }
.adm-compact-2 .adm-print-diag td { padding: 3px 8px; }
.adm-compact-3 .adm-print-logo { height: 44px; }
.adm-compact-3 .adm-print-status-bar { padding: 3px 4px; font-size: 9pt; }
.adm-compact-3 .adm-print-form-title { font-size: 13pt; }
.adm-compact-3 .adm-print-fields td { padding: 2px 2px 1px; font-size: 9pt; }
.adm-compact-3 .adm-print-recv-line { padding: 3px 4px; font-size: 9pt; }
.adm-compact-3 .adm-print-section-hdr { padding: 2px 0 0; font-size: 9pt; }
.adm-compact-3 .adm-print-history td { padding: 1px 4px; font-size: 8.5pt; }
.adm-compact-3 .adm-print-oath-title { font-size: 11pt; margin-bottom: 1px; }
.adm-compact-3 .adm-print-oath-text { font-size: 9pt; line-height: 1.35; }
.adm-compact-3 .adm-print-sig-row { padding: 4px 10px; font-size: 9pt; }
.adm-compact-3 .adm-print-diag { height: 14mm; }
.adm-compact-3 .adm-print-diag td { padding: 2px 8px; font-size: 9pt; }
`;

export function buildAdmissionFormPrintHtml({ form, doctors, roomCategories, availableBeds, isDuplicate, barcodeDataUrl, record, printedBy = '' }) {
  const body = renderToStaticMarkup(
    <AdmissionPrintTemplate
      form={form}
      doctors={doctors}
      roomCategories={roomCategories}
      availableBeds={availableBeds}
      isDuplicate={isDuplicate}
      barcodeDataUrl={barcodeDataUrl}
      record={record}
      printedBy={printedBy}
    />
  );
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<title>Admission Form - ${form.admissionNo || ''}</title>
<style>${ADMISSION_PRINT_CSS}</style>
</head>
<body>
${body}
<script>window.onload = function(){ window.print(); }</script>
</body>
</html>`;
}
