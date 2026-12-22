// Rebuilds packages/db/seed/countries.json and airports.json from open data.
// Usage: node packages/db/scripts/build-reference-data.ts
//
// Sources (see packages/db/seed/README.md):
// - OurAirports (public domain): airports, countries, scheduled service flag.
// - mwgg/Airports (MIT): IANA time zone per airport, joined on ICAO or IATA code.
import { writeFileSync } from 'node:fs';

const OURAIRPORTS = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main';
const MWGG = 'https://raw.githubusercontent.com/mwgg/Airports/master/airports.json';
const outDir = new URL('../seed/', import.meta.url);

/** Minimal RFC 4180 parser: quoted fields, doubled quotes, commas inside quotes. */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? '';
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((cells) => Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ''])));
}

async function get(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`GET ${url} answered ${String(response.status)}`);
  return response.text();
}

const SOUTH_ASIA = ['BD', 'IN', 'PK', 'NP', 'LK', 'BT', 'MV', 'AF'];
const MIDDLE_EAST = [
  'AE',
  'QA',
  'SA',
  'OM',
  'BH',
  'KW',
  'JO',
  'IQ',
  'IR',
  'IL',
  'LB',
  'SY',
  'YE',
  'TR',
];

const countries = parseCsv(await get(`${OURAIRPORTS}/countries.csv`))
  // ZZ is OurAirports' placeholder for an unknown country.
  .filter((c) => /^[A-Z]{2}$/.test(c.code ?? '') && c.code !== 'ZZ')
  .map((c) => {
    const iso2 = c.code ?? '';
    const region = SOUTH_ASIA.includes(iso2)
      ? 'south_asia'
      : MIDDLE_EAST.includes(iso2)
        ? 'middle_east'
        : c.continent === 'EU'
          ? 'europe'
          : 'other';
    return [iso2, c.name ?? '', region];
  })
  .sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''));

const tzByCode = new Map<string, string>();
const mwgg = JSON.parse(await get(MWGG)) as Record<
  string,
  { icao: string; iata: string; tz: string }
>;
for (const a of Object.values(mwgg)) {
  if (!a.tz) continue;
  if (a.icao) tzByCode.set(`icao:${a.icao}`, a.tz);
  if (a.iata) tzByCode.set(`iata:${a.iata}`, a.tz);
}

const RANK: Record<string, number> = { large_airport: 2, medium_airport: 1, small_airport: 0 };
const knownCountries = new Set(countries.map((c) => c[0]));
const seen = new Set<string>();
let missingTz = 0;
const airports = parseCsv(await get(`${OURAIRPORTS}/airports.csv`))
  .filter((a) => a.scheduled_service === 'yes' && /^[A-Z0-9]{3}$/.test(a.iata_code ?? ''))
  .filter((a) => (a.type ?? '') in RANK && knownCountries.has(a.iso_country ?? ''))
  .sort((a, b) => (RANK[b.type ?? ''] ?? 0) - (RANK[a.type ?? ''] ?? 0))
  .flatMap((a) => {
    const iata = a.iata_code ?? '';
    if (seen.has(iata)) return [];
    const icao = /^[A-Z]{4}$/.test(a.icao_code ?? '') ? (a.icao_code ?? '') : null;
    const tz = (icao && tzByCode.get(`icao:${icao}`)) ?? tzByCode.get(`iata:${iata}`);
    if (!tz) {
      missingTz++;
      return [];
    }
    seen.add(iata);
    return [
      [
        iata,
        icao,
        a.name ?? '',
        a.municipality || a.name || '',
        a.iso_country ?? '',
        tz,
        Number(Number(a.latitude_deg).toFixed(4)),
        Number(Number(a.longitude_deg).toFixed(4)),
        RANK[a.type ?? ''] ?? 0,
      ],
    ];
  })
  .sort((a, b) => String(a[0]).localeCompare(String(b[0])));

writeFileSync(new URL('countries.json', outDir), `${JSON.stringify(countries)}\n`);
writeFileSync(
  new URL('airports.json', outDir),
  `[\n${airports.map((a) => JSON.stringify(a)).join(',\n')}\n]\n`,
);
console.log(
  `Wrote ${String(countries.length)} countries and ${String(airports.length)} airports ` +
    `(${String(missingTz)} skipped without a time zone).`,
);
