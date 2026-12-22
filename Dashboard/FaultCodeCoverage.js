const client = require('../client');

// The owner's test account; its scans are not customer data
const EXCLUDED_USER_ID = 345746;
const CACHE_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 20;
const TOP_LIMIT = 50;

const MISSING_FILTERS = {
  all: () => true,
  description: (code) => code.description_source === 'none',
  generic: (code) => code.description_source === 'generic',
  causes: (code) => !code.has_causes,
  solutions: (code) => !code.has_solutions,
  name_mismatch: (code) => code.name_mismatch_scans > 0,
};

// "opel", "Opel" and "Bajaj-Bikes", "Bajaj Bikes" are the same make
const makeKey = (column) =>
  `TRIM(REGEXP_REPLACE(TRANSLATE(LOWER(${column}), 'éèêëáàâäöôüç', 'eeeeaaaaoouc'), '[^a-z0-9]+', ' ', 'g'))`;

const LIBRARY_ROWS = `
  SELECT 'title' AS kind, make, dtc, generic, title AS body FROM my_fault_codes
  UNION ALL
  SELECT 'description', make, dtc, generic, description FROM my_fault_code_description
  UNION ALL
  SELECT 'cause', make, dtc, generic, causes FROM my_fault_code_causes
  UNION ALL
  SELECT 'solution', make, dtc, generic, solution FROM my_fault_code_solutions`;

const LIBRARY_QUERY = `
  WITH library AS (${LIBRARY_ROWS}),
  codes AS (
    SELECT FALSE AS is_generic, ${makeKey('make')} AS make_key, MIN(make) AS make_name, UPPER(TRIM(dtc)) AS dtc,
      BOOL_OR(kind IN ('title', 'description')) AS described,
      BOOL_OR(kind = 'cause') AS causes,
      BOOL_OR(kind = 'solution') AS solutions
    FROM library WHERE make IS NOT NULL AND TRIM(body) <> ''
    GROUP BY 2, 4
    UNION ALL
    SELECT TRUE, '', 'Generic', UPPER(TRIM(dtc)),
      BOOL_OR(kind IN ('title', 'description')), BOOL_OR(kind = 'cause'), BOOL_OR(kind = 'solution')
    FROM library WHERE generic AND TRIM(body) <> ''
    GROUP BY 4
  )
  SELECT is_generic, make_key, MIN(make_name) AS make_name,
    COUNT(*) FILTER (WHERE described)::int AS described,
    COUNT(*) FILTER (WHERE causes)::int AS causes,
    COUNT(*) FILTER (WHERE solutions)::int AS solutions
  FROM codes GROUP BY 1, 2`;

// One row per make + code seen in fault scans. A code found in several systems counts once per scan.
const SEEN_QUERY = `
  WITH hits AS MATERIALIZED (
    SELECT DISTINCT s.id, s.user_id, s.make, ${makeKey('s.make')} AS make_key, UPPER(TRIM(k.dtc)) AS dtc,
      s.scan_start_time AS seen_at,
      COALESCE(NULLIF(TRIM(s.vin), ''), NULLIF(TRIM(s.license_plate), ''), LOWER(TRIM(s.model)), '') AS vehicle,
      ($2::date IS NULL OR s.scan_start_time >= $2::date)
        AND ($3::date IS NULL OR s.scan_start_time < $3::date + 1) AS in_range
    FROM mode_alls_new s
    CROSS JOIN LATERAL JSON_ARRAY_ELEMENTS(
      CASE WHEN JSON_TYPEOF(s."decodedArray") = 'array' THEN s."decodedArray" ELSE '[]'::json END) AS item
    CROSS JOIN LATERAL JSON_OBJECT_KEYS(
      CASE WHEN JSON_TYPEOF(item -> 'decodedFaultArray') = 'object'
        THEN item -> 'decodedFaultArray' ELSE '{}'::json END) AS k(dtc)
    WHERE s.type = 'scan' AND s.user_id IS DISTINCT FROM $1::int
  ),
  library AS MATERIALIZED (
    SELECT kind, make, ${makeKey('make')} AS make_key, UPPER(TRIM(dtc)) AS dtc, generic, body
    FROM (${LIBRARY_ROWS}) AS l
    WHERE UPPER(TRIM(dtc)) IN (SELECT dtc FROM hits) AND TRIM(body) <> ''
  ),
  own AS (
    SELECT make_key, dtc,
      MIN(body) FILTER (WHERE kind = 'title') AS title,
      MIN(body) FILTER (WHERE kind = 'description') AS description,
      BOOL_OR(kind = 'cause') AS causes,
      BOOL_OR(kind = 'solution') AS solutions,
      ARRAY_AGG(DISTINCT make::text) FILTER (WHERE kind IN ('title', 'description')) AS makes
    FROM library WHERE make IS NOT NULL GROUP BY 1, 2
  ),
  shared AS (
    SELECT dtc,
      MIN(body) FILTER (WHERE kind = 'title') AS title,
      MIN(body) FILTER (WHERE kind = 'description') AS description,
      BOOL_OR(kind = 'cause') AS causes,
      BOOL_OR(kind = 'solution') AS solutions
    FROM library WHERE generic GROUP BY 1
  )
  SELECT h.make_key, MIN(h.make) AS make_name, h.dtc,
    COALESCE(MIN(own.title), MIN(own.description), MIN(shared.title), MIN(shared.description)) AS description,
    CASE WHEN COALESCE(MIN(own.title), MIN(own.description)) IS NOT NULL THEN 'own'
      WHEN COALESCE(MIN(shared.title), MIN(shared.description)) IS NOT NULL THEN 'generic'
      ELSE 'none' END AS description_source,
    COALESCE(BOOL_OR(own.causes), FALSE) OR COALESCE(BOOL_OR(shared.causes), FALSE) AS has_causes,
    COALESCE(BOOL_OR(own.solutions), FALSE) OR COALESCE(BOOL_OR(shared.solutions), FALSE) AS has_solutions,
    COUNT(*) FILTER (WHERE h.in_range)::int AS scans,
    COUNT(DISTINCT (h.user_id, h.vehicle)) FILTER (WHERE h.in_range)::int AS vehicles,
    COUNT(*) FILTER (WHERE h.in_range AND own.makes IS NOT NULL AND h.make <> ALL(own.makes))::int
      AS name_mismatch_scans,
    TO_CHAR(MIN(h.seen_at), 'YYYY-MM-DD') AS first_seen,
    TO_CHAR(MAX(h.seen_at) FILTER (WHERE h.in_range), 'YYYY-MM-DD') AS last_seen
  FROM hits h
  LEFT JOIN own ON own.make_key = h.make_key AND own.dtc = h.dtc
  LEFT JOIN shared ON shared.dtc = h.dtc
  GROUP BY h.make_key, h.dtc
  HAVING COUNT(*) FILTER (WHERE h.in_range) > 0
  ORDER BY vehicles DESC, scans DESC, h.dtc`;

const cache = new Map();

const loadCoverage = async (from, to) => {
  // One at a time: the server is small and these are the heaviest queries on the dashboard
  const library = await client.query(LIBRARY_QUERY);
  const seen = await client.query(SEEN_QUERY, [EXCLUDED_USER_ID, from, to]);
  const companies = await client.query(`SELECT name, ${makeKey('name')} AS make_key FROM car_companies`);

  const names = new Map(companies.rows.map((row) => [row.make_key, row.name]));
  const nameOf = (row) => names.get(row.make_key) || row.make_name || 'Unknown';

  return {
    updated_at: new Date().toISOString(),
    library: library.rows.map((row) => ({ ...row, make: row.is_generic ? 'Generic' : nameOf(row) })),
    codes: seen.rows.map((row) => ({ ...row, make: nameOf(row) })),
  };
};

const getCoverage = (from, to) => {
  const key = `${from}|${to}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.data;

  const entry = { at: Date.now(), data: loadCoverage(from, to) };
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size > CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value);
  entry.data.catch(() => {
    if (cache.get(key) === entry) cache.delete(key);
  });
  return entry.data;
};

const parseDate = (value) => {
  if (value === undefined || value === '') return null;
  const isDate = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = isDate ? new Date(`${value}T00:00:00Z`) : null;
  if (!date || isNaN(date) || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError('Dates must be valid and look like 2026-12-31');
  }
  return value;
};

const countSeen = (codes) => {
  const count = (filter) => codes.filter(MISSING_FILTERS[filter]).length;
  return {
    codes: codes.length,
    sightings: codes.reduce((sum, code) => sum + code.scans, 0),
    generic_only: count('generic'),
    no_description: count('description'),
    no_causes: count('causes'),
    no_solutions: count('solutions'),
    name_mismatch: count('name_mismatch'),
  };
};

const publicCode = ({ make_name, ...code }) => code;

const withCoverage = (respond) => async (req, res) => {
  try {
    const from = parseDate(req.query.from);
    const to = parseDate(req.query.to);
    if (from && to && from > to) throw new RangeError('The start date is after the end date');
    return res.status(200).json(respond(await getCoverage(from, to), req.query));
  } catch (error) {
    if (error instanceof RangeError) return res.status(400).json({ error: error.message });
    console.error('Error building fault code coverage:', error.message);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
};

// Per make: codes in the library, and codes seen in scans that lack text
const getCoverageSummary = withCoverage(({ updated_at, library, codes }) => {
  const makes = new Map();
  const rowFor = ({ make_key, make }) => {
    if (!makes.has(make_key)) {
      makes.set(make_key, { make_key, make, library: { described: 0, causes: 0, solutions: 0 }, codes: [] });
    }
    return makes.get(make_key);
  };

  const libraryCounts = ({ described, causes, solutions }) => ({ described, causes, solutions });
  library.filter((row) => !row.is_generic).forEach((row) => { rowFor(row).library = libraryCounts(row); });
  codes.forEach((code) => rowFor(code).codes.push(code));

  const generic = library.find((row) => row.is_generic);
  return {
    updated_at,
    generic: generic ? libraryCounts(generic) : { described: 0, causes: 0, solutions: 0 },
    totals: countSeen(codes),
    makes: [...makes.values()]
      .map(({ codes: makeCodes, ...row }) => ({ ...row, seen: countSeen(makeCodes) }))
      .sort((a, b) => b.seen.sightings - a.seen.sightings || b.library.described - a.library.described),
  };
});

// The codes behind one number in the summary
const getCoverageCodes = withCoverage(({ updated_at, codes }, { make, missing = 'all' }) => {
  if (!Object.hasOwn(MISSING_FILTERS, missing)) throw new RangeError('Unknown filter');
  return {
    updated_at,
    codes: codes
      .filter((code) => (make === undefined || code.make_key === make) && MISSING_FILTERS[missing](code))
      .map(publicCode),
  };
});

const getTopCodes = withCoverage(({ updated_at, codes }, { make }) => {
  if (typeof make !== 'string') throw new RangeError('Make is required');
  const makeCodes = codes.filter((code) => code.make_key === make);
  return { updated_at, total: makeCodes.length, codes: makeCodes.slice(0, TOP_LIMIT).map(publicCode) };
});

module.exports = { getCoverageSummary, getCoverageCodes, getTopCodes };
