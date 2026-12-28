const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const reply = (statusCode, body) => ({ statusCode, headers, body: JSON.stringify(body) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function lookup(bin) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch("https://lookup.binlist.net/" + encodeURIComponent(bin), {
      headers: { "Accept-Version": "3", "Accept": "application/json" }
    });
    if (res.status === 429) { await sleep(1500 * (attempt + 1)); continue; }
    return res;
  }
  return null;
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return reply(405, { ok: false, error: "POST only" });
  let input;
  try { input = JSON.parse(event.body || "{}"); } catch { return reply(400, { ok: false, error: "Invalid JSON" }); }
  const bin = String(input.bin || "").trim();
  if (!/^\d{6,8}$/.test(bin)) return reply(400, { ok: false, error: "Only 6 to 8 digit BIN prefixes are accepted" });
  try {
    const res = await lookup(bin);
    if (!res) return reply(429, { ok: false, error: "Rate limited, try again later" });
    if (res.status === 404) {
      return reply(200, { ok: true, found: false, country: "Unknown", flag: "", currency: "", bank: "Unknown", network: "Unknown", type: "Unknown", level: "Unknown", prepaid: "" });
    }
    if (!res.ok) return reply(502, { ok: false, error: "BIN provider returned HTTP " + res.status });
    const d = await res.json();
    const c = d.country || {};
    const b = d.bank || {};
    return reply(200, {
      ok: true,
      found: true,
      country: c.name || c.alpha2 || "Unknown",
      flag: c.emoji || "",
      currency: c.currency || "",
      bank: b.name || "Unknown",
      network: d.scheme || "Unknown",
      type: d.type || "Unknown",
      level: d.brand || "Unknown",
      prepaid: d.prepaid === true ? "Yes" : d.prepaid === false ? "No" : ""
    });
  } catch {
    return reply(502, { ok: false, error: "Could not reach BIN lookup provider" });
  }
};
