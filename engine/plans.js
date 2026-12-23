// Plan lookup: which price file an employer or marketplace plan uses, from the files in data/plans/.
// Plain ES module. The page downloads a whole lookup file and searches it here, so what a person types stays on their device.
// Every answer is one of: 'none', 'several', 'not priced' or 'one'. It never picks between possibilities.

const words = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(Boolean);

/** Every typed word must start a word in the name. "vail resorts" matches "Vail Resorts, Inc." but not "Avail Health". */
const matches = (typed, name) => {
  const have = words(name);
  return typed.every((t) => have.some((h) => h.startsWith(t)));
};

const distinct = (list) => [...new Set(list)];

/** Say what a list of networks means. networks: [{id, priced}] */
function networkAnswer(networks) {
  if (!networks.length) return { status: 'not priced', networks };
  if (networks.length > 1) return { status: 'several', networks };
  return { status: networks[0].priced ? 'one' : 'not priced', networks };
}

/**
 * Find an employer by name or by its nine-digit EIN in one employers-*.json file.
 * Returns {status, employers, networks, note}. 'one' means one network with prices on this site, whatever the number of
 * matching employer names. 'several' lists the networks so the person can compare them with their insurance card.
 */
export function findEmployer(file, query) {
  const digits = query.replace(/[\s-]/g, '');
  const byEin = /^\d{9}$/.test(digits);
  const typed = words(query);
  if (!byEin && typed.join('').length < 3) throw new Error('type at least 3 letters of the employer name, or a 9-digit EIN');
  const found = file.employers.filter(([name, ein]) => (byEin ? ein === digits : matches(typed, name)));
  const note = file.partial ?? null;
  if (!found.length) return { status: 'none', employers: [], networks: [], note };
  const exact = byEin ? [] : found.filter(([name]) => words(name).join(' ') === typed.join(' '));
  const use = exact.length ? exact : found;
  const networks = distinct(use.flatMap(([, , nets]) => nets)).map((i) => {
    if (!file.networks[i]) throw new Error(`the lookup file has no network ${i}`);
    return file.networks[i];
  });
  return { ...networkAnswer(networks), employers: use.map(([name, ein]) => ({ name, ein })), note };
}

/**
 * Find marketplace plans by name or plan id. Plans with the same name can differ in deductible (for example the
 * reduced-cost versions), so each comes back as its own match. Amounts are yearly totals, not what is left.
 */
export function findMarketplacePlan(file, query) {
  const typed = words(query);
  if (typed.join('').length < 3) throw new Error('type at least 3 letters of the plan name, or its plan id');
  const id = query.trim().toUpperCase();
  const plans = file.plans.filter((p) => p.id === id || p.id.startsWith(`${id}-`) || matches(typed, p.name));
  const status = { 0: 'none', 1: 'one' }[plans.length] ?? 'several';
  return { status, plans, year: file.year };
}
