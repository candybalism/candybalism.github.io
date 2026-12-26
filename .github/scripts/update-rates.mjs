// Reads DonationAlerts' own price conversions and writes rates.json next to index.html.
// DonationAlerts has no public "rates" endpoint, but its donation page settings list the
// same price in every currency (e.g. 30 RUB = 0.36 USD = 167.63 KZT). We derive rates from those.
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const PAGE = 'x_mangal_x';
// Currencies shown on the site, in this order. Must exist on DonationAlerts.
const CURRENCIES = ['USD', 'EUR', 'PLN', 'KZT', 'TRY', 'BRL', 'UZS'];

const out = process.env.RATES_FILE ||
  (!existsSync('index.html') && existsSync('docs/index.html') ? 'docs/rates.json' : 'rates.json');

async function load() {
  if (process.env.DA_JSON) return JSON.parse(await readFile(process.env.DA_JSON, 'utf8')); // for tests
  const r = await fetch(`https://www.donationalerts.com/api/v1/user/${PAGE}/donationpagesettings`,
    { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`DonationAlerts answered HTTP ${r.status}`);
  return r.json();
}

const { data } = await load();
const samples = [
  ...(data.text_to_speech?.synthesizer_voices ?? []).map(v => v.prices),
  data.stickers?.per_sticker_amounts,
  data.text_to_speech?.min_amounts,
].filter(p => p?.RUB > 0).sort((a, b) => b.RUB - a.RUB);

const rates = {}, min = {};
for (const c of CURRENCIES) {
  // Every published price is rounded to 0.01, so each one gives a range for the true rate.
  // Intersect the ranges and keep the upper end: a viewer never pays less than the RUB price.
  let lo = 0, hi = Infinity;
  for (const p of samples) {
    if (!(p[c] > 0)) continue;
    const a = Math.max(lo, (p[c] - 0.005) / p.RUB), b = Math.min(hi, (p[c] + 0.005) / p.RUB);
    if (a <= b) { lo = a; hi = b; }
  }
  if (!Number.isFinite(hi) || hi / lo > 1.1) throw new Error(`No reliable ${c} rate in the DonationAlerts response`);
  rates[c] = Number(hi.toPrecision(7));
  min[c] = Number(data.text_donations?.min_amounts?.[c]) || 0; // smallest donation DonationAlerts accepts
}

await writeFile(out, JSON.stringify({ source: 'donationalerts.com', updated: new Date().toISOString(), base: 'RUB', rates, min }, null, 1) + '\n');
console.log(out, rates, min);
