-- 092: Auto Antenatal # (owner, 2026-12-04).
-- Format "YYYY/NNNNN/N" — the registration's year / that year's running
-- number (5 digits, from 1 every new year) / the overall running number
-- (never resets), e.g. 2026/00593/6472.
-- Counters live in ClinicNumberCounter (as Slip # / Admission #, 083):
--   'antenatal'       — the next overall number
--   'antenatal-YYYY'  — the next number of that year (a new year's row is
--                       made on its first antenatal)
-- The owner's start: the next antenatal gets 2026/00593/6472.
-- Safe to run again: existing rows are left as they are.

INSERT INTO "ClinicNumberCounter" ("kind", "nextValue", "updatedAt", "updatedByName")
VALUES ('antenatal', 6472, NOW(), 'migration 092'),
       ('antenatal-2026', 593, NOW(), 'migration 092')
ON CONFLICT ("kind") DO NOTHING;
