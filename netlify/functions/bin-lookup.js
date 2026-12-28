const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const reply = (statusCode, body) => ({ statusCode, headers, body: JSON.stringify(body) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = "BulkBinChecker/1.0";

async function getJson(url, extra) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { headers: Object.assign({ "Accept": "application/json", "User-Agent": UA }, extra || {}) });
    if (res.status === 429) { await sleep(800 * (attempt + 1)); continue; }
    return res;
  }
  return null;
}

async function fromBinlistIo(bin) {
  const extra = process.env.BINLIST_IO_KEY ? { "X-API-Key": process.env.BINLIST_IO_KEY } : {};
  const res = await getJson("https://binlist.io/lookup/" + encodeURIComponent(bin) + "/", extra);
  if (!res || !res.ok) return { failed: true, status: res ? res.status : 429 };
  const d = await res.json();
  if (!d.success) return { found: false };
  const c = d.country || {};
  const b = d.bank || {};
  return {
    found: true,
    country: c.name || c.alpha2 || "",
    flag: c.emoji || "",
    bank: b.name || "",
    network: d.scheme || "",
    type: d.type || "",
    level: d.category || "",
    prepaid: String(d.category || "").toUpperCase() === "PREPAID" ? "Yes" : ""
  };
}

async function fromBinlistNet(bin) {
  const res = await getJson("https://lookup.binlist.net/" + encodeURIComponent(bin), { "Accept-Version": "3" });
  if (!res) return { failed: true, status: 429 };
  if (res.status === 404) return { found: false };
  if (!res.ok) return { failed: true, status: res.status };
  const d = await res.json();
  const c = d.country || {};
  const b = d.bank || {};
  return {
    found: true,
    country: c.name || c.alpha2 || "",
    flag: c.emoji || "",
    bank: b.name || "",
    network: d.scheme || "",
    type: d.type || "",
    level: d.brand || "",
    prepaid: d.prepaid === true ? "Yes" : d.prepaid === false ? "No" : ""
  };
}

function fill(primary, backup) {
  const out = Object.assign({}, primary);
  if (backup && backup.found) {
    ["country", "flag", "bank", "network", "type", "level", "prepaid"].forEach((k) => { if (!out[k] && backup[k]) out[k] = backup[k]; });
  }
  return out;
}

exports.handler = async (event) => {
  if (event.httpMethod === "GET") {
    const q = (event.queryStringParameters || {}).bin || "414720";
    const out = { keySet: !!process.env.BINLIST_IO_KEY };
    try { out.io = await fromBinlistIo(q); } catch (e) { out.io = "error: " + e.message; }
    try { out.net = await fromBinlistNet(q); } catch (e) { out.net = "error: " + e.message; }
    return reply(200, out);
  }
  if (event.httpMethod !== "POST") return reply(405, { ok: false, error: "POST only" });
  let input;
  try { input = JSON.parse(event.body || "{}"); } catch { return reply(400, { ok: false, error: "Invalid JSON" }); }
  const bin = String(input.bin || "").trim();
  if (!/^\d{6,8}$/.test(bin)) return reply(400, { ok: false, error: "Only 6 to 8 digit BIN prefixes are accepted" });
  try {
    let a = await fromBinlistIo(bin);
    let b = null;
    if (a.failed || !a.found || !a.bank || !a.type || !a.level) {
      try { b = await fromBinlistNet(bin); } catch { b = null; }
    }
    if (a.failed && (!b || b.failed)) {
      return reply(502, { ok: false, error: "BIN provider failed" });
    }
    const base = a.found ? a : (b && b.found ? b : null);
    if (!base) {
      return reply(200, { ok: true, found: false, country: "Unknown", flag: "", currency: "", bank: "Unknown", network: "Unknown", type: "Unknown", level: "Unknown", prepaid: "", notes: "BIN not found in any source" });
    }
    const m = fill(base, base === a ? b : a);
    const missing = [];
    if (!m.country) missing.push("country");
    if (!m.bank) missing.push("bank");
    if (!m.network) missing.push("network");
    if (!m.type) missing.push("type");
    if (!m.level) missing.push("category");
    return reply(200, {
      ok: true,
      found: true,
      country: m.country || "Unknown",
      flag: m.flag || "",
      currency: "",
      bank: m.bank || "Unknown",
      network: m.network || "Unknown",
      type: m.type || "Unknown",
      level: m.level || "Unknown",
      prepaid: m.prepaid || "",
      notes: missing.length ? "Missing: " + missing.join(", ") : "Complete"
    });
  } catch {
    return reply(502, { ok: false, error: "Could not reach BIN lookup provider" });
  }
};
