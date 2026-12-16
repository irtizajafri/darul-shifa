-- 107: older Al Shifa Pharmacy GINs → Provisional Bill (owner, 2026-12-16:
-- "purani GIN bhi ani chahiye", only the Al Shifa Hospital Pharmacy module's
-- GINs — Inventory / Fair Price GINs are not touched). Run AFTER 106.
-- One time: every Pharmacy GIN on an Admission # not yet on the bill
-- (billedAt NULL) gets the same Outside Store lines a GIN makes at save
-- since 106 (store "AL SHIFA HOSPITAL PHARMACY", remarks "GIN <code>", the
-- GIN's issue date and maker), plus a minus "Return:" line for each return
-- (MRN) already accepted on those lines, dated its accept day (PKT).
-- Left out, to be handled by hand (owner's choice):
--   - closed / wiped-out files (their bill is settled);
--   - a GIN line whose medicine was already typed by hand for that file
--     under the same store (no double charge).
-- A file whose Discharge Bill was already opened keeps its Discharge Bill as
-- it is (pharmacy comes in only on its first open): staff add the GIN amount
-- there by hand. The preview below lists those as "D&R opened: yes".
-- Safe to re-run: a GIN handled once (billedAt set) is never touched again.
--
-- PREVIEW (changes nothing) — run first and keep the output:
--
-- SELECT g.code AS gin, g."issueDate", g."admissionNumber" AS adm, a."patientName",
--        COALESCE(a.status, 'not found') AS file, a."patientCategory" AS cat,
--        i."medicineName", i.quantity, i.amount,
--        (SELECT COALESCE(SUM(m.quantity), 0) FROM "PharmacyMRNItem" m JOIN "PharmacyMRN" r ON r.id = m."mrnId"
--          WHERE m."ginItemId" = i.id AND r.status = 'accepted') AS returned_qty,
--        CASE WHEN a.id IS NOT NULL AND EXISTS (SELECT 1 FROM "ClinicDischargeBillItem" d WHERE d."admissionId" = a.id
--          AND d.source NOT IN ('manual', 'slip', 'surgery-expense')) THEN 'yes' ELSE 'no' END AS "D&R opened",
--        CASE WHEN g."billedAt" IS NOT NULL THEN 'already on bill'
--             WHEN a.id IS NULL THEN 'skip: admission not found'
--             WHEN a.status IN ('closed', 'wipeout', 'cancelled', 'canceled') THEN 'skip: file ' || a.status
--             WHEN EXISTS (SELECT 1 FROM "ClinicProvisionalPharmacyItem" p JOIN "ClinicPharmacyStore" s ON s.id = p."storeId"
--                  WHERE p."admissionId" = a.id AND p."sourceGinItemId" IS NULL AND p."sourceMrnItemId" IS NULL
--                    AND upper(regexp_replace(btrim(s.name), '\s+', ' ', 'g')) = 'AL SHIFA HOSPITAL PHARMACY'
--                    AND upper(btrim(p.medicine)) = upper(btrim(i."medicineName")))
--                  THEN 'skip: typed by hand already'
--             ELSE 'WILL ADD' END AS result
-- FROM "PharmacyGIN" g
-- JOIN "PharmacyGINItem" i ON i."ginId" = g.id
-- LEFT JOIN "ClinicAdmission" a ON a."admissionNo" = btrim(g."admissionNumber")
-- WHERE g."admissionNumber" IS NOT NULL AND btrim(g."admissionNumber") <> ''
-- ORDER BY g.id, i.id;

DO $$
DECLARE
  v_store INTEGER;
  v_now   TIMESTAMP(3) := date_trunc('milliseconds', clock_timestamp() AT TIME ZONE 'UTC');
  v_lines INTEGER;
  v_gins  INTEGER;
  v_minus INTEGER;
BEGIN
  SELECT id INTO v_store FROM "ClinicPharmacyStore"
   WHERE upper(regexp_replace(btrim(name), '\s+', ' ', 'g')) = 'AL SHIFA HOSPITAL PHARMACY'
   ORDER BY (status = 'active') DESC, id
   LIMIT 1;
  IF v_store IS NULL THEN
    RAISE NOTICE '107: Medical Store "AL SHIFA HOSPITAL PHARMACY" not found — nothing added';
    RETURN;
  END IF;

  -- 1. One Outside Store line per GIN line.
  INSERT INTO "ClinicProvisionalPharmacyItem"
    ("admissionId", "storeId", medicine, qty, rate, amount, "medDate", remarks, "createdByName", "createdAt", "updatedAt", "sourceGinItemId")
  SELECT a.id, v_store, i."medicineName", i.quantity, i.rate::double precision, i.amount::double precision,
         g."issueDate"::timestamp(3), 'GIN ' || g.code, g."createdByName", v_now, v_now, i.id
    FROM "PharmacyGIN" g
    JOIN "PharmacyGINItem" i ON i."ginId" = g.id
    JOIN "ClinicAdmission" a ON a."admissionNo" = btrim(g."admissionNumber")
   WHERE g."billedAt" IS NULL
     AND a.status NOT IN ('closed', 'wipeout', 'cancelled', 'canceled')
     AND NOT EXISTS (SELECT 1 FROM "ClinicProvisionalPharmacyItem" p WHERE p."sourceGinItemId" = i.id)
     AND NOT EXISTS (
       SELECT 1 FROM "ClinicProvisionalPharmacyItem" p JOIN "ClinicPharmacyStore" s ON s.id = p."storeId"
        WHERE p."admissionId" = a.id AND p."sourceGinItemId" IS NULL AND p."sourceMrnItemId" IS NULL
          AND upper(regexp_replace(btrim(s.name), '\s+', ' ', 'g')) = 'AL SHIFA HOSPITAL PHARMACY'
          AND upper(btrim(p.medicine)) = upper(btrim(i."medicineName")))
   ORDER BY g.id, i.id;
  GET DIAGNOSTICS v_lines = ROW_COUNT;

  -- 2. Those GINs are now on the bill.
  UPDATE "PharmacyGIN" g SET "billedAt" = v_now
   WHERE g."billedAt" IS NULL
     AND EXISTS (SELECT 1 FROM "PharmacyGINItem" i JOIN "ClinicProvisionalPharmacyItem" p ON p."sourceGinItemId" = i.id
                  WHERE i."ginId" = g.id AND p."createdAt" = v_now);
  GET DIAGNOSTICS v_gins = ROW_COUNT;

  -- 3. Returns already accepted on the lines just added → minus lines.
  INSERT INTO "ClinicProvisionalPharmacyItem"
    ("admissionId", "storeId", medicine, qty, rate, amount, "medDate", remarks, "createdByName", "createdAt", "updatedAt", "sourceMrnItemId")
  SELECT p."admissionId", p."storeId", 'Return: ' || m."medicineName", -m.quantity, m.rate::double precision, -(m.amount::double precision),
         COALESCE((r."verifiedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Karachi')::date, r."returnDate")::timestamp(3),
         'MRN ' || r.code, r."verifiedByName", v_now, v_now, m.id
    FROM "PharmacyMRNItem" m
    JOIN "PharmacyMRN" r ON r.id = m."mrnId" AND r.status = 'accepted'
    JOIN "ClinicProvisionalPharmacyItem" p ON p."sourceGinItemId" = m."ginItemId" AND p."createdAt" = v_now
   WHERE NOT EXISTS (SELECT 1 FROM "ClinicProvisionalPharmacyItem" x WHERE x."sourceMrnItemId" = m.id)
   ORDER BY r.id, m.id;
  GET DIAGNOSTICS v_minus = ROW_COUNT;

  RAISE NOTICE '107: % GIN(s), % line(s) added, % return line(s)', v_gins, v_lines, v_minus;
END $$;
