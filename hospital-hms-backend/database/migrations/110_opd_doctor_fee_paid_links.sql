-- 110: Consultant Payment History — OPD "Paid" link rows (server finding,
-- 2026-12-21). The report's OPD Paid group reads AccVoucherExpenseEntryOpdDoctorFee,
-- but the Doctor payee popup ("opd-<id>" visit ids) only set
-- ClinicOpdVisitDoctor.isPaid and AccVoucherExpenseEntry.paidRefs.opdDoctorIds —
-- it never wrote a link row, so OPD Paid was always 0.00. The code now writes
-- them (accounts.service.js linkOpdDoctorFees); this rebuilds the old ones from
-- paidRefs.
--   - One row per id in a line's paidRefs.opdDoctorIds whose OPD line is still
--     paid and is not linked to that line yet — safe to re-run.
--   - Amount: what the payee popup pays for that line (its gross less its share
--     of the slip discount; Panel % on a panel line, else the doctor's Sub Dept
--     rate; rounded) — opdDoctorLinePayable in accounts.service.js.
--   - A line that paid nothing but these OPD lines is scaled so its rows add up
--     to exactly the line's amount (rates have changed since; the voucher is
--     the truth). A line that also paid old visits / antenatal / admin charge /
--     anything else is NOT scaled — its OPD rows keep the recomputed amounts.
-- No voucher, amount, fee or balance changes: only the report's link rows.
--
-- PREVIEW 1 — counts (run first, keep the output):
--   SELECT
--     (SELECT count(*) FROM "ClinicOpdVisitDoctor" WHERE "isPaid") AS paid_opd_lines,
--     (SELECT count(*) FROM "AccVoucherExpenseEntryOpdDoctorFee") AS link_rows_now,
--     (SELECT count(DISTINCT x.v::int) FROM "AccVoucherExpenseEntry" e
--        CROSS JOIN LATERAL jsonb_array_elements_text(e."paidRefs"->'opdDoctorIds') AS x(v)
--        JOIN "ClinicOpdVisitDoctor" od ON od.id = x.v::int AND od."isPaid"
--       WHERE jsonb_typeof(e."paidRefs"->'opdDoctorIds') = 'array' AND x.v ~ '^[0-9]+$') AS recoverable,
--     (SELECT count(*) FROM "ClinicOpdVisitDoctor" od WHERE od."isPaid"
--        AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntry" e
--                         WHERE jsonb_typeof(e."paidRefs"->'opdDoctorIds') = 'array' AND e."paidRefs"->'opdDoctorIds' @> to_jsonb(od.id))
--        AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" l WHERE l."opdVisitDoctorId" = od.id)) AS no_trace,
--     (SELECT count(*) FROM (SELECT x.v FROM "AccVoucherExpenseEntry" e
--        CROSS JOIN LATERAL jsonb_array_elements_text(e."paidRefs"->'opdDoctorIds') AS x(v)
--       WHERE jsonb_typeof(e."paidRefs"->'opdDoctorIds') = 'array'
--       GROUP BY x.v HAVING count(DISTINCT e.id) > 1) z) AS ids_in_two_lines,
--     (SELECT count(*) FROM "AccVoucherExpenseEntry" e
--        CROSS JOIN LATERAL jsonb_array_elements_text(e."paidRefs"->'opdDoctorIds') AS x(v)
--        JOIN "ClinicOpdVisitDoctor" od ON od.id = x.v::int AND NOT od."isPaid"
--       WHERE jsonb_typeof(e."paidRefs"->'opdDoctorIds') = 'array' AND x.v ~ '^[0-9]+$') AS listed_but_unpaid_now;
--
-- PREVIEW 2 — what the insert will do, totals:
--   WITH todo AS (
--     SELECT DISTINCT e.id AS entry_id, e.amount::numeric AS entry_amount, (x.v)::int AS ovd_id
--       FROM "AccVoucherExpenseEntry" e
--      CROSS JOIN LATERAL jsonb_array_elements_text(e."paidRefs"->'opdDoctorIds') AS x(v)
--      WHERE jsonb_typeof(e."paidRefs"->'opdDoctorIds') = 'array' AND x.v ~ '^[0-9]+$'
--   ),
--   entry_kind AS (
--     SELECT e.id AS entry_id,
--            (SELECT count(*) FROM todo t WHERE t.entry_id = e.id) AS n_ids,
--            (coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'visitIds') = 'array' THEN e."paidRefs"->'visitIds' END), 0) = 0
--             AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'antenatalIds') = 'array' THEN e."paidRefs"->'antenatalIds' END), 0) = 0
--             AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'adminExpenseVisitIds') = 'array' THEN e."paidRefs"->'adminExpenseVisitIds' END), 0) = 0
--             AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'utilityBillIds') = 'array' THEN e."paidRefs"->'utilityBillIds' END), 0) = 0
--             AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'maintenanceIds') = 'array' THEN e."paidRefs"->'maintenanceIds' END), 0) = 0
--             AND coalesce(jsonb_typeof(e."paidRefs"->'salary'), 'null') = 'null'
--             AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryGrn" g WHERE g."voucherExpenseEntryId" = e.id)
--             AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryConsultantFee" c WHERE c."voucherExpenseEntryId" = e.id)
--             AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" o WHERE o."voucherExpenseEntryId" = e.id)) AS only_opd
--       FROM "AccVoucherExpenseEntry" e
--      WHERE e.id IN (SELECT entry_id FROM todo)
--   ),
--   lines AS (
--     SELECT t.entry_id, t.entry_amount, t.ovd_id,
--            od.amount::numeric AS gross, od."panelPercent"::numeric AS panel_pct,
--            lower(btrim(regexp_replace(regexp_replace(coalesce(d.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS dk,
--            lower(btrim(regexp_replace(regexp_replace(coalesce(sd.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS sk,
--            coalesce(v.discount, 0)::numeric AS discount,
--            (SELECT coalesce(sum(y.amount), 0) FROM "ClinicOpdVisitDoctor" y WHERE y."visitId" = od."visitId")::numeric AS fee_total
--       FROM todo t
--       JOIN "ClinicOpdVisitDoctor" od ON od.id = t.ovd_id AND od."isPaid"
--       JOIN "ClinicOpdVisit" v ON v.id = od."visitId"
--       LEFT JOIN "ClinicDoctor" d ON d.id = od."doctorId"
--       LEFT JOIN "ClinicSubDepartment" sd ON sd.id = od."subDeptId"
--      WHERE NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" l
--                         WHERE l."voucherExpenseEntryId" = t.entry_id AND l."opdVisitDoctorId" = t.ovd_id)
--   ),
--   rates AS (
--     SELECT ds.id, ds."paymentType" AS pay_type, ds."normalFees"::numeric AS fees,
--            lower(btrim(regexp_replace(regexp_replace(coalesce(d.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS dk,
--            lower(btrim(regexp_replace(regexp_replace(coalesce(sd.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS sk
--       FROM "ClinicDoctorSubDept" ds
--       JOIN "ClinicDoctor" d ON d.id = ds."doctorId"
--       JOIN "ClinicSubDepartment" sd ON sd.id = ds."subDeptId"
--   ),
--   priced AS (
--     SELECT l.entry_id, l.entry_amount, l.ovd_id,
--            CASE WHEN l.fee_total > 0 THEN greatest(0, l.gross - l.discount * l.gross / l.fee_total) ELSE l.gross END AS received,
--            CASE WHEN coalesce(l.panel_pct, 0) > 0 THEN 'percent' ELSE r.pay_type END AS rate_type,
--            CASE WHEN coalesce(l.panel_pct, 0) > 0 THEN l.panel_pct ELSE r.fees END AS rate_fees
--       FROM lines l
--       LEFT JOIN LATERAL (
--         SELECT rr.pay_type, rr.fees FROM rates rr
--          WHERE rr.dk = l.dk
--          ORDER BY (rr.sk = l.sk) DESC, rr.id
--          LIMIT 1
--       ) r ON true
--   ),
--   payable AS (
--     SELECT p.entry_id, p.entry_amount, p.ovd_id,
--            round(CASE WHEN coalesce(p.rate_fees, 0) <> 0
--                       THEN (CASE WHEN p.rate_type = 'percent' THEN p.received * p.rate_fees / 100 ELSE p.rate_fees END)
--                       ELSE p.received END) AS pay
--       FROM priced p
--   ),
--   sums AS (
--     SELECT entry_id, sum(pay) AS pay_sum, count(*) AS n FROM payable GROUP BY entry_id
--   ),
--   scaled AS (
--     SELECT p.entry_id, p.ovd_id, p.entry_amount, s.pay_sum, s.n, k.n_ids, k.only_opd,
--            (k.only_opd AND s.n = k.n_ids AND p.entry_amount > 0 AND abs(s.pay_sum - p.entry_amount) >= 0.005) AS is_scaled,
--            p.pay
--       FROM payable p JOIN sums s USING (entry_id) JOIN entry_kind k USING (entry_id)
--   ),
--   amounted AS (
--     SELECT sc.*,
--            CASE WHEN sc.is_scaled
--                 THEN round(CASE WHEN sc.pay_sum > 0 THEN sc.pay / sc.pay_sum ELSE 1.0 / sc.n END * sc.entry_amount, 2)
--                 ELSE sc.pay END AS amt
--       FROM scaled sc
--   ),
--   final AS (
--     SELECT a.*,
--            row_number() OVER (PARTITION BY a.entry_id ORDER BY a.amt DESC, a.ovd_id) AS rk,
--            CASE WHEN a.is_scaled THEN a.entry_amount - sum(a.amt) OVER (PARTITION BY a.entry_id) ELSE 0 END AS leftover
--       FROM amounted a
--   )
--   SELECT count(DISTINCT entry_id) AS lines, count(*) AS rows_to_insert,
--          count(DISTINCT entry_id) FILTER (WHERE is_scaled) AS lines_scaled_to_voucher,
--          count(DISTINCT entry_id) FILTER (WHERE NOT only_opd) AS mixed_lines_not_scaled,
--          count(DISTINCT entry_id) FILTER (WHERE only_opd AND n <> n_ids) AS lines_with_skipped_ids_not_scaled,
--          round(sum(amt + CASE WHEN rk = 1 THEN leftover ELSE 0 END), 2) AS total_amount
--     FROM final;
--
-- PREVIEW 3 — 25 lines, the scaled ones and the biggest differences first:
--   WITH todo AS (
--     SELECT DISTINCT e.id AS entry_id, e.amount::numeric AS entry_amount, (x.v)::int AS ovd_id
--       FROM "AccVoucherExpenseEntry" e
--      CROSS JOIN LATERAL jsonb_array_elements_text(e."paidRefs"->'opdDoctorIds') AS x(v)
--      WHERE jsonb_typeof(e."paidRefs"->'opdDoctorIds') = 'array' AND x.v ~ '^[0-9]+$'
--   ),
--   entry_kind AS (
--     SELECT e.id AS entry_id,
--            (SELECT count(*) FROM todo t WHERE t.entry_id = e.id) AS n_ids,
--            (coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'visitIds') = 'array' THEN e."paidRefs"->'visitIds' END), 0) = 0
--             AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'antenatalIds') = 'array' THEN e."paidRefs"->'antenatalIds' END), 0) = 0
--             AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'adminExpenseVisitIds') = 'array' THEN e."paidRefs"->'adminExpenseVisitIds' END), 0) = 0
--             AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'utilityBillIds') = 'array' THEN e."paidRefs"->'utilityBillIds' END), 0) = 0
--             AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'maintenanceIds') = 'array' THEN e."paidRefs"->'maintenanceIds' END), 0) = 0
--             AND coalesce(jsonb_typeof(e."paidRefs"->'salary'), 'null') = 'null'
--             AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryGrn" g WHERE g."voucherExpenseEntryId" = e.id)
--             AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryConsultantFee" c WHERE c."voucherExpenseEntryId" = e.id)
--             AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" o WHERE o."voucherExpenseEntryId" = e.id)) AS only_opd
--       FROM "AccVoucherExpenseEntry" e
--      WHERE e.id IN (SELECT entry_id FROM todo)
--   ),
--   lines AS (
--     SELECT t.entry_id, t.entry_amount, t.ovd_id,
--            od.amount::numeric AS gross, od."panelPercent"::numeric AS panel_pct,
--            lower(btrim(regexp_replace(regexp_replace(coalesce(d.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS dk,
--            lower(btrim(regexp_replace(regexp_replace(coalesce(sd.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS sk,
--            coalesce(v.discount, 0)::numeric AS discount,
--            (SELECT coalesce(sum(y.amount), 0) FROM "ClinicOpdVisitDoctor" y WHERE y."visitId" = od."visitId")::numeric AS fee_total
--       FROM todo t
--       JOIN "ClinicOpdVisitDoctor" od ON od.id = t.ovd_id AND od."isPaid"
--       JOIN "ClinicOpdVisit" v ON v.id = od."visitId"
--       LEFT JOIN "ClinicDoctor" d ON d.id = od."doctorId"
--       LEFT JOIN "ClinicSubDepartment" sd ON sd.id = od."subDeptId"
--      WHERE NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" l
--                         WHERE l."voucherExpenseEntryId" = t.entry_id AND l."opdVisitDoctorId" = t.ovd_id)
--   ),
--   rates AS (
--     SELECT ds.id, ds."paymentType" AS pay_type, ds."normalFees"::numeric AS fees,
--            lower(btrim(regexp_replace(regexp_replace(coalesce(d.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS dk,
--            lower(btrim(regexp_replace(regexp_replace(coalesce(sd.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS sk
--       FROM "ClinicDoctorSubDept" ds
--       JOIN "ClinicDoctor" d ON d.id = ds."doctorId"
--       JOIN "ClinicSubDepartment" sd ON sd.id = ds."subDeptId"
--   ),
--   priced AS (
--     SELECT l.entry_id, l.entry_amount, l.ovd_id,
--            CASE WHEN l.fee_total > 0 THEN greatest(0, l.gross - l.discount * l.gross / l.fee_total) ELSE l.gross END AS received,
--            CASE WHEN coalesce(l.panel_pct, 0) > 0 THEN 'percent' ELSE r.pay_type END AS rate_type,
--            CASE WHEN coalesce(l.panel_pct, 0) > 0 THEN l.panel_pct ELSE r.fees END AS rate_fees
--       FROM lines l
--       LEFT JOIN LATERAL (
--         SELECT rr.pay_type, rr.fees FROM rates rr
--          WHERE rr.dk = l.dk
--          ORDER BY (rr.sk = l.sk) DESC, rr.id
--          LIMIT 1
--       ) r ON true
--   ),
--   payable AS (
--     SELECT p.entry_id, p.entry_amount, p.ovd_id,
--            round(CASE WHEN coalesce(p.rate_fees, 0) <> 0
--                       THEN (CASE WHEN p.rate_type = 'percent' THEN p.received * p.rate_fees / 100 ELSE p.rate_fees END)
--                       ELSE p.received END) AS pay
--       FROM priced p
--   ),
--   sums AS (
--     SELECT entry_id, sum(pay) AS pay_sum, count(*) AS n FROM payable GROUP BY entry_id
--   ),
--   scaled AS (
--     SELECT p.entry_id, p.ovd_id, p.entry_amount, s.pay_sum, s.n, k.n_ids, k.only_opd,
--            (k.only_opd AND s.n = k.n_ids AND p.entry_amount > 0 AND abs(s.pay_sum - p.entry_amount) >= 0.005) AS is_scaled,
--            p.pay
--       FROM payable p JOIN sums s USING (entry_id) JOIN entry_kind k USING (entry_id)
--   ),
--   amounted AS (
--     SELECT sc.*,
--            CASE WHEN sc.is_scaled
--                 THEN round(CASE WHEN sc.pay_sum > 0 THEN sc.pay / sc.pay_sum ELSE 1.0 / sc.n END * sc.entry_amount, 2)
--                 ELSE sc.pay END AS amt
--       FROM scaled sc
--   ),
--   final AS (
--     SELECT a.*,
--            row_number() OVER (PARTITION BY a.entry_id ORDER BY a.amt DESC, a.ovd_id) AS rk,
--            CASE WHEN a.is_scaled THEN a.entry_amount - sum(a.amt) OVER (PARTITION BY a.entry_id) ELSE 0 END AS leftover
--       FROM amounted a
--   )
--   SELECT f.entry_id, ve."voucherNo", ve."voucherDate"::date AS voucher_date, ve."entityType",
--          f.entry_amount, f.n_ids, f.n AS lines_to_link, f.only_opd, round(f.pay_sum, 2) AS recomputed_sum,
--          f.is_scaled, round(sum(f.amt + CASE WHEN f.rk = 1 THEN f.leftover ELSE 0 END), 2) AS rows_will_add_up_to
--     FROM final f
--     JOIN "AccVoucherExpenseEntry" e ON e.id = f.entry_id
--     JOIN "AccVoucherExpense" ve ON ve.id = e."voucherId"
--    GROUP BY f.entry_id, ve."voucherNo", ve."voucherDate", ve."entityType", f.entry_amount, f.n_ids, f.n, f.only_opd, f.pay_sum, f.is_scaled
--    ORDER BY f.is_scaled DESC, abs(f.pay_sum - f.entry_amount) DESC
--    LIMIT 25;

BEGIN;

INSERT INTO "AccVoucherExpenseEntryOpdDoctorFee" ("voucherExpenseEntryId", "opdVisitDoctorId", amount)
WITH todo AS (
  SELECT DISTINCT e.id AS entry_id, e.amount::numeric AS entry_amount, (x.v)::int AS ovd_id
    FROM "AccVoucherExpenseEntry" e
   CROSS JOIN LATERAL jsonb_array_elements_text(e."paidRefs"->'opdDoctorIds') AS x(v)
   WHERE jsonb_typeof(e."paidRefs"->'opdDoctorIds') = 'array' AND x.v ~ '^[0-9]+$'
),
entry_kind AS (
  SELECT e.id AS entry_id,
         (SELECT count(*) FROM todo t WHERE t.entry_id = e.id) AS n_ids,
         (coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'visitIds') = 'array' THEN e."paidRefs"->'visitIds' END), 0) = 0
          AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'antenatalIds') = 'array' THEN e."paidRefs"->'antenatalIds' END), 0) = 0
          AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'adminExpenseVisitIds') = 'array' THEN e."paidRefs"->'adminExpenseVisitIds' END), 0) = 0
          AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'utilityBillIds') = 'array' THEN e."paidRefs"->'utilityBillIds' END), 0) = 0
          AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(e."paidRefs"->'maintenanceIds') = 'array' THEN e."paidRefs"->'maintenanceIds' END), 0) = 0
          AND coalesce(jsonb_typeof(e."paidRefs"->'salary'), 'null') = 'null'
          AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryGrn" g WHERE g."voucherExpenseEntryId" = e.id)
          AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryConsultantFee" c WHERE c."voucherExpenseEntryId" = e.id)
          AND NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" o WHERE o."voucherExpenseEntryId" = e.id)) AS only_opd
    FROM "AccVoucherExpenseEntry" e
   WHERE e.id IN (SELECT entry_id FROM todo)
),
lines AS (
  SELECT t.entry_id, t.entry_amount, t.ovd_id,
         od.amount::numeric AS gross, od."panelPercent"::numeric AS panel_pct,
         lower(btrim(regexp_replace(regexp_replace(coalesce(d.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS dk,
         lower(btrim(regexp_replace(regexp_replace(coalesce(sd.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS sk,
         coalesce(v.discount, 0)::numeric AS discount,
         (SELECT coalesce(sum(y.amount), 0) FROM "ClinicOpdVisitDoctor" y WHERE y."visitId" = od."visitId")::numeric AS fee_total
    FROM todo t
    JOIN "ClinicOpdVisitDoctor" od ON od.id = t.ovd_id AND od."isPaid"
    JOIN "ClinicOpdVisit" v ON v.id = od."visitId"
    LEFT JOIN "ClinicDoctor" d ON d.id = od."doctorId"
    LEFT JOIN "ClinicSubDepartment" sd ON sd.id = od."subDeptId"
   WHERE NOT EXISTS (SELECT 1 FROM "AccVoucherExpenseEntryOpdDoctorFee" l
                      WHERE l."voucherExpenseEntryId" = t.entry_id AND l."opdVisitDoctorId" = t.ovd_id)
),
rates AS (
  SELECT ds.id, ds."paymentType" AS pay_type, ds."normalFees"::numeric AS fees,
         lower(btrim(regexp_replace(regexp_replace(coalesce(d.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS dk,
         lower(btrim(regexp_replace(regexp_replace(coalesce(sd.name, ''), '[-._]', ' ', 'g'), '\s+', ' ', 'g'))) AS sk
    FROM "ClinicDoctorSubDept" ds
    JOIN "ClinicDoctor" d ON d.id = ds."doctorId"
    JOIN "ClinicSubDepartment" sd ON sd.id = ds."subDeptId"
),
priced AS (
  SELECT l.entry_id, l.entry_amount, l.ovd_id,
         CASE WHEN l.fee_total > 0 THEN greatest(0, l.gross - l.discount * l.gross / l.fee_total) ELSE l.gross END AS received,
         CASE WHEN coalesce(l.panel_pct, 0) > 0 THEN 'percent' ELSE r.pay_type END AS rate_type,
         CASE WHEN coalesce(l.panel_pct, 0) > 0 THEN l.panel_pct ELSE r.fees END AS rate_fees
    FROM lines l
    LEFT JOIN LATERAL (
      SELECT rr.pay_type, rr.fees FROM rates rr
       WHERE rr.dk = l.dk
       ORDER BY (rr.sk = l.sk) DESC, rr.id
       LIMIT 1
    ) r ON true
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
  SELECT p.entry_id, p.ovd_id, p.entry_amount, s.pay_sum, s.n, k.n_ids, k.only_opd,
         (k.only_opd AND s.n = k.n_ids AND p.entry_amount > 0 AND abs(s.pay_sum - p.entry_amount) >= 0.005) AS is_scaled,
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
SELECT entry_id, ovd_id, (amt + CASE WHEN rk = 1 THEN leftover ELSE 0 END)::double precision
  FROM final;

COMMIT;
