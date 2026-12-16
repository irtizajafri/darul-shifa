-- 104: Permission History (owner, 2026-12-16).
-- A Manager (a user given Admin → "User Management" by the Super Admin) can
-- create users and give them any module permission — even one the Manager
-- doesn't hold. Every change made in User Management is written here, so the
-- Super Admin can see who gave what, when: create / update / delete /
-- activate / deactivate / password. before / after hold the user's name,
-- email, role, department, active, expiry and permissions (never the
-- password). New table only, no data change. Safe to run again.

CREATE TABLE IF NOT EXISTS "UserPermissionLog" (
  "id"           SERIAL PRIMARY KEY,
  "action"       TEXT NOT NULL,
  "targetUserId" TEXT,
  "targetName"   TEXT,
  "targetEmail"  TEXT,
  "byUserId"     TEXT,
  "byName"       TEXT,
  "before"       JSONB,
  "after"        JSONB,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "UserPermissionLog_createdAt_idx" ON "UserPermissionLog"("createdAt");
CREATE INDEX IF NOT EXISTS "UserPermissionLog_targetUserId_idx" ON "UserPermissionLog"("targetUserId");
