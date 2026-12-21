-- 110: what each voucher line paid - put back on the right line, then the
-- OPD "Paid" rows of Consultant Payment History (server findings, 2026-12-21).
--
-- RUN IT WITH PSQL. It is a dry run unless told otherwise:
--   psql ... -f 110_opd_doctor_fee_paid_links.sql                 -- shows everything, changes NOTHING
--   psql ... -v apply=1 -f 110_opd_doctor_fee_paid_links.sql      -- the same, and saves it
-- Safe to re-run: a second run finds nothing left to do.
--
-- Two old faults:
--  1. Day Close (flashDraftsToVouchers) paired its drafts with the new
--     voucher's lines by position, but read the lines back without an order.
--     Postgres then gives them as they lie on disk, so in some vouchers every
--     line got another line's paidRefs / GRN / fee links. Totals, amounts and
--     payees were always right. Fixed in accounts.service.js (orderBy id).
--  2. The Doctor payee popup never wrote the rows the report reads for OPD
--     "Paid" (AccVoucherExpenseEntryOpdDoctorFee), so it was always 0.00.
--
-- Step 1 - which line each posted draft became. NOT by position:
--     a. same account, payee and amount, and as many such drafts as lines
--        (identical lines pair in their own order - they are interchangeable);
--        With fewer lines than drafts (one of three same lines was taken out),
--        the drafts whose items are still paid, when they are exactly as many
--        as the lines;
--     b. of what is left: same account and payee, the only one on both sides,
--        and the line was made by that Day Close (amount corrected later);
--     c. of what is left: one draft and one Day Close line, nothing else.
--   A Day Close line has exactly its voucher's createdAt; a line added later
--   has its own.
-- Step 2 - a voucher is put right only when EVERY draft in it that paid
--   something has its line (or its line was taken out and its items are unpaid
--   again / paid by another voucher), and no paired line carries something
--   that came from none of its drafts. Any other voucher is left as it is and
--   listed.
-- Step 3 - OPD "Paid" rows for every line that records OPD slips. Amount =
--   what the payee popup pays (opdDoctorLinePayable in accounts.service.js).
--   The rows are scaled to the line's own amount only when the line paid
--   nothing else AND its slips are certainly its own: proven above, or the
--   line was saved by itself ("+ Confirm").
-- Step 4 - lists for the owner. Nothing in them is changed here.
--
-- No voucher, amount, fee, balance or paid / unpaid flag is changed.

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

-- the drafts Day Close posted, with what each one paid --------------------
CREATE TEMP TABLE m_draft ON COMMIT DROP AS
SELECT d.id AS draft_id, d."postedVoucherId" AS vid, d."createdAt" AS made,
       d."mainGlId" AS gl, d."subGlId" AS sgl, d."mainAccountId" AS ma, coalesce(d."subAccountId", 0) AS sa,
       coalesce(btrim(d."payeeName"), '') AS payee, d.amount,
       CASE WHEN jsonb_typeof(d."visitIds") = 'array' THEN d."visitIds" ELSE '[]'::jsonb END AS visit_ids,
       CASE WHEN jsonb_typeof(d."consultantFeeItemIds") = 'array' THEN d."consultantFeeItemIds" ELSE '[]'::jsonb END AS fee_ids,
       CASE WHEN coalesce(d."salaryEmpCode", '') <> '' AND coalesce(d."salaryMonth", '') <> '' AND coalesce(d."salaryYear", '') <> ''
            THEN jsonb_build_object('empCode', d."salaryEmpCode", 'month', d."salaryMonth", 'year', d."salaryYear") END AS salary
  FROM "AccVoucherExpenseDraft" d
 WHERE d.status = 'posted' AND d."postedVoucherId" IS NOT NULL AND d."clinicRefundKind" IS NULL;

-- one row per thing a draft paid: v = old visit, opd = OPD doctor line,
-- ant = antenatal, adm = administrative expense, sal = salary month
CREATE TEMP TABLE m_draft_ref ON COMMIT DROP AS
SELECT DISTINCT d.draft_id, d.vid,
       CASE WHEN x.v LIKE 'opd-%' THEN 'opd' WHEN x.v LIKE 'ant-%' THEN 'ant' WHEN x.v LIKE 'adm-%' THEN 'adm' ELSE 'v' END AS kind,
       ltrim(regexp_replace(x.v, '^(opd|ant|adm)-', ''), '0') AS ref
  FROM m_draft d CROSS JOIN LATERAL jsonb_array_elements_text(d.visit_ids) AS x(v)
 WHERE x.v ~ '^((opd|ant|adm)-)?0*[1-9][0-9]*$'
UNION
SELECT d.draft_id, d.vid, 'sal', (d.salary->>'empCode') || '|' || (d.salary->>'month') || '|' || (d.salary->>'year')
  FROM m_draft d WHERE d.salary IS NOT NULL;

CREATE TEMP TABLE m_draft_set ON COMMIT DROP AS
SELECT draft_id, vid, array_agg(kind || ':' || ref ORDER BY kind || ':' || ref) AS refs FROM m_draft_ref GROUP BY 1, 2;

-- the lines of those vouchers, with what each one records now -------------
CREATE TEMP TABLE m_line ON COMMIT DROP AS
SELECT e.id AS entry_id, e."voucherId" AS vid, (e."createdAt" = v."createdAt") AS by_day_close,
       e."mainGlId" AS gl, e."subGlId" AS sgl, e."mainAccountId" AS ma, coalesce(e."subAccountId", 0) AS sa,
       coalesce(btrim(e."payeeName"), '') AS payee, e.amount, e."paidRefs" AS paid_refs
  FROM "AccVoucherExpenseEntry" e JOIN "AccVoucherExpense" v ON v.id = e."voucherId"
 WHERE e."voucherId" IN (SELECT vid FROM m_draft)
   AND coalesce(e.particulars, '') NOT LIKE 'AMOUNT REFUND TO THE PATIENT AGAINST %';

-- every line of the books, one row per thing it records
CREATE TEMP VIEW m_ref_now AS
SELECT e.id AS entry_id, e."voucherId" AS vid, k.kind, x.v AS ref
  FROM "AccVoucherExpenseEntry" e
 CROSS JOIN (VALUES ('v', 'visitIds'), ('opd', 'opdDoctorIds'), ('ant', 'antenatalIds'), ('adm', 'adminExpenseVisitIds'),
                    ('util', 'utilityBillIds'), ('mnt', 'maintenanceIds')) AS k(kind, field)
 CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e."paidRefs"->k.field) = 'array' THEN e."paidRefs"->k.field ELSE '[]'::jsonb END) AS x(v)
UNION
SELECT e.id, e."voucherId", 'sal', (e."paidRefs"->'salary'->>'empCode') || '|' || (e."paidRefs"->'salary'->>'month') || '|' || (e."paidRefs"->'salary'->>'year')
  FROM "AccVoucherExpenseEntry" e WHERE coalesce(e."paidRefs"->'salary'->>'empCode', '') <> '';

CREATE TEMP TABLE m_line_set ON COMMIT DROP AS
SELECT entry_id, vid, array_agg(kind || ':' || ref ORDER BY kind || ':' || ref) AS refs
  FROM m_ref_now WHERE vid IN (SELECT vid FROM m_draft) GROUP BY 1, 2;

-- everything a draft paid, GRNs and IPD fees included (opdv- of the IPD fee
-- popup is the same OPD line as opd-)
CREATE TEMP TABLE m_draft_item ON COMMIT DROP AS
SELECT draft_id, vid, kind, ref FROM m_draft_ref
UNION SELECT d.draft_id, d.vid, 'grn', g."grnId"::text FROM m_draft d JOIN "AccVoucherExpenseDraftGrn" g ON g."draftId" = d.draft_id
UNION SELECT d.draft_id, d.vid, replace(split_part(x.v, '-', 1), 'opdv', 'opd'), split_part(x.v, '-', 2)
  FROM m_draft d CROSS JOIN LATERAL jsonb_array_elements_text(d.fee_ids) AS x(v) WHERE x.v ~ '^(dbi|opdv)-[0-9]+$';

-- a name, a paper number, an amount and paid / unpaid for any item
CREATE TEMP VIEW m_item_now AS
SELECT 'opd' AS kind, od.id::text AS ref, 'Slip ' || o."serialNo" AS paper, d.name AS who, od.amount::numeric AS amount, od."isPaid" AS paid
  FROM "ClinicOpdVisitDoctor" od JOIN "ClinicOpdVisit" o ON o.id = od."visitId" LEFT JOIN "ClinicDoctor" d ON d.id = od."doctorId"
UNION ALL SELECT 'v', pv.id::text, 'Old slip ' || coalesce(pv."serialNo"::text, '-'), pv.doctor, pv.received::numeric, pv."isPaid" FROM "PatientVisit" pv
UNION ALL SELECT 'ant', a.id::text, 'Antenatal ' || coalesce(nullif(a."antenatalNo", ''), a."serialNo", a.id::text), NULL, a.amount::numeric, a."isPaid" FROM "ClinicAntenatal" a
UNION ALL SELECT 'adm', o.id::text, 'Admin. expense of slip ' || o."serialNo", NULL, o."adminExpenseAmount"::numeric, o."adminExpensePaidAt" IS NOT NULL FROM "ClinicOpdVisit" o
UNION ALL SELECT 'grn', g.id::text, 'GRN ' || g.code, s.name, g."totalAmount"::numeric, g."isPaid" FROM "InventoryGRN" g LEFT JOIN "InventorySupplier" s ON s.id = g."supplierId"
UNION ALL SELECT 'dbi', b.id::text, 'Final Bill of admission ' || a."admissionNo", d.name, coalesce(nullif(b."doctorFee", 0), b.amount)::numeric, b."isPaid"
  FROM "ClinicDischargeBillItem" b JOIN "ClinicAdmission" a ON a.id = b."admissionId" LEFT JOIN "ClinicDoctor" d ON d.id = b."doctorId"
UNION ALL SELECT DISTINCT 'sal', i.ref, 'Salary ' || replace(i.ref, '|', ' / '), NULL, NULL::numeric,
       EXISTS (SELECT 1 FROM "EmployeeSalaryPayment" p WHERE p."empCode" || '|' || p."salaryMonth" || '|' || p."salaryYear" = i.ref) 
  FROM (SELECT kind, ref FROM m_draft_item UNION SELECT kind, ref FROM m_ref_now) i WHERE i.kind = 'sal';

-- which voucher records what (own records and link rows)
CREATE TEMP TABLE m_ref_other ON COMMIT DROP AS
SELECT DISTINCT kind, ref, vid FROM m_ref_now
UNION SELECT 'grn', l."grnId"::text, e."voucherId" FROM "AccVoucherExpenseEntryGrn" l JOIN "AccVoucherExpenseEntry" e ON e.id = l."voucherExpenseEntryId"
UNION SELECT 'dbi', l."dischargeBillItemId"::text, e."voucherId" FROM "AccVoucherExpenseEntryConsultantFee" l JOIN "AccVoucherExpenseEntry" e ON e.id = l."voucherExpenseEntryId"
UNION SELECT 'opd', l."opdVisitDoctorId"::text, e."voucherId" FROM "AccVoucherExpenseEntryOpdDoctorFee" l JOIN "AccVoucherExpenseEntry" e ON e.id = l."voucherExpenseEntryId";
CREATE INDEX ON m_ref_other (kind, ref);
ANALYZE m_draft; ANALYZE m_draft_ref; ANALYZE m_draft_item; ANALYZE m_line; ANALYZE m_line_set; ANALYZE m_ref_other;

-- still paid by its own voucher? (paid, and no other voucher records it)
CREATE TEMP TABLE m_draft_state ON COMMIT DROP AS
SELECT i.draft_id, i.vid, bool_and(z.held) AS all_held, bool_or(z.held) AS any_held
  FROM m_draft_item i
  LEFT JOIN m_item_now n ON n.kind = i.kind AND n.ref = i.ref
 CROSS JOIN LATERAL (SELECT coalesce(n.paid, false)
     AND NOT EXISTS (SELECT 1 FROM m_ref_other r WHERE r.kind = i.kind AND r.ref = i.ref AND r.vid <> i.vid) AS held) z
 GROUP BY 1, 2;

-- step 1: draft -> line ---------------------------------------------------
CREATE TEMP TABLE m_pair (draft_id int PRIMARY KEY, entry_id int UNIQUE, vid int, how text) ON COMMIT DROP;

INSERT INTO m_pair
SELECT d.draft_id, l.entry_id, d.vid, 'a. same payee and amount'
  FROM (SELECT *, row_number() OVER (PARTITION BY vid, gl, sgl, ma, sa, payee, amount ORDER BY made, draft_id) AS rn,
                  count(*) OVER (PARTITION BY vid, gl, sgl, ma, sa, payee, amount) AS n FROM m_draft) d
  JOIN (SELECT *, row_number() OVER (PARTITION BY vid, gl, sgl, ma, sa, payee, amount ORDER BY entry_id) AS rn,
                  count(*) OVER (PARTITION BY vid, gl, sgl, ma, sa, payee, amount) AS n FROM m_line) l
 USING (vid, gl, sgl, ma, sa, payee, amount, rn, n);

INSERT INTO m_pair
SELECT d.draft_id, l.entry_id, d.vid, 'a. same payee and amount, still paid'
  FROM (SELECT x.*, row_number() OVER (PARTITION BY x.vid, gl, sgl, ma, sa, payee, amount ORDER BY made, x.draft_id) AS rn,
                    count(*) OVER (PARTITION BY x.vid, gl, sgl, ma, sa, payee, amount) AS n
          FROM m_draft x JOIN m_draft_state t ON t.draft_id = x.draft_id AND t.any_held
         WHERE x.draft_id NOT IN (SELECT draft_id FROM m_pair)) d
  JOIN (SELECT *, row_number() OVER (PARTITION BY vid, gl, sgl, ma, sa, payee, amount ORDER BY entry_id) AS rn,
                  count(*) OVER (PARTITION BY vid, gl, sgl, ma, sa, payee, amount) AS n
          FROM m_line WHERE entry_id NOT IN (SELECT entry_id FROM m_pair)) l
 USING (vid, gl, sgl, ma, sa, payee, amount, rn, n)
  JOIN m_draft_state t ON t.draft_id = d.draft_id AND t.all_held
 WHERE NOT EXISTS (SELECT 1 FROM m_draft o LEFT JOIN m_draft_state os ON os.draft_id = o.draft_id
                    WHERE (o.vid, o.gl, o.sgl, o.ma, o.sa, o.payee, o.amount) = (d.vid, d.gl, d.sgl, d.ma, d.sa, d.payee, d.amount)
                      AND (os.draft_id IS NULL OR os.any_held <> os.all_held));

INSERT INTO m_pair
SELECT d.draft_id, l.entry_id, d.vid, 'b. same payee, amount corrected later'
  FROM (SELECT *, count(*) OVER (PARTITION BY vid, gl, sgl, ma, sa, payee) AS n FROM m_draft WHERE draft_id NOT IN (SELECT draft_id FROM m_pair) AND draft_id NOT IN (SELECT draft_id FROM m_draft_state WHERE NOT any_held)) d
  JOIN (SELECT *, count(*) OVER (PARTITION BY vid, gl, sgl, ma, sa, payee) AS n FROM m_line WHERE entry_id NOT IN (SELECT entry_id FROM m_pair)) l
 USING (vid, gl, sgl, ma, sa, payee, n)
 WHERE n = 1 AND l.by_day_close;

INSERT INTO m_pair
SELECT d.draft_id, l.entry_id, d.vid, 'c. the only one left'
  FROM (SELECT *, count(*) OVER (PARTITION BY vid) AS n FROM m_draft WHERE draft_id NOT IN (SELECT draft_id FROM m_pair)) d
  JOIN (SELECT *, count(*) OVER (PARTITION BY vid) AS n FROM m_line WHERE entry_id NOT IN (SELECT entry_id FROM m_pair) AND by_day_close) l
 USING (vid, n)
 WHERE n = 1;

-- step 2: which vouchers can be put right ---------------------------------
CREATE TEMP TABLE m_voucher ON COMMIT DROP AS
SELECT q.vid,
       (SELECT count(*) FROM m_draft_state d WHERE d.vid = q.vid AND d.any_held AND d.draft_id NOT IN (SELECT draft_id FROM m_pair)) AS drafts_without_line,
       (SELECT count(*) FROM m_line_set s WHERE s.vid = q.vid AND s.entry_id IN (SELECT entry_id FROM m_pair)
          AND NOT EXISTS (SELECT 1 FROM m_draft_set t WHERE t.vid = s.vid AND t.refs = s.refs)) AS strange_lines
  FROM (SELECT DISTINCT vid FROM m_draft_item) q;

-- what each line should record, in the vouchers that can be put right
CREATE TEMP TABLE m_target ON COMMIT DROP AS
SELECT l.entry_id, l.vid, p.draft_id, s.refs AS refs_now,
       CASE WHEN p.draft_id IS NOT NULL THEN t.refs                                                          -- its own draft's
            WHEN EXISTS (SELECT 1 FROM m_draft_set z WHERE z.vid = l.vid AND z.refs = s.refs) THEN NULL     -- another line's
            ELSE s.refs END AS refs_right
  FROM m_line l
  JOIN m_voucher v ON v.vid = l.vid AND v.drafts_without_line = 0 AND v.strange_lines = 0
  LEFT JOIN m_pair p ON p.entry_id = l.entry_id
  LEFT JOIN m_draft_set t ON t.draft_id = p.draft_id
  LEFT JOIN m_line_set s ON s.entry_id = l.entry_id;

CREATE TEMP TABLE m_move ON COMMIT DROP AS SELECT * FROM m_target WHERE refs_now IS DISTINCT FROM refs_right;

-- check that does not depend on the pairing: is the slip's doctor the payee?
CREATE TEMP TABLE m_check (what text, slips_on_own_doctor bigint, slips_on_another_doctor bigint) ON COMMIT DROP;
CREATE TEMP VIEW m_doctor_check AS
SELECT fixable, count(*) FILTER (WHERE same) AS own, count(*) FILTER (WHERE NOT same) AS other
  FROM (SELECT EXISTS (SELECT 1 FROM m_voucher v WHERE v.vid = r.vid AND v.drafts_without_line = 0 AND v.strange_lines = 0) AS fixable,
               upper(regexp_replace(d.name, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(coalesce(e."payeeName", ''), '[^A-Za-z0-9]', '', 'g')) AS same
          FROM m_ref_now r JOIN "AccVoucherExpenseEntry" e ON e.id = r.entry_id
          JOIN "ClinicOpdVisitDoctor" od ON od.id::text = r.ref JOIN "ClinicDoctor" d ON d.id = od."doctorId"
         WHERE r.kind = 'opd' AND r.vid IN (SELECT vid FROM m_draft)) z GROUP BY fixable;
INSERT INTO m_check SELECT CASE WHEN fixable THEN 'vouchers put right: before' ELSE 'vouchers left as they are' END, own, other FROM m_doctor_check;

UPDATE "AccVoucherExpenseEntry" e
   SET "paidRefs" = CASE WHEN m.refs_right IS NULL THEN NULL ELSE jsonb_build_object(
         'visitIds',             coalesce((SELECT jsonb_agg(r.ref::int ORDER BY r.ref::int) FROM m_draft_ref r WHERE r.draft_id = m.draft_id AND r.kind = 'v'),   '[]'::jsonb),
         'opdDoctorIds',         coalesce((SELECT jsonb_agg(r.ref::int ORDER BY r.ref::int) FROM m_draft_ref r WHERE r.draft_id = m.draft_id AND r.kind = 'opd'), '[]'::jsonb),
         'antenatalIds',         coalesce((SELECT jsonb_agg(r.ref::int ORDER BY r.ref::int) FROM m_draft_ref r WHERE r.draft_id = m.draft_id AND r.kind = 'ant'), '[]'::jsonb),
         'adminExpenseVisitIds', coalesce((SELECT jsonb_agg(r.ref::int ORDER BY r.ref::int) FROM m_draft_ref r WHERE r.draft_id = m.draft_id AND r.kind = 'adm'), '[]'::jsonb),
         'utilityBillIds', '[]'::jsonb,
         'salary', (SELECT d.salary FROM m_draft d WHERE d.draft_id = m.draft_id)) END
  FROM m_move m WHERE m.entry_id = e.id;

INSERT INTO m_check SELECT 'vouchers put right: after', own, other FROM m_doctor_check WHERE fixable;

-- the link rows that went to the wrong line with them
CREATE TEMP TABLE m_count (what text, n bigint) ON COMMIT DROP;
INSERT INTO m_count SELECT 'Day Close drafts looked at', count(*) FROM m_draft;
INSERT INTO m_count SELECT '   line found: ' || how, count(*) FROM m_pair GROUP BY how ORDER BY how;
INSERT INTO m_count SELECT '   line taken out later, its items are free or paid elsewhere', count(*) FROM m_draft_state WHERE NOT any_held AND draft_id NOT IN (SELECT draft_id FROM m_pair);
INSERT INTO m_count SELECT '   line not found, items still paid', count(*) FROM m_draft_state WHERE any_held AND draft_id NOT IN (SELECT draft_id FROM m_pair);
INSERT INTO m_count SELECT '   line not found, paid nothing linked', count(*) FROM m_draft WHERE draft_id NOT IN (SELECT draft_id FROM m_pair) AND draft_id NOT IN (SELECT draft_id FROM m_draft_state);
INSERT INTO m_count SELECT 'Vouchers with something paid in them', count(*) FROM m_voucher;
INSERT INTO m_count SELECT '   put right (or already right)', count(*) FROM m_voucher WHERE drafts_without_line = 0 AND strange_lines = 0;
INSERT INTO m_count SELECT '   left as they are (listed below)', count(*) FROM m_voucher WHERE drafts_without_line > 0 OR strange_lines > 0;
INSERT INTO m_count SELECT 'Vouchers whose lines were mixed up', count(DISTINCT vid) FROM m_move;
INSERT INTO m_count SELECT '   lines whose paid items were moved', count(*) FROM m_move;

WITH u AS (
  UPDATE "AccVoucherExpenseEntryGrn" l SET "voucherExpenseEntryId" = p.entry_id
    FROM m_pair p JOIN "AccVoucherExpenseDraftGrn" g ON g."draftId" = p.draft_id
    JOIN m_voucher v ON v.vid = p.vid AND v.drafts_without_line = 0 AND v.strange_lines = 0
   WHERE l."grnId" = g."grnId" AND l."voucherExpenseEntryId" <> p.entry_id
     AND l."voucherExpenseEntryId" IN (SELECT e.id FROM "AccVoucherExpenseEntry" e WHERE e."voucherId" = p.vid) RETURNING 1)
INSERT INTO m_count SELECT '   GRN links moved', count(*) FROM u;

CREATE TEMP TABLE m_fee ON COMMIT DROP AS
SELECT DISTINCT p.draft_id, p.entry_id, p.vid, split_part(x.v, '-', 1) AS kind, split_part(x.v, '-', 2)::int AS ref
  FROM m_pair p JOIN m_draft d USING (draft_id)
  JOIN m_voucher v ON v.vid = p.vid AND v.drafts_without_line = 0 AND v.strange_lines = 0
 CROSS JOIN LATERAL jsonb_array_elements_text(d.fee_ids) AS x(v)
 WHERE x.v ~ '^(dbi|opdv)-[0-9]+$';

WITH u AS (
  UPDATE "AccVoucherExpenseEntryConsultantFee" l SET "voucherExpenseEntryId" = f.entry_id FROM m_fee f
   WHERE f.kind = 'dbi' AND l."dischargeBillItemId" = f.ref AND l."voucherExpenseEntryId" <> f.entry_id
     AND l."voucherExpenseEntryId" IN (SELECT e.id FROM "AccVoucherExpenseEntry" e WHERE e."voucherId" = f.vid) RETURNING 1)
INSERT INTO m_count SELECT '   IPD fee links moved', count(*) FROM u;

WITH u AS (
  UPDATE "AccVoucherExpenseEntryOpdDoctorFee" l SET "voucherExpenseEntryId" = f.entry_id FROM m_fee f
   WHERE f.kind = 'opdv' AND l."opdVisitDoctorId" = f.ref AND l."voucherExpenseEntryId" <> f.entry_id
     AND l."voucherExpenseEntryId" IN (SELECT e.id FROM "AccVoucherExpenseEntry" e WHERE e."voucherId" = f.vid) RETURNING 1)
INSERT INTO m_count SELECT '   OPD fee links of the IPD fee popup moved', count(*) FROM u;

WITH u AS (
  UPDATE "ClinicOpdVisit" o SET "adminExpenseEntryId" = p.entry_id
    FROM m_draft_ref r JOIN m_pair p USING (draft_id)
    JOIN m_voucher v ON v.vid = p.vid AND v.drafts_without_line = 0 AND v.strange_lines = 0
   WHERE r.kind = 'adm' AND o.id::text = r.ref AND o."adminExpenseEntryId" <> p.entry_id
     AND o."adminExpenseEntryId" IN (SELECT e.id FROM "AccVoucherExpenseEntry" e WHERE e."voucherId" = p.vid) RETURNING 1)
INSERT INTO m_count SELECT '   administrative expense slips moved', count(*) FROM u;

-- OPD "Paid" rows the 21-Dec code already wrote in a mixed-up voucher: wrong
-- line and perhaps a wrong amount. Taken out here, written again in step 3.
WITH u AS (
  DELETE FROM "AccVoucherExpenseEntryOpdDoctorFee" l
   USING "AccVoucherExpenseEntry" e
   WHERE e.id = l."voucherExpenseEntryId" AND e."voucherId" IN (SELECT vid FROM m_move)
     AND EXISTS (SELECT 1 FROM m_draft_ref r WHERE r.vid = e."voucherId" AND r.kind = 'opd' AND r.ref = l."opdVisitDoctorId"::text) RETURNING 1)
INSERT INTO m_count SELECT '   OPD paid rows to write again', count(*) FROM u;

-- step 3: the OPD "Paid" rows ---------------------------------------------
CREATE TEMP TABLE m_opd ON COMMIT DROP AS
WITH todo AS (
  SELECT DISTINCT e.id AS entry_id, e."voucherId" AS vid, e.amount::numeric AS entry_amount, (x.v)::int AS ovd_id
    FROM "AccVoucherExpenseEntry" e
   CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e."paidRefs"->'opdDoctorIds') = 'array' THEN e."paidRefs"->'opdDoctorIds' ELSE '[]'::jsonb END) AS x(v)
   WHERE x.v ~ '^[0-9]+$'
),
entry_kind AS MATERIALIZED (   -- once per line, not once per slip
  SELECT e.id AS entry_id,
         t.n_ids,
         (e.id NOT IN (SELECT r.entry_id FROM m_ref_now r WHERE r.kind <> 'opd')
          AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryGrn" g WHERE g."voucherExpenseEntryId" = e.id)
          AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryConsultantFee" c WHERE c."voucherExpenseEntryId" = e.id)
          AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" o WHERE o."voucherExpenseEntryId" = e.id)) AS only_opd,
         -- certainly its own slips: paired in a voucher put right, or saved by itself
         (e.id IN (SELECT entry_id FROM m_target WHERE draft_id IS NOT NULL)
          OR NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntry" o WHERE o."voucherId" = e."voucherId" AND o.id <> e.id AND o."createdAt" = e."createdAt")) AS sure
    FROM "AccVoucherExpenseEntry" e JOIN (SELECT entry_id, count(*) AS n_ids FROM todo GROUP BY entry_id) t ON t.entry_id = e.id
),
lines AS MATERIALIZED (
  SELECT t.entry_id, t.entry_amount, t.ovd_id,
         od.amount::numeric AS gross, od."panelPercent"::numeric AS panel_pct,
         lower(btrim(regexp_replace(regexp_replace(coalesce(d.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS dk,
         lower(btrim(regexp_replace(regexp_replace(coalesce(sd.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS sk,
         coalesce(v.discount, 0)::numeric AS discount,
         ft.fee_total
    FROM todo t
    JOIN "ClinicOpdVisitDoctor" od ON od.id = t.ovd_id AND od."isPaid"
    JOIN "ClinicOpdVisit" v ON v.id = od."visitId"
    JOIN (SELECT y."visitId", coalesce(sum(y.amount), 0)::numeric AS fee_total FROM "ClinicOpdVisitDoctor" y GROUP BY 1) ft ON ft."visitId" = od."visitId"
    LEFT JOIN "ClinicDoctor" d ON d.id = od."doctorId"
    LEFT JOIN "ClinicSubDepartment" sd ON sd.id = od."subDeptId"
   WHERE NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" l
                      WHERE l."voucherExpenseEntryId" = t.entry_id AND l."opdVisitDoctorId" = t.ovd_id)
),
rates AS MATERIALIZED (
  SELECT ds.id, ds."paymentType" AS pay_type, ds."normalFees"::numeric AS fees,
         lower(btrim(regexp_replace(regexp_replace(coalesce(d.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS dk,
         lower(btrim(regexp_replace(regexp_replace(coalesce(sd.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS sk
    FROM "ClinicDoctorSubDept" ds
    JOIN "ClinicDoctor" d ON d.id = ds."doctorId"
    JOIN "ClinicSubDepartment" sd ON sd.id = ds."subDeptId"
),
rate_of AS MATERIALIZED (   -- the doctor's rate for that sub-department, else his first one
  SELECT l.dk, l.sk, r.pay_type, r.fees
    FROM (SELECT DISTINCT dk, sk FROM lines) l
    LEFT JOIN LATERAL (
      SELECT rr.pay_type, rr.fees FROM rates rr
       WHERE rr.dk = l.dk
       ORDER BY (rr.sk = l.sk) DESC, rr.id
       LIMIT 1
    ) r ON true
),
priced AS (
  SELECT l.entry_id, l.entry_amount, l.ovd_id,
         CASE WHEN l.fee_total > 0 THEN greatest(0, l.gross - l.discount * l.gross / l.fee_total) ELSE l.gross END AS received,
         CASE WHEN coalesce(l.panel_pct, 0) > 0 THEN 'percent' ELSE r.pay_type END AS rate_type,
         CASE WHEN coalesce(l.panel_pct, 0) > 0 THEN l.panel_pct ELSE r.fees END AS rate_fees
    FROM lines l
    LEFT JOIN rate_of r ON r.dk = l.dk AND r.sk = l.sk
),
payable AS (
  SELECT p.entry_id, p.entry_amount, p.ovd_id,
         round(CASE WHEN coalesce(p.rate_fees, 0) <> 0
                    THEN (CASE WHEN p.rate_type = 'percent' THEN p.received * p.rate_fees / 100 ELSE p.rate_fees END)
                    ELSE p.received END) AS pay
    FROM priced p
),
sums AS (
  SELECT entry_id, sum(pay) AS pay_sum, count(*) AS n FROM payable GROUP BY entry_id
),
scaled AS (
  SELECT p.entry_id, p.ovd_id, p.entry_amount, s.pay_sum, s.n, k.n_ids, k.only_opd, k.sure,
         (k.sure AND k.only_opd AND s.n = k.n_ids AND p.entry_amount > 0 AND abs(s.pay_sum - p.entry_amount) >= 0.005) AS is_scaled,
         p.pay
    FROM payable p JOIN sums s USING (entry_id) JOIN entry_kind k USING (entry_id)
),
amounted AS (
  SELECT sc.*,
         CASE WHEN sc.is_scaled
              THEN round(CASE WHEN sc.pay_sum > 0 THEN sc.pay / sc.pay_sum ELSE 1.0 / sc.n END * sc.entry_amount, 2)
              ELSE sc.pay END AS amt
    FROM scaled sc
),
final AS (
  SELECT a.*,
         row_number() OVER (PARTITION BY a.entry_id ORDER BY a.amt DESC, a.ovd_id) AS rk,
         CASE WHEN a.is_scaled THEN a.entry_amount - sum(a.amt) OVER (PARTITION BY a.entry_id) ELSE 0 END AS leftover
    FROM amounted a
)
SELECT entry_id, ovd_id, entry_amount, pay_sum, n, n_ids, only_opd, sure, is_scaled,
       (amt + CASE WHEN rk = 1 THEN leftover ELSE 0 END) AS amount
  FROM final;

INSERT INTO "AccVoucherExpenseEntryOpdDoctorFee" ("voucherExpenseEntryId", "opdVisitDoctorId", amount)
SELECT entry_id, ovd_id, amount::double precision FROM m_opd;

INSERT INTO m_count SELECT 'OPD paid rows written', count(*) FROM m_opd;
INSERT INTO m_count SELECT '   on voucher lines', count(DISTINCT entry_id) FROM m_opd;
INSERT INTO m_count SELECT '   lines that add up to their own amount', count(DISTINCT entry_id) FROM m_opd WHERE only_opd AND NOT is_scaled AND n = n_ids AND abs(pay_sum - entry_amount) < 0.005;
INSERT INTO m_count SELECT '   lines scaled to their own amount', count(DISTINCT entry_id) FROM m_opd WHERE is_scaled;
INSERT INTO m_count SELECT '   lines that also paid something else', count(DISTINCT entry_id) FROM m_opd WHERE NOT only_opd;
INSERT INTO m_count SELECT '   lines that do not add up, left unscaled', count(DISTINCT entry_id) FROM m_opd WHERE only_opd AND NOT is_scaled AND (n <> n_ids OR abs(pay_sum - entry_amount) >= 0.005);
INSERT INTO m_count SELECT '   total amount', round(sum(amount)) FROM m_opd;
INSERT INTO m_count SELECT 'Paid OPD lines still without a voucher', count(*) FROM "ClinicOpdVisitDoctor" od
  WHERE od."isPaid" AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" l WHERE l."opdVisitDoctorId" = od.id);

-- step 4: lists for the owner (nothing is changed) ------------------------
-- each thing a voucher line paid, whether from its draft (proven line) or from
-- the line's own record
CREATE TEMP TABLE m_item ON COMMIT DROP AS
SELECT DISTINCT kind, ref, vid, entry_id FROM (
  SELECT r.kind, r.ref, p.vid, p.entry_id FROM m_draft_item r JOIN m_pair p USING (draft_id)
  UNION ALL
  SELECT r.kind, r.ref, r.vid, r.entry_id FROM m_ref_now r
   WHERE r.kind IN ('v', 'opd', 'ant', 'adm', 'sal')
     -- in a voucher left as it is the line's own record may be another line's
     AND NOT EXISTS (SELECT 1 FROM m_voucher v WHERE v.vid = r.vid AND (v.drafts_without_line > 0 OR v.strange_lines > 0))
) z;

INSERT INTO m_count SELECT 'LIST 1: paid by a voucher but showing UNPAID', count(DISTINCT (i.kind, i.ref)) FROM m_item i JOIN m_item_now n USING (kind, ref) WHERE NOT n.paid;
INSERT INTO m_count SELECT 'LIST 2: in more than one voucher line', count(*) FROM (SELECT kind, ref FROM m_item GROUP BY 1, 2 HAVING count(DISTINCT entry_id) > 1) z;

\echo
\echo '=== SUMMARY ==='
SELECT what, n FROM m_count;
\echo '=== CHECK: is the slip''s doctor the payee of the line it sits on? (Day Close vouchers) ==='
SELECT * FROM m_check ORDER BY what DESC;

\echo '=== VOUCHERS LEFT AS THEY ARE: a draft that paid something, whose line was not found ==='
SELECT v."voucherNo", v."voucherDate"::date AS date, d.draft_id, d.payee, d.amount,
       (SELECT count(*) FROM m_draft_item i WHERE i.draft_id = d.draft_id) AS items_paid,
       (SELECT count(*) FROM m_draft x WHERE x.vid = d.vid) AS drafts, (SELECT count(*) FROM m_line x WHERE x.vid = d.vid) AS lines
  FROM m_draft_state q JOIN m_draft d USING (draft_id) JOIN "AccVoucherExpense" v ON v.id = d.vid
 WHERE q.any_held AND d.draft_id NOT IN (SELECT draft_id FROM m_pair) ORDER BY v."voucherNo", d.draft_id;

\echo '=== VOUCHERS LEFT AS THEY ARE: a line that records something none of its drafts paid ==='
SELECT v."voucherNo", v."voucherDate"::date AS date, l.entry_id, l.payee, l.amount, array_length(s.refs, 1) AS items
  FROM m_voucher q JOIN "AccVoucherExpense" v ON v.id = q.vid JOIN m_line l ON l.vid = q.vid JOIN m_line_set s ON s.entry_id = l.entry_id
 WHERE q.strange_lines > 0 AND l.entry_id IN (SELECT entry_id FROM m_pair)
   AND NOT EXISTS (SELECT 1 FROM m_draft_set t WHERE t.vid = l.vid AND t.refs = s.refs) ORDER BY 1, 3;

\echo '=== OPD LINES THAT DO NOT ADD UP TO THEIR AMOUNT, LEFT UNSCALED ==='
SELECT v."voucherNo", v.source, e.id AS line, e."payeeName", m.entry_amount AS line_amount, m.pay_sum AS slips_add_up_to, m.n AS slips, m.n_ids AS slips_recorded, m.sure
  FROM (SELECT DISTINCT entry_id, entry_amount, pay_sum, n, n_ids, sure FROM m_opd WHERE only_opd AND NOT is_scaled AND (n <> n_ids OR abs(pay_sum - entry_amount) >= 0.005)) m
  JOIN "AccVoucherExpenseEntry" e ON e.id = m.entry_id JOIN "AccVoucherExpense" v ON v.id = e."voucherId" ORDER BY 1, 3;

\echo '=== LIST 1: PAID BY A VOUCHER BUT SHOWING UNPAID - can be picked and paid AGAIN ==='
SELECT v."voucherNo", v."voucherDate"::date AS date, e."payeeName" AS line_payee, n.who, n.paper, n.amount
  FROM m_item i JOIN m_item_now n USING (kind, ref) JOIN "AccVoucherExpense" v ON v.id = i.vid JOIN "AccVoucherExpenseEntry" e ON e.id = i.entry_id
 WHERE NOT n.paid ORDER BY 1, 3, 5;

\echo '=== LIST 2: THE SAME ITEM IN MORE THAN ONE VOUCHER LINE - perhaps paid twice ==='
SELECT n.paper, n.who, n.amount, string_agg(DISTINCT v."voucherNo" || ' (' || coalesce(e."payeeName", '-') || ')', ', ') AS vouchers
  FROM m_item i JOIN m_item_now n USING (kind, ref) JOIN "AccVoucherExpense" v ON v.id = i.vid JOIN "AccVoucherExpenseEntry" e ON e.id = i.entry_id
 GROUP BY i.kind, i.ref, n.paper, n.who, n.amount HAVING count(DISTINCT i.entry_id) > 1 ORDER BY 1;

\echo '=== LIST 3: MARKED PAID, BUT NO LINE FOR IT WAS FOUND IN THE VOUCHER - perhaps never paid ==='
\echo '    (drafts / lines_left: with 3 same drafts and 2 lines left, only ONE of the three was taken out)'
SELECT v."voucherNo", d.draft_id, d.payee AS draft_payee, d.amount AS draft_amount,
       (SELECT count(*) FROM m_draft z WHERE (z.vid, z.gl, z.sgl, z.ma, z.sa, z.payee, z.amount) = (d.vid, d.gl, d.sgl, d.ma, d.sa, d.payee, d.amount)) AS drafts,
       (SELECT count(*) FROM m_line z WHERE (z.vid, z.gl, z.sgl, z.ma, z.sa, z.payee, z.amount) = (d.vid, d.gl, d.sgl, d.ma, d.sa, d.payee, d.amount)) AS lines_left,
       n.who, n.paper, n.amount
  FROM m_draft d JOIN "AccVoucherExpense" v ON v.id = d.vid
  JOIN m_draft_item r ON r.draft_id = d.draft_id
  JOIN m_item_now n ON n.kind = r.kind AND n.ref = r.ref
 WHERE d.draft_id NOT IN (SELECT draft_id FROM m_pair) AND n.paid
   AND NOT EXISTS (SELECT 1 FROM m_item i WHERE i.kind = r.kind AND i.ref = r.ref)
   AND NOT EXISTS (SELECT 1 FROM m_ref_other o WHERE o.kind = r.kind AND o.ref = r.ref AND o.vid <> d.vid)
 ORDER BY 1, 3, 2, 8;

\if :apply
  COMMIT;
  \echo '=== SAVED ==='
\else
  ROLLBACK;
  \echo '=== DRY RUN: nothing was changed. Run again with -v apply=1 to save. ==='
\endif
