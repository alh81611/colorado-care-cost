// Form logic with no page access, so Node can test it.

/**
 * The kinds of care on the page. The key is the price files' name for it. terms is the row of the plan summary that sets
 * the copay and coinsurance (readSbc().care), and what is how that row is named in messages.
 * codes are billing codes. For THERAPY they are numbers of visits instead; see therapyVisits(). For AMBULANCE they are the
 * base rate of a ride, priced as a typical charge by the engine (engine/ambulance.js), not from the price files: typical: true.
 */
export const CARE = {
  MRI: { name: 'MRI', terms: 'imaging', what: 'imaging', label: 'Which MRI?', codes: {
    73721: 'Hip, knee or ankle joint, without contrast',
    73718: 'Leg or foot, away from a joint, without contrast',
    73221: 'Shoulder, elbow or wrist, without contrast',
    72148: 'Lower back (lumbar spine), without contrast',
    72158: 'Lower back (lumbar spine), without and with contrast',
    72141: 'Neck (cervical spine), without contrast',
    70551: 'Brain, without contrast',
    70553: 'Brain, without and with contrast',
    74183: 'Abdomen, without and with contrast' } },
  CT: { name: 'CT scan', terms: 'imaging', what: 'imaging', label: 'Which CT scan?', codes: {
    70450: 'Head, without contrast',
    70486: 'Face and sinuses, without contrast',
    71250: 'Chest, without contrast',
    71260: 'Chest, with contrast',
    73700: 'Leg, knee, ankle or foot, without contrast',
    73200: 'Arm, shoulder, elbow, wrist or hand, without contrast',
    72131: 'Lower back (lumbar spine), without contrast',
    74176: 'Abdomen and pelvis, without contrast',
    74177: 'Abdomen and pelvis, with contrast' } },
  XRAY: { name: 'X-ray', terms: 'xray', what: 'X-ray', label: 'Which X-ray?', codes: {
    73562: 'Knee, 3 views',
    73560: 'Knee, 1 or 2 views',
    73564: 'Knee, 4 or more views',
    73590: 'Lower leg',
    73610: 'Ankle',
    73630: 'Foot',
    73502: 'Hip, 2 or 3 views',
    73030: 'Shoulder',
    73000: 'Collarbone',
    73060: 'Upper arm',
    73080: 'Elbow',
    73090: 'Forearm',
    73110: 'Wrist',
    73130: 'Hand',
    73140: 'Finger',
    71101: 'Ribs, one side, with chest',
    71046: 'Chest, 2 views',
    72040: 'Neck, 2 or 3 views',
    72100: 'Lower back, 2 or 3 views' } },
  VISIT: { name: 'Orthopedic or clinic visit', terms: 'specialistVisit', what: 'specialist visit', label: 'Which visit?', codes: {
    99203: 'New patient, about 30 minutes',
    99202: 'New patient, about 15 minutes',
    99204: 'New patient, about 45 minutes',
    99205: 'New patient, about 60 minutes',
    99213: 'Returning patient, about 20 minutes',
    99212: 'Returning patient, about 10 minutes',
    99214: 'Returning patient, about 30 minutes',
    99215: 'Returning patient, about 40 minutes' } },
  URGENT: { name: 'Urgent care visit', terms: 'urgentCare', what: 'urgent care', label: 'Which visit?', codes: {
    S9083: 'Urgent care visit, flat fee' } },
  THERAPY: { name: 'Physical therapy', terms: 'therapy', what: 'physical therapy', label: 'How many visits?', codes: {
    1: 'First visit only', 6: '6 visits', 12: '12 visits', 20: '20 visits' } },
  EQUIPMENT: { name: 'Knee brace or crutches', terms: 'equipment', what: 'equipment', label: 'Which item?', codes: {
    L1830: 'Knee immobilizer, off the shelf',
    L1812: 'Elastic knee brace with joints, off the shelf',
    L1833: 'Adjustable knee brace, off the shelf',
    L1832: 'Adjustable knee brace, fitted to you',
    L1851: 'Rigid knee brace, one side bar, off the shelf',
    L1852: 'Rigid knee brace, two side bars, off the shelf',
    L1843: 'Rigid knee brace, one side bar, fitted to you',
    L1845: 'Rigid knee brace, two side bars, fitted to you',
    E0114: 'Underarm crutches, pair',
    E0110: 'Forearm crutches, pair' } },
  // ER levels: the hospital picks the level after the visit, from how complex the care was. Level 4 is a guess, not data.
  ER: { name: 'Emergency room visit', terms: 'emergency', what: 'emergency room care', label: 'Which level?', start: '99284', codes: {
    99281: 'Level 1 of 5: very minor problem',
    99282: 'Level 2 of 5: minor problem',
    99283: 'Level 3 of 5: moderate problem',
    99284: 'Level 4 of 5: serious problem (our starting guess)',
    99285: 'Level 5 of 5: most serious problem' } },
  AMBULANCE: { name: 'Ambulance ride', terms: 'ambulance', what: 'emergency transport', label: 'Which ride?', typical: true, codes: {
    A0429: 'Ground ambulance, basic life support',
    A0427: 'Ground ambulance, advanced life support',
    A0431: 'Helicopter' } },
};

/** Cares in the menu. */
export const MENU = Object.keys(CARE);
/** Cares left out of the page's menu for now: ER visits until their prices are read from the insurer files (the user's
 * choice, 2026-12-23). Remove ER here once the ER export is in. */
export const HIDDEN = new Set(['ER']);
export const SHOWN = MENU.filter((care) => !HIDDEN.has(care));
/** Cares priced from the price files. Ambulance rides are left out of those (scripts/care_rules.py ON_PAGE): the insurers
 * list almost no Colorado ambulance services (2026-12-23), so the page shows a typical charge instead. */
export const PRICED = MENU.filter((care) => !CARE[care].typical);
/** Starting values the person can change; shown in the boxes, so never hidden. The user's choice (2026-12-22). */
export const DEFAULT_COPAY = 50;
export const DEFAULT_COINSURANCE = 20; // percent
/** Starting copay and coinsurance by terms group, the user's choice (2026-12-23). In 24 real Colorado plan summaries
 * (data/raw/sbc/expected.csv) most visits had a copay, while most X-rays and many MRIs and CTs had none, with 20% the
 * most common coinsurance. A guessed $50 copay on an X-ray hid its real price. Therapy and equipment start blank. */
const STARTS = {
  specialistVisit: { copay: String(DEFAULT_COPAY), coinsurance: '' },
  urgentCare: { copay: String(DEFAULT_COPAY), coinsurance: '' },
  imaging: { copay: '', coinsurance: String(DEFAULT_COINSURANCE) },
  xray: { copay: '', coinsurance: String(DEFAULT_COINSURANCE) },
  // 10 of the 21 plan summaries that could be read listed 20% coinsurance after the deductible for an ambulance ride.
  ambulance: { copay: '', coinsurance: String(DEFAULT_COINSURANCE) },
  // 9 of the 21 plan summaries that could be read listed 20% coinsurance for emergency room care; 7 listed a copay ($250 to $750).
  emergency: { copay: '', coinsurance: String(DEFAULT_COINSURANCE) },
};
/** Starting values for one terms group: copay and coinsurance as above, and "deductible comes first" for every kind of care
 * (the user's choice, 2026-12-23). All blank before a kind of care is chosen. */
export const startingTerms = (termsKey) => (termsKey ? { copay: '', coinsurance: '', ...STARTS[termsKey], applies: 'yes' }
  : { copay: '', coinsurance: '', applies: '' });
export const DEFAULT_OOP_LEFT = 5000;
export const DEFAULT_DEDUCTIBLE_LEFT = 500; // the user's choice (2026-12-23)
export const DEFAULT_MILES = 10; // shown in the box and in the results heading, so it is never hidden; a judgment call

/** The miles box -> a whole number of miles. Insurers pay for each mile, so part of a mile counts as a whole one. */
export function rideMiles(text) {
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value) || value <= 0) throw new FormError('miles', 'Enter the miles, 1 or more. A guess is fine.');
  if (value > 500) throw new FormError('miles', 'Enter 500 miles or less.');
  return Math.ceil(value);
}

/**
 * A place's name for the page. Many are registered in capitals with the company type: "SUMMIT ORTHOPEDICS PLLC" -> "Summit Orthopedics".
 * Short words with no vowel (PT, PRSV) are taken for initials and left alone, and so is a name already in mixed case.
 */
export function placeName(name) {
  const short = name.replace(/(?:[,.\s]+(?:LLC|L\.L\.C\.|PLLC|P\.?C\.?|INC\.?|LLP))+$/i, '');
  if (/[a-z]/.test(short)) return short;
  return short.replace(/[A-Z][A-Z']*/g, (w) => (w === 'UCHEALTH' ? 'UCHealth' : ['CMED', 'ED', 'UC'].includes(w) || (w.length < 5 && !/[AEIOUY]/.test(w)) ? w
    : ['AND', 'AT', 'OF', 'THE', 'FOR'].includes(w) ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase())).replace(/^[a-z]/, (c) => c.toUpperCase());
}

/** A course of physical therapy for estimateVisits(): an evaluation, then visits with two 15-minute units of exercise. */
export const therapyVisits = (count) => Array.from({ length: count }, (_, i) => [i === 0 ? { code: '97161', units: 1 } : { code: '97110', units: 2 }]);
export const THERAPY_NOTE = 'The first therapy visit is an evaluation. Each later one is 30 minutes of exercise. Other treatments cost more.';

/** The care's name with the chosen code, for headings: "MRI: Hip, knee or ankle, without contrast". miles: for an ambulance ride. */
export const careTitle = (care, code, miles) => {
  if (care === 'URGENT') return CARE.URGENT.name;
  return `${CARE[care].name}: ${CARE[care].codes[code]}${care === 'AMBULANCE' ? `, ${miles} ${miles === 1 ? 'mile' : 'miles'}` : ''}`;
};

/** The visits estimateVisits() needs for one menu choice priced from the price files. */
export function serviceVisits(care, code) {
  if (CARE[care].typical) throw new Error(`${care} has a typical charge, not visits`);
  if (care === 'THERAPY') return therapyVisits(Number(code));
  return [[{ code, units: 1 }]];
}

/**
 * The service rows of the form -> a trip, in the order given: [{care, code, miles, visits}], or for an ambulance ride
 * [{care, code, miles, ride: {code, miles}}], which the engine prices as a typical charge. rows: [{care, code, miles}] as
 * form strings. Errors name the row's own box: care-0, code-1, miles-1.
 */
export function tripFromRows(rows) {
  if (!rows.length) throw new Error('a trip needs at least one service row');
  return rows.map(({ care, code, miles: milesText }, i) => {
    if (!care) throw new FormError(`care-${i}`, i ? 'Choose a type of care, or remove this service.' : 'Choose a type of care.');
    if (!Object.hasOwn(CARE, care)) throw new Error(`unknown care ${JSON.stringify(care)}`);
    if (!code) throw new FormError(`code-${i}`, 'Choose one.');
    let miles = null;
    if (care === 'AMBULANCE') {
      try {
        miles = rideMiles(milesText);
      } catch (error) {
        throw error instanceof FormError ? new FormError(`miles-${i}`, error.message) : error;
      }
    }
    return CARE[care].typical ? { care, code, miles, ride: { code, miles } } : { care, code, miles, visits: serviceVisits(care, code) };
  });
}

/** The plan summary rows a trip needs terms for, each once, in the order the trip first needs it. */
export const termsGroups = (trip) => [...new Set(trip.map((s) => CARE[s.care].terms))];

/** The results heading for a trip: one service keeps careTitle(), several are joined with " + ". */
export const tripTitle = (trip) => trip.map((s) => careTitle(s.care, s.code, s.miles)).join(' + ');

/** The menu of networks. Each id is a file name in data/prices/{area}/. */
export const INSURERS = {
  anthem: { name: 'Anthem Blue Cross', employers: 'employers-anthem', note: "These codes aren't printed on member cards.", networks: {
    'anthem-051_06B0': 'Network 06B0', 'anthem-051_06E0': 'Network 06E0', 'anthem-051_06S0': 'Network 06S0', 'anthem-051_06X0': 'Network 06X0' } },
  cigna: { name: 'Cigna', employers: 'employers-cigna', note: 'Your card may name the network.', networks: {
    'cigna-national-oap': 'Open Access Plus (OAP)', 'cigna-national-ppo': 'PPO', 'cigna-localplus': 'LocalPlus',
    'cigna-denver-co-connect-network': 'Connect, Denver', 'cigna-colorado-cpop': 'Colorado CPOP',
    'cigna-health-care-alliance-of-the-front-range': 'Health Care Alliance of the Front Range' } },
  uhc: { name: 'UnitedHealthcare', employers: 'employers-uhc', note: 'Hospital prices come from the hospitals themselves. Check that the hospital is in your network.', networks: {
    'uhc-choice-plus': 'Choice Plus' } },
};

/**
 * Networks left out of the menu because their price files are the same as another's: the one shown -> the ones it stands for.
 * web_form.test.js fails if a data refresh makes them differ; then give each its own entry in INSURERS.
 */
export const SAME_PRICES = { 'cigna-national-oap': ['cigna-pathwell-oap'], 'cigna-national-ppo': ['cigna-pathwell-ppo'],
  'cigna-localplus': ['cigna-localplus-with-ebh-plus-pathwell'] };

/** Words for what findEmployer() found. -> {message, network}; network is a menu id only if there is exactly one. */
export function employerAnswer(found, insurer) {
  const { name, networks: menu } = INSURERS[insurer];
  const shown = (id) => Object.entries(SAME_PRICES).find(([, twins]) => twins.includes(id))?.[0] ?? id;
  if (found.status === 'none') {
    return { network: null, message: `No ${name} employer with that name. Try fewer words, or ask your HR team.${found.note ? ` ${found.note}` : ''}` };
  }
  const names = [...new Set(found.employers.map((e) => e.name))];
  const who = names.length > 3 ? `${names.length} employers match, such as ${names.slice(0, 2).join(' and ')}` : names.join(', ');
  const ids = [...new Set(found.networks.filter((n) => n.priced).map((n) => shown(n.id)))];
  const other = found.networks.some((n) => !n.priced);
  if (!ids.length) return { network: null, message: `${who}: uses a network we don't have prices for.` };
  const labels = ids.map((id) => {
    if (!menu[id]) throw new Error(`network ${id} is not in the ${insurer} menu`);
    return menu[id];
  });
  if (ids.length === 1 && !other) return { network: ids[0], message: `${who}: ${labels[0]}. Check that this is your employer.` };
  return { network: null, message: `${who}: could be ${labels.join(' or ')}${other ? ", or one we don't have prices for" : ''}. ${names.length > 1 ? 'Type more of the name, or ask' : 'Ask'} your HR team which is yours.` };
}

/** An input the person has to fix. field is the id of the form control. */
export class FormError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

function number(text, field, name) {
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) throw new FormError(field, `${name} must be 0 or more.`);
  return value;
}

/**
 * Raw form strings -> plan terms for engine/cost.js. Blank copay or coinsurance means the plan has none.
 * badInput lists number fields the browser could not parse: they look blank, so they must not count as "none".
 * what names the care in messages, such as "imaging".
 * unread lists fields the plan summary reader could not read: blank there means "unknown", not "none".
 * ids: the form ids of this terms group's copay, coinsurance and applies boxes, named in errors. unread holds the keys
 * (copay, coinsurance), badInput the form ids.
 */
export function planFromForm({ deductible, oop, copay, coinsurance, applies, badInput = [], unread = [] }, what,
  ids = { copay: 'copay', coinsurance: 'coinsurance', applies: 'applies' }) {
  if (badInput.length) throw new FormError(badInput[0], 'Enter numbers only.');
  if (deductible === '') throw new FormError('deductible', 'Enter how much of your deductible is left. Enter 0 if you have met it.');
  if (oop === '') throw new FormError('oop', 'Enter how much of your out-of-pocket max is left.');
  if (copay === '' && coinsurance === '') {
    throw new FormError(ids.copay, `Enter your copay for ${what}, your coinsurance, or both. Enter 0% if it's free after the deductible.`);
  }
  for (const [key, text, name] of [['copay', copay, `${what} copay`], ['coinsurance', coinsurance, `${what} coinsurance`]]) {
    const field = ids[key];
    if (unread.includes(key) && text === '') {
      throw new FormError(field, `We couldn't read the ${name} in your plan summary. Enter it, or 0 if your plan has none.`);
    }
  }
  if (applies !== 'yes' && applies !== 'no') throw new FormError(ids.applies, `Say whether the deductible applies to ${what}.`);
  const percent = coinsurance === '' ? null : number(coinsurance, ids.coinsurance, 'Coinsurance');
  if (percent > 100) throw new FormError(ids.coinsurance, 'Coinsurance must be 100% or less.');
  return {
    deductibleRemaining: number(deductible, 'deductible', 'Deductible left'),
    oopRemaining: number(oop, 'oop', 'Out-of-pocket max left'),
    copay: copay === '' ? null : number(copay, ids.copay, 'Copay'),
    coinsurance: percent === null ? null : percent / 100,
    deductibleApplies: applies === 'yes',
  };
}

const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** One line for the closed copay and coinsurance section: what is filled in and what is still needed. */
export function termsSummary({ copay, coinsurance, applies, unread = [] }) {
  const have = [copay !== '' && `$${copay} copay`, coinsurance !== '' && `${coinsurance}% coinsurance`,
    applies === 'yes' && 'deductible comes first', applies === 'no' && "deductible doesn't apply"].filter(Boolean);
  if (!have.length) return 'Needed. Add your plan summary or enter them yourself.';
  const need = [copay === '' && (unread.includes('copay') || coinsurance === '') && 'copay',
    coinsurance === '' && (unread.includes('coinsurance') || copay === '') && 'coinsurance',
    !applies && 'whether the deductible applies'].filter(Boolean);
  return `${have.join(', ')}.${need.length ? ` Still needed: ${need.join(', ')}.` : ''}`;
}

/** {low, high} -> "$662 to $698", or one amount if both round to the same dollar. */
export function range({ low, high }) {
  const [a, b] = [whole.format(low), whole.format(high)];
  return a === b ? a : `${a} to ${b}`;
}

/** "4747 ARAPAHOE AVE" -> "4747 Arapahoe Ave". The price files give addresses in capitals. */
export function addressCase(text) {
  return text.toLowerCase().replace(/\b(?:(?:ne|nw|se|sw|us|po)\b|[a-z])/g, (m) => m.toUpperCase());
}

/** Yearly amounts from readSbc(), as notes: only the person knows what is left of them. */
export function yearlyNotes(fields) {
  return [['deductible', 'Yearly deductible'], ['outOfPocketMax', 'Yearly out-of-pocket max']].map(([key, name]) => (
    fields[key].status === 'read' ? `${name}: ${whole.format(fields[key].value)}. Enter what's left of it below.` : `Couldn't read the ${name.toLowerCase()}.`));
}

/**
 * Form values for one kind of care from readSbc(). values holds form strings. A field that was not read is left out of it,
 * and unread gives its form id.
 */
export function fromSbc(fields, terms) {
  const { copay, coinsurance, deductibleApplies } = fields.care[terms];
  const values = {};
  if (copay.status === 'read') values.copay = copay.value === null ? '' : String(copay.value);
  if (coinsurance.status === 'read') values.coinsurance = coinsurance.value === null ? '' : String(Math.round(coinsurance.value * 1000) / 10);
  if (deductibleApplies.status === 'read') values.applies = deductibleApplies.value ? 'yes' : 'no';
  return { values, unread: ['copay', 'coinsurance', 'applies'].filter((id) => !(id in values)) };
}
