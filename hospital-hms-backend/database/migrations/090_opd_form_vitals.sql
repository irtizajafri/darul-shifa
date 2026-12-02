-- 090: Vital signs written on a reprinted OPD form (Clinic → Reports → Form Reprint).
-- Owner, 2026-12-02: the A4 form (Clinical Record Form / Emergency Form) can be
-- reprinted by Slip #, with optional vitals that print on its VITAL SIGNS lines
-- and are there again the next time that slip's form is reprinted. The OPD
-- screens' own form print is unchanged (always blank lines).
--
-- One row per slip: either a new-system slip (ClinicOpdVisit) or an old
-- imported one (PatientVisit, the "Patients List") — exactly one of the two.
-- Values are kept as typed (e.g. "120/80", "98.6"); all optional.
-- Safe to run again.

CREATE TABLE IF NOT EXISTS "ClinicOpdFormVitals" (
  "id"              SERIAL PRIMARY KEY,
  "opdVisitId"      INTEGER UNIQUE REFERENCES "ClinicOpdVisit"("id") ON DELETE CASCADE,
  "patientVisitId"  INTEGER UNIQUE REFERENCES "PatientVisit"("id") ON DELETE CASCADE,
  "bloodPressure"   TEXT,
  "pulseRate"       TEXT,
  "temperature"     TEXT,
  "weight"          TEXT,
  "respiratoryRate" TEXT,
  "spo2"            TEXT,
  "updatedByName"   TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClinicOpdFormVitals_one_slip" CHECK (("opdVisitId" IS NULL) <> ("patientVisitId" IS NULL))
);
