/**
 * ZKBio Time adapter — drop-in replacement for the Intellitech cloud call.
 * ------------------------------------------------------------------------
 * Returns EXACTLY the shape the rest of the HMS already expects:
 *
 *     { status: 200, data: [ { enrollid, enrollId, arrive_time, arrive_date } ] }
 *
 * so pairPunches(), syncPunchesToDB(), the reports, the payslip calculation
 * and the WhatsApp notifier all keep working untouched.
 *
 * Two facts that make this a clean swap:
 *   - ZKBio Time runs on the same box as this backend (192.168.1.100), so the
 *     call is local: no latency, no extra firewall rule.
 *   - ZKBio Time stores punch_time as a naive PKT string, "YYYY-MM-DD HH:MM:SS",
 *     which is byte-for-byte the format the old API's arrive_time used.
 *     So the timestamp is passed through verbatim. Do NOT add a timezone
 *     conversion here — that would shift every punch by 5 hours.
 *
 * Config (hospital-hms-backend/.env):
 *     ZKBIO_BASE_URL=http://127.0.0.1
 *     ZKBIO_USERNAME=Admin
 *     ZKBIO_PASSWORD=...
 *
 * Node 18+ (uses global fetch).
 */

const BASE = (process.env.ZKBIO_BASE_URL || 'http://127.0.0.1').replace(/\/+$/, '');
const USERNAME = process.env.ZKBIO_USERNAME || 'Admin';
const PASSWORD = process.env.ZKBIO_PASSWORD || '';
const TIMEOUT_MS = Number(process.env.ZKBIO_TIMEOUT_MS || 30000);
const PAGE_SIZE = Number(process.env.ZKBIO_PAGE_SIZE || 500);

let cachedToken = null;
let loginInFlight = null;

// ---------------------------------------------------------------- helpers

function withTimeout(url, init = {}, ms = TIMEOUT_MS) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  return fetch(url, { ...init, signal: ac.signal }).finally(() => clearTimeout(t));
}

/** Accepts "YYYY/MM/DD", "YYYY-MM-DD", a Date, or undefined. Returns "YYYY-MM-DD". */
function toISODate(value, fallbackDaysFromToday = 0) {
  if (!value) {
    const d = new Date(Date.now() + fallbackDaysFromToday * 86400000);
    return toISODate(d);
  }
  if (value instanceof Date) {
    // Format in PKT, because the whole system thinks in PKT.
    const p = {};
    for (const { type, value: v } of new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(value)) p[type] = v;
    return `${p.year}-${p.month}-${p.day}`;
  }
  const s = String(value).trim().replace(/\//g, '-');
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) throw new Error(`Unrecognised date: ${value}`);
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

/** "2026-11-30 19:33:20" out of whatever ZKBio Time returned. */
function normalisePunchTime(raw) {
  if (!raw) return null;
  const s = String(raw).trim().replace('T', ' ');
  const m = s.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/);
  if (m) return `${m[1]} ${m[2]}`;
  const m2 = s.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/);
  return m2 ? `${m2[1]} ${m2[2]}:00` : null;
}

async function login() {
  if (loginInFlight) return loginInFlight;

  loginInFlight = (async () => {
    const res = await withTimeout(`${BASE}/api-token-auth/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: USERNAME, password: PASSWORD }),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        `ZKBio Time login failed (HTTP ${res.status}). ` +
        `Check ZKBIO_USERNAME / ZKBIO_PASSWORD. Note the username is case-sensitive. ` +
        `Server said: ${text.slice(0, 200)}`
      );
    }
    let json;
    try { json = JSON.parse(text); } catch {
      throw new Error(`ZKBio Time login returned non-JSON: ${text.slice(0, 200)}`);
    }
    const token = json.token || json.access || (json.data && json.data.token);
    if (!token) throw new Error(`ZKBio Time login returned no token: ${text.slice(0, 200)}`);
    cachedToken = token;
    return token;
  })();

  try { return await loginInFlight; } finally { loginInFlight = null; }
}

/** GET with one automatic re-login on 401 (tokens can be invalidated server-side). */
async function authedGet(path, params, retried = false) {
  if (!cachedToken) await login();

  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }

  const res = await withTimeout(url.toString(), {
    headers: { Authorization: `Token ${cachedToken}`, Accept: 'application/json' },
  });

  if (res.status === 401 && !retried) {
    cachedToken = null;
    await login();
    return authedGet(path, params, true);
  }

  const text = await res.text();
  if (!res.ok) {
    const hint = res.status === 403
      ? ' (403 usually means the ZKBio Time licence has no API module, or this user lacks API rights)'
      : '';
    throw new Error(`ZKBio Time GET ${url.pathname} -> ${res.status}${hint}: ${text.slice(0, 200)}`);
  }

  try { return JSON.parse(text); } catch {
    throw new Error(`ZKBio Time returned non-JSON from ${url.pathname}: ${text.slice(0, 200)}`);
  }
}

/** ZKBio Time 9.x returns {count,next,previous,data}; 8.x returns {...,results}. */
const rowsOf = (payload) =>
  Array.isArray(payload) ? payload
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.results) ? payload.results
    : [];

// ---------------------------------------------------------------- public

/**
 * Drop-in for the old fetchExternalApi().
 *
 * @param {string|Date} dates    range start, "YYYY/MM/DD" (as the old API took)
 * @param {string|Date} datesTo  range end,  "YYYY/MM/DD"
 * @returns {Promise<{status:number, data:Array}>}
 */
async function fetchExternalApi(dates, datesTo) {
  // Tolerate the old object-style call too: fetchExternalApi({ Dates, DatesTo })
  if (dates && typeof dates === 'object' && !(dates instanceof Date) && dates.Dates) {
    datesTo = dates.DatesTo;
    dates = dates.Dates;
  }

  const from = toISODate(dates);
  const to = toISODate(datesTo || dates);

  const startTime = `${from} 00:00:00`;
  const endTime = `${to} 23:59:59`;

  const collected = [];
  const seenPages = new Set();
  // 9.x wants `limit`, 8.x wants `page_size`. Sending both is harmless.
  let query = {
    start_time: startTime,
    end_time: endTime,
    ordering: 'punch_time,id',
    limit: PAGE_SIZE,
    page_size: PAGE_SIZE,
  };

  for (let guard = 0; ; guard++) {
    if (guard > 2000) throw new Error('ZKBio Time pagination guard tripped');

    const payload = await authedGet('/iclock/api/transactions/', query);
    const rows = rowsOf(payload);

    for (const r of rows) {
      const arriveTime = normalisePunchTime(r.punch_time);
      const enrollid = r.emp_code == null ? null : String(r.emp_code);
      if (!arriveTime || !enrollid) continue;

      collected.push({
        // Both spellings, because different call sites read different ones.
        enrollid,
        enrollId: enrollid,
        arrive_time: arriveTime,                       // "YYYY-MM-DD HH:MM:SS" PKT
        arrive_date: arriveTime.slice(0, 10).replace(/-/g, '/'), // "YYYY/MM/DD"
        // Extra context, ignored by existing code but useful in logs:
        _zkId: r.id,
        _device: r.terminal_alias || r.terminal_sn || null,
        _verify: r.verify_type_display || null,
      });
    }

    const next = payload?.next;
    if (!next || rows.length === 0) break;

    // Follow only the query string: the host in `next` can be an internal address.
    const qs = new URL(next, BASE).search.replace(/^\?/, '');
    if (seenPages.has(qs)) break;
    seenPages.add(qs);
    query = Object.fromEntries(new URLSearchParams(qs));
  }

  return { status: 200, data: collected };
}

/** Quick health check — handy for a /health route or a startup log line. */
async function ping() {
  const payload = await authedGet('/iclock/api/terminals/', { limit: 20, page_size: 20 });
  const devices = rowsOf(payload).map((d) => ({
    sn: d.sn,
    alias: d.alias,
    ip: d.ip_address,
    online: String(d.state) === '1',
    users: d.user_count,
    transactions: d.transaction_count,
    lastActivity: d.last_activity,
  }));
  return { ok: true, deviceCount: devices.length, devices };
}

module.exports = { fetchExternalApi, ping, _internal: { toISODate, normalisePunchTime } };
