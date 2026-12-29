-- 114: medicine of panel slips already on an admission's bill - move it onto
-- that admission (owner, 2026-12-28). Both stores: Al Shifa Pharmacy (part 1)
-- and the Hospital Store / FAIR PRICE (part 2). Needs 113 first.
--
-- RUN IT WITH PSQL. It is a dry run unless told otherwise:
--   psql ... -f 114_pharmacy_slip_to_admission_backfill.sql             -- shows everything, changes NOTHING
--   psql ... -v apply=1 -f 114_pharmacy_slip_to_admission_backfill.sql  -- the same, and saves it
-- Safe to re-run: a second run finds nothing left to do.
--
-- From now on the app does this by itself (pharmacy.service.js
-- syncSlipPharmacy, inventory.service.js syncSlipInventory): a panel slip with
-- an Admit # AND Adjust Payment is billed on that admission's Provisional
-- Bill, so its GDs / GINs / MRNs go there too. This file does the same for
-- slips linked BEFORE that code:
--   * GD / GIN / MRN (both stores): Admission # = the slip's Admit #, Slip #
--     cleared and kept in "movedFromSlipNo".
--   * Al Shifa: each GIN line -> the same Outside Store line ("AL SHIFA
--     HOSPITAL PHARMACY", remarks "GIN <code>", date = GIN date) a GIN on an
--     admission makes (GINs get billedAt); each accepted return -> its minus
--     line ("Return: ...", remarks "MRN <code>", date = the day it was
--     accepted, Pakistan time).
--   * Hospital Store: the GIN / MRN Sales Invoice lines on the slip
--     ('panel_opd', Slip #) -> the admission ('admission', Admission #), so
--     FAIR PRICE shows them on the Provisional Bill and the slip's panel bill
--     drops them. Lines not tied to a GIN / MRN stay on the slip (counted).
-- Left as they are (listed with the reason):
--   * the admission is not found, or its file is closed / wiped out;
--   * the slip's panel cheque has come in (its bill is final);
--   * the slip is cancelled, or Adjust Payment is not ticked;
--   * Al Shifa: the "AL SHIFA HOSPITAL PHARMACY" Outside Store does not exist;
--   * Hospital Store: a Sales Invoice that also holds other lines (open the
--     slip in Full Slip Edit and Save - the app moves it).
-- D&R ALREADY OPENED (listed): the Discharge Bill took its Pharmacy rows when
-- it was first opened, so after saving, add / correct the Pharmacy rows on
-- that Discharge Bill by hand.

\set ON_ERROR_STOP on
\set QUIET on
\if :{?apply}
\else
  \set apply 0
\endif
\pset pager off
\pset null '-'

BEGIN;
SET LOCAL client_min_messages = warning;

\echo ''
\echo '##### PART 1: AL SHIFA HOSPITAL PHARMACY #####'

-- The store the lines go under (by name, the active one first) -------------
CREATE TEMP TABLE m_store ON COMMIT DROP AS
SELECT id FROM "ClinicPharmacyStore"
 WHERE upper(regexp_replace(trim(name), '\s+', ' ', 'g')) = 'AL SHIFA HOSPITAL PHARMACY'
 ORDER BY (status = 'active') DESC, id
 LIMIT 1;

-- Slips that still hold pharmacy rows and carry an Admit # ------------------
CREATE TEMP TABLE m_slip ON COMMIT DROP AS
SELECT v.id AS visit_id, v."serialNo" AS slip, v."patientName" AS patient, v.status AS slip_status,
       v."adjustPayment" AS adjust, trim(v."admitNo") AS admit_no,
       a.id AS adm_id, a.status AS file_status,
       EXISTS (SELECT 1 FROM "ClinicPanelChequeReceiptOpdItem" c WHERE c."opdVisitId" = v.id) AS cheque,
       EXISTS (SELECT 1 FROM "ClinicDischargeBillItem" d WHERE d."admissionId" = a.id) AS dr_opened,
       (SELECT count(*) FROM "PharmacyGD" g WHERE g."opdSlipNo" = v."serialNo") AS gds,
       (SELECT count(*) FROM "PharmacyGIN" g WHERE g."opdSlipNo" = v."serialNo") AS gins,
       (SELECT count(*) FROM "PharmacyMRN" m WHERE m."opdSlipNo" = v."serialNo") AS mrns,
       (SELECT coalesce(sum(g."totalAmount"), 0) FROM "PharmacyGIN" g WHERE g."opdSlipNo" = v."serialNo") AS issued,
       (SELECT coalesce(sum(m."totalAmount"), 0) FROM "PharmacyMRN" m WHERE m."opdSlipNo" = v."serialNo" AND m.status = 'accepted') AS returned
  FROM "ClinicOpdVisit" v
  LEFT JOIN "ClinicAdmission" a ON a."admissionNo" = trim(v."admitNo")
 WHERE coalesce(trim(v."admitNo"), '') <> ''
   AND (EXISTS (SELECT 1 FROM "PharmacyGD" g WHERE g."opdSlipNo" = v."serialNo")
     OR EXISTS (SELECT 1 FROM "PharmacyGIN" g WHERE g."opdSlipNo" = v."serialNo")
     OR EXISTS (SELECT 1 FROM "PharmacyMRN" m WHERE m."opdSlipNo" = v."serialNo"));

ALTER TABLE m_slip ADD COLUMN why text;
UPDATE m_slip SET why = CASE
  WHEN slip_status <> 'active'              THEN 'slip cancelled'
  WHEN NOT adjust                           THEN 'Adjust Payment not ticked (slip billed on its own)'
  WHEN adm_id IS NULL                       THEN 'admission not found'
  WHEN file_status IN ('closed', 'wipeout') THEN 'admission file ' || file_status
  WHEN cheque                               THEN 'panel cheque received on the slip'
  WHEN gins + mrns > 0 AND NOT EXISTS (SELECT 1 FROM m_store) THEN 'Outside Store AL SHIFA HOSPITAL PHARMACY missing'
END;

\echo ''
\echo '=== PREVIEW: slips with an Admit # that still hold pharmacy medicine ==='
SELECT slip AS "Slip #", patient AS "Patient", admit_no AS "Admission #", coalesce(file_status, '-') AS "File",
       gds AS "GD", gins AS "GIN", mrns AS "MRN",
       to_char(issued, 'FM999,999,990.00') AS "Issued", to_char(returned, 'FM999,999,990.00') AS "Returned",
       to_char(issued - returned, 'FM999,999,990.00') AS "Net",
       CASE WHEN dr_opened THEN 'YES - fix D&R by hand' ELSE 'no' END AS "D&R opened",
       coalesce(why, 'MOVE') AS "Action"
  FROM m_slip ORDER BY (why IS NULL) DESC, admit_no, slip;

CREATE TEMP TABLE m_move ON COMMIT DROP AS SELECT * FROM m_slip WHERE why IS NULL;

\echo ''
\echo '=== TOTAL to move ==='
SELECT count(*) AS "Slips", coalesce(sum(gds), 0) AS "GD", coalesce(sum(gins), 0) AS "GIN", coalesce(sum(mrns), 0) AS "MRN",
       to_char(coalesce(sum(issued - returned), 0), 'FM999,999,990.00') AS "Net to admissions",
       count(*) FILTER (WHERE dr_opened) AS "D&R already opened"
  FROM m_move;

-- Rows that move (ids kept before the Slip # is cleared) -------------------
CREATE TEMP TABLE m_gin ON COMMIT DROP AS
SELECT g.id, g.code, g."issueDate", g."createdByName", m.adm_id, m.admit_no, m.slip
  FROM "PharmacyGIN" g JOIN m_move m ON g."opdSlipNo" = m.slip;
CREATE TEMP TABLE m_mrn ON COMMIT DROP AS
SELECT r.id, r.code, r.status, r."verifiedAt", r."returnDate", r."verifiedByName", m.adm_id, m.admit_no, m.slip
  FROM "PharmacyMRN" r JOIN m_move m ON r."opdSlipNo" = m.slip;

UPDATE "PharmacyGD" g SET "admissionNumber" = m.admit_no, "opdSlipNo" = NULL, "movedFromSlipNo" = m.slip
  FROM m_move m WHERE g."opdSlipNo" = m.slip;
UPDATE "PharmacyGIN" g SET "admissionNumber" = x.admit_no, "opdSlipNo" = NULL, "movedFromSlipNo" = x.slip, "billedAt" = now()
  FROM m_gin x WHERE g.id = x.id;
UPDATE "PharmacyMRN" r SET "admissionNumber" = x.admit_no, "opdSlipNo" = NULL, "movedFromSlipNo" = x.slip
  FROM m_mrn x WHERE r.id = x.id;

-- The Provisional Bill lines a GIN / accepted MRN on the admission makes ---
INSERT INTO "ClinicProvisionalPharmacyItem"
  ("admissionId", "storeId", medicine, qty, rate, amount, "medDate", remarks, "createdByName", "sourceGinItemId", "createdAt", "updatedAt")
SELECT x.adm_id, (SELECT id FROM m_store), i."medicineName", i.quantity, i.rate, i.amount, x."issueDate",
       'GIN ' || x.code, x."createdByName", i.id, now(), now()
  FROM m_gin x JOIN "PharmacyGINItem" i ON i."ginId" = x.id
 WHERE NOT EXISTS (SELECT 1 FROM "ClinicProvisionalPharmacyItem" p WHERE p."sourceGinItemId" = i.id)
 ORDER BY x.id, i.id;

INSERT INTO "ClinicProvisionalPharmacyItem"
  ("admissionId", "storeId", medicine, qty, rate, amount, "medDate", remarks, "createdByName", "sourceMrnItemId", "createdAt", "updatedAt")
SELECT x.adm_id, (SELECT id FROM m_store), 'Return: ' || i."medicineName", -i.quantity, i.rate, -i.amount,
       CASE WHEN x."verifiedAt" IS NOT NULL
            THEN date_trunc('day', (x."verifiedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Karachi')
            ELSE x."returnDate" END,
       'MRN ' || x.code, x."verifiedByName", i.id, now(), now()
  FROM m_mrn x JOIN "PharmacyMRNItem" i ON i."mrnId" = x.id
 WHERE x.status = 'accepted'
   AND EXISTS (SELECT 1 FROM "ClinicProvisionalPharmacyItem" p WHERE p."sourceGinItemId" = i."ginItemId" AND p."admissionId" = x.adm_id)
   AND NOT EXISTS (SELECT 1 FROM "ClinicProvisionalPharmacyItem" p WHERE p."sourceMrnItemId" = i.id)
 ORDER BY x.id, i.id;

\echo ''
\echo '=== CHECK: lines now on the admissions moved to ==='
SELECT m.admit_no AS "Admission #", count(p.id) AS "AL SHIFA lines",
       to_char(coalesce(sum(p.amount), 0), 'FM999,999,990.00') AS "Amount"
  FROM (SELECT DISTINCT admit_no, adm_id FROM m_move) m
  LEFT JOIN "ClinicProvisionalPharmacyItem" p
    ON p."admissionId" = m.adm_id
   AND (p."sourceGinItemId" IN (SELECT i.id FROM "PharmacyGINItem" i JOIN m_gin g ON g.id = i."ginId")
     OR p."sourceMrnItemId" IN (SELECT i.id FROM "PharmacyMRNItem" i JOIN m_mrn r ON r.id = i."mrnId"))
 GROUP BY m.admit_no ORDER BY 1;

\echo ''
\echo '##### PART 2: HOSPITAL STORE (FAIR PRICE) #####'

-- Slips that still hold Hospital Store rows and carry an Admit # -----------
CREATE TEMP TABLE i_slip ON COMMIT DROP AS
SELECT v.id AS visit_id, v."serialNo" AS slip, v."patientName" AS patient, v.status AS slip_status,
       v."adjustPayment" AS adjust, trim(v."admitNo") AS admit_no,
       a.id AS adm_id, a.status AS file_status,
       EXISTS (SELECT 1 FROM "ClinicPanelChequeReceiptOpdItem" c WHERE c."opdVisitId" = v.id) AS cheque,
       EXISTS (SELECT 1 FROM "ClinicDischargeBillItem" d WHERE d."admissionId" = a.id) AS dr_opened,
       (SELECT count(*) FROM "InventoryGDHeader" g WHERE g."opdSlipNo" = v."serialNo") AS gds,
       (SELECT count(*) FROM "InventoryGIN" g WHERE g."opdSlipNo" = v."serialNo") AS gins,
       (SELECT count(*) FROM "InventoryMRN" m WHERE m."opdSlipNo" = v."serialNo") AS mrns
  FROM "ClinicOpdVisit" v
  LEFT JOIN "ClinicAdmission" a ON a."admissionNo" = trim(v."admitNo")
 WHERE coalesce(trim(v."admitNo"), '') <> ''
   AND (EXISTS (SELECT 1 FROM "InventoryGDHeader" g WHERE g."opdSlipNo" = v."serialNo")
     OR EXISTS (SELECT 1 FROM "InventoryGIN" g WHERE g."opdSlipNo" = v."serialNo")
     OR EXISTS (SELECT 1 FROM "InventoryMRN" m WHERE m."opdSlipNo" = v."serialNo"));

-- Their GIN / MRN bill lines still on the slip's panel bill ----------------
CREATE TEMP TABLE i_line ON COMMIT DROP AS
SELECT s.id, s."headerId", s."totalAmount", x.slip
  FROM i_slip x
  JOIN "InventorySalesInvoice" s ON s."customerType" = 'panel_opd' AND s."customerName" = x.slip
 WHERE s."ginId" IN (SELECT g.id FROM "InventoryGIN" g WHERE g."opdSlipNo" = x.slip)
    OR s."ginItemId" IN (SELECT i.id FROM "InventoryGINItem" i JOIN "InventoryGIN" g ON g.id = i."ginId" WHERE g."opdSlipNo" = x.slip)
    OR s."mrnItemId" IN (SELECT i.id FROM "InventoryMRNItem" i JOIN "InventoryMRN" m ON m.id = i."mrnId" WHERE m."opdSlipNo" = x.slip);

ALTER TABLE i_slip ADD COLUMN amount numeric, ADD COLUMN stray bigint, ADD COLUMN mixed text, ADD COLUMN why text;
UPDATE i_slip x SET
  amount = (SELECT coalesce(sum(l."totalAmount"), 0) FROM i_line l WHERE l.slip = x.slip),
  stray  = (SELECT count(*) FROM "InventorySalesInvoice" s
             WHERE s."customerType" = 'panel_opd' AND s."customerName" = x.slip
               AND s.id NOT IN (SELECT l.id FROM i_line l)),
  mixed  = (SELECT string_agg(DISTINCT h.code, ', ') FROM i_line l
              JOIN "InventorySalesInvoiceHeader" h ON h.id = l."headerId"
             WHERE l.slip = x.slip
               AND EXISTS (SELECT 1 FROM "InventorySalesInvoice" o
                            WHERE o."headerId" = l."headerId" AND o.id NOT IN (SELECT id FROM i_line WHERE slip = x.slip)));
UPDATE i_slip SET why = CASE
  WHEN slip_status <> 'active'              THEN 'slip cancelled'
  WHEN NOT adjust                           THEN 'Adjust Payment not ticked (slip billed on its own)'
  WHEN adm_id IS NULL                       THEN 'admission not found'
  WHEN file_status IN ('closed', 'wipeout') THEN 'admission file ' || file_status
  WHEN cheque                               THEN 'panel cheque received on the slip'
  WHEN mixed IS NOT NULL                    THEN 'Sales Invoice ' || mixed || ' also holds other lines - open the slip in Full Slip Edit and Save'
END;

\echo ''
\echo '=== PREVIEW: slips with an Admit # that still hold Hospital Store medicine ==='
SELECT slip AS "Slip #", patient AS "Patient", admit_no AS "Admission #", coalesce(file_status, '-') AS "File",
       gds AS "GD", gins AS "GIN", mrns AS "MRN",
       to_char(amount, 'FM999,999,990.00') AS "Bill lines (net)",
       CASE WHEN stray > 0 THEN stray || ' stay on slip' ELSE '-' END AS "Not GIN-linked",
       CASE WHEN dr_opened THEN 'YES - fix D&R by hand' ELSE 'no' END AS "D&R opened",
       coalesce(why, 'MOVE') AS "Action"
  FROM i_slip ORDER BY (why IS NULL) DESC, admit_no, slip;

CREATE TEMP TABLE i_move ON COMMIT DROP AS SELECT * FROM i_slip WHERE why IS NULL;

\echo ''
\echo '=== TOTAL to move ==='
SELECT count(*) AS "Slips", coalesce(sum(gds), 0) AS "GD", coalesce(sum(gins), 0) AS "GIN", coalesce(sum(mrns), 0) AS "MRN",
       to_char(coalesce(sum(amount), 0), 'FM999,999,990.00') AS "Net to admissions",
       count(*) FILTER (WHERE dr_opened) AS "D&R already opened"
  FROM i_move;

-- Lines and their invoices first (they are found by the Slip # cleared below)
CREATE TEMP TABLE i_mline ON COMMIT DROP AS
SELECT l.id, l."headerId", m.admit_no FROM i_line l JOIN i_move m ON m.slip = l.slip;

UPDATE "InventorySalesInvoice" s SET "customerType" = 'admission', "customerName" = x.admit_no, "updatedAt" = now()
  FROM i_mline x WHERE s.id = x.id;
UPDATE "InventorySalesInvoiceHeader" h SET "customerType" = 'admission', "customerName" = x.admit_no, "updatedAt" = now()
  FROM (SELECT DISTINCT "headerId", admit_no FROM i_mline WHERE "headerId" IS NOT NULL) x WHERE h.id = x."headerId";

UPDATE "InventoryGDHeader" g SET "admissionNumber" = m.admit_no, "opdSlipNo" = NULL, "movedFromSlipNo" = m.slip, "updatedAt" = now()
  FROM i_move m WHERE g."opdSlipNo" = m.slip;
UPDATE "InventoryGIN" g SET "admissionNumber" = m.admit_no, "opdSlipNo" = NULL, "movedFromSlipNo" = m.slip, "updatedAt" = now()
  FROM i_move m WHERE g."opdSlipNo" = m.slip;
UPDATE "InventoryMRN" r SET "admissionNumber" = m.admit_no, "opdSlipNo" = NULL, "movedFromSlipNo" = m.slip, "updatedAt" = now()
  FROM i_move m WHERE r."opdSlipNo" = m.slip;

\echo ''
\echo '=== CHECK: FAIR PRICE lines now on the admissions moved to ==='
SELECT m.admit_no AS "Admission #", count(x.id) AS "Lines moved",
       to_char(coalesce(sum(s."totalAmount"), 0), 'FM999,999,990.00') AS "Amount",
       bool_and(s."customerType" = 'admission' AND s."customerName" = m.admit_no) AS "On admission"
  FROM (SELECT DISTINCT admit_no FROM i_move) m
  LEFT JOIN i_mline x ON x.admit_no = m.admit_no
  LEFT JOIN "InventorySalesInvoice" s ON s.id = x.id
 GROUP BY m.admit_no ORDER BY 1;

\if :apply
  COMMIT;
  \echo '=== SAVED ==='
\else
  ROLLBACK;
  \echo '=== DRY RUN: nothing was changed. Run again with -v apply=1 to save. ==='
\endif
