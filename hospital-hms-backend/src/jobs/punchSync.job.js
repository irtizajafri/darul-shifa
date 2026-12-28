const attendanceCtrl = require('../modules/attendance/attendance.controller');

// Punch sync (owner, 2026-12-28): brings device punches from ZKBio Time into
// PunchLog on its own timer. It used to run only inside the WhatsApp Punch
// Notifier, so with WhatsApp switched off (server, 03-Dec) PunchLog stopped
// filling and All Records showed some employees blank.
//
// .env:
//   PUNCH_SYNC_ENABLED        on unless set to "false"
//   PUNCH_SYNC_INTERVAL_MIN   minutes between syncs (default 2)
//   PUNCH_SYNC_CATCHUP_DAYS   days pulled once at start-up (default 40)
//
// Every tick pulls yesterday and today (night punches around midnight, and
// any gap while the server was down). Inserts skip duplicates.

const ENABLED = String(process.env.PUNCH_SYNC_ENABLED ?? '').trim().toLowerCase() !== 'false';
const INTERVAL_MIN = Math.max(1, Number(process.env.PUNCH_SYNC_INTERVAL_MIN) || 2);
const CATCHUP_DAYS = Math.max(0, Number(process.env.PUNCH_SYNC_CATCHUP_DAYS ?? 40) || 0);

function pktDay(offsetDays = 0) {
  const d = new Date(Date.now() + 5 * 60 * 60 * 1000 + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

let running = false;
async function runPunchSync(fromDay, toDay, label) {
  if (running) return null; // the previous sync is still going
  running = true;
  try {
    const { synced = 0, total = 0 } = await attendanceCtrl.syncPunchDays(fromDay, toDay);
    if (synced > 0 || label === 'catch-up') {
      console.log(`🕒 Punch sync (${label}) ${fromDay}..${toDay}: ${synced} new of ${total} punches.`);
    }
    return { synced, total };
  } catch (err) {
    console.error(`❌ Punch sync (${label}) ${fromDay}..${toDay} failed:`, err.message);
    return null;
  } finally {
    running = false;
  }
}

function schedulePunchSync() {
  if (!ENABLED) {
    console.log('ℹ️  Punch sync not scheduled (PUNCH_SYNC_ENABLED=false).');
    return;
  }
  console.log(`🕒 Punch sync scheduled — every ${INTERVAL_MIN} min${CATCHUP_DAYS ? `, catch-up of the last ${CATCHUP_DAYS} days now` : ''}.`);
  if (CATCHUP_DAYS > 0) runPunchSync(pktDay(-CATCHUP_DAYS), pktDay(0), 'catch-up');
  setInterval(() => { runPunchSync(pktDay(-1), pktDay(0), 'tick'); }, INTERVAL_MIN * 60 * 1000);
}

module.exports = { schedulePunchSync, runPunchSync, PUNCH_SYNC_ENABLED: ENABLED };
