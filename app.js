import { ASSUMPTIONS, CARE_ASSUMPTIONS, estimateAll, estimateAllTrips, estimateAllVisits, estimateTrip } from './engine/cost.js';
import { findEmployer } from './engine/plans.js';
import { CARE, DEFAULT_DEDUCTIBLE_LEFT, DEFAULT_MILES, DEFAULT_OOP_LEFT, FormError, INSURERS, SHOWN, SAME_PRICES, THERAPY_NOTE, addressCase, careTitle, employerAnswer, fromSbc, placeName, startingTerms,
  planFromForm, range, termsGroups, termsSummary, tripFromRows, tripTitle, yearlyNotes } from './form.js';
import { addMap, loadMapData } from './map-page.js';
import { cashText, costText, floorText, question, rangeText, ratingText, reasonText, rowReason, tripGaps } from './wording.js';
import { distanceText, findStart, miles, placesForMap } from './map-model.js';
import { el, loadJson } from './page.js';

const $ = (id) => document.getElementById(id);
const BILLS = { facility: 'Facility', read: 'Radiologist', global: 'Scan and radiologist together', technical: 'Scan',
  visit: 'Visit', therapy: 'Therapy', equipment: 'Item', ride: 'Ride, base rate', mileage: 'Miles' };
/** What one code of a series is, after its bill's name. */
const PARTS = { 97161: 'evaluation', 97110: 'each 15 minutes' };
const LEFT = ['deductible', 'oop'];
const TRIP_NOTE = 'Your deductible is used up in the order the services are listed. Your insurer uses it up in the order the bills arrive, which can differ.';
const FIRST_ROWS = 12;
const MORE_ROWS = 25;
const termsByGroup = new Map(); // plan summary row -> {copay, coinsurance, applies, unread}, so one kind of care's terms never price another
let sbcFields = null; // readSbc() of the chosen plan summary
let readingSbc = false; // a plan summary is being read: its terms are unknown until it is done
let start = null; // the town or ZIP distances are measured from

/* Results */

function facts(e, place, withAddress = true) {
  const items = [];
  const add = (name, value, hint) => items.push(el('div', {}, el('dt', { textContent: name }),
    el('dd', { textContent: value }), ...(hint ? [el('dd', { className: 'hint', textContent: hint })] : [])));
  if (e.allowed) add("Total price before your plan's share", range(e.allowed), e.ride && 'A typical Colorado charge, not a place\u2019s price.');
  if (e.ride) add("Medicare's 2026 Colorado rate", range(e.ride.medicare), 'Urban rate to the rate for the most rural areas.');
  const bills = e.evidence.rating === 'not offered' ? [] : e.bills;
  for (const b of bills) {
    const name = PARTS[b.code] ? `${BILLS[b.bill]}, ${PARTS[b.code]}` : BILLS[b.bill];
    if (b.status === 'priced') add(name, range(b), `From the ${b.source}, ${b.sourceDate}`);
    else add(name, 'No price');
  }
  if (e.cash.status === 'priced') add('Cash price without insurance', range(e.cash), `Covers the ${e.cash.covers}. Cash usually doesn't count toward your deductible.`);
  if (withAddress && place) add('Address', `${addressCase(`${place.address}, ${place.city}`)} ${place.zip}`);
  return el('dl', {}, ...items);
}

/** The cost side of a row: the insured amount and its evidence, then the cash price beside it. */
function costCell(e, amount) {
  const cash = cashText(e);
  return el('span', { className: 'cost' }, el('strong', { textContent: e.memberCost ? `Insurance: ${amount}` : amount }),
    ...(e.memberCost ? [el('span', { className: `evidence ${e.evidence.rating}`, textContent: ratingText(e) })] : []),
    el('span', { className: 'hint', textContent: cash.text }), ...(cash.cheaper ? [el('span', { className: 'cheaper', textContent: 'Cash may be cheaper' })] : []));
}

/** One place: a short line that opens for the details. */
function siteRow(e, place, at, code) {
  const { rating, reasons } = e.evidence;
  const under = [addressCase(place.city), start && (at ? distanceText(start, at).replace('About ', '') : 'distance unknown'),
    rowReason(e)].filter(Boolean).join(' · ');
  const amount = e.memberCost ? costText(e).text : rating === 'not offered' ? 'Not offered' : floorText(e) ?? 'No price';
  const ask = question(e, code);
  const hint = (textContent) => el('p', { className: 'hint', textContent });
  return el('li', { className: 'site', id: `site-${e.site.id}` }, el('details', {},
    el('summary', {},
      el('span', { className: 'who' }, el('strong', { textContent: e.site.name }), el('span', { className: 'hint', textContent: under })),
      costCell(e, amount)),
    el('div', { className: 'more' }, ...[rangeText(e), ...reasons.map((r) => reasonText(e, r))].filter(Boolean).map(hint),
      ...(ask ? [el('p', { className: 'ask' }, `Ask ${ask.who}: `, el('strong', { textContent: ask.text }))] : []),
      ...(rating === 'not offered' ? [hint(`Checked ${reasons[0].checkedOn}: ${reasons[0].source}`)] : []), facts(e, place))));
}

/** One service of a trip: its share within the trip, evidence and bills. service: the form's row. */
function partBlock(t, p, service, place) {
  const hint = (textContent) => el('p', { className: 'hint', textContent });
  const title = careTitle(service.care, service.code, service.miles);
  if (p.status === 'not listed') return el('div', { className: 'part' }, el('h3', { textContent: title }), hint('This place isn\u2019t listed for this kind of care.'));
  const share = p.memberCost && t.memberCost ? costText(p).text : p.evidence.rating === 'not offered' ? 'Not offered' : 'No price';
  const ask = question(p, service.code);
  return el('div', { className: 'part' }, el('h3', { textContent: `${title}: ${share}` }),
    ...[rangeText(p), ...p.evidence.reasons.map((r) => reasonText(p, r))].filter(Boolean).map(hint),
    ...(ask ? [el('p', { className: 'ask' }, `Ask ${ask.who}: `, el('strong', { textContent: ask.text }))] : []), facts(p, place, false));
}

/** One place for a trip of several services: the total, then each service's share and evidence. trip: the form's services. */
function tripRow(t, place, at, trip) {
  const under = [addressCase(place.city), start && (at ? distanceText(start, at).replace('About ', '') : 'distance unknown'),
    t.memberCost && rowReason(t)].filter(Boolean).join(' · ');
  const amount = t.memberCost ? costText(t).text : tripGaps(t);
  const hint = (textContent) => el('p', { className: 'hint', textContent });
  const part = (p, i) => partBlock(t, p, trip[i], place);
  return el('li', { className: 'site', id: `site-${t.site.id}` }, el('details', {},
    el('summary', {},
      el('span', { className: 'who' }, el('strong', { textContent: t.site.name }), el('span', { className: 'hint', textContent: under })),
      costCell(t, amount)),
    el('div', { className: 'more' }, ...(t.memberCost ? [hint(`Evidence is rated by the weakest service. ${reasonText(t, t.evidence.reasons[0])}`)] : []),
      ...t.parts.map(part), hint(`Address: ${addressCase(`${place.address}, ${place.city}`)} ${place.zip}`))));
}

/** A list that shows a few rows at a time. reveal(id) adds rows until that place is on the page, and returns its row or null. */
function pagedList(items, row, first) {
  const list = el('ol', { className: 'sites' });
  const more = el('button', { type: 'button', className: 'quiet more-rows' });
  let shown = 0;
  const showTo = (n) => {
    list.append(...items.slice(shown, n).map(row));
    shown = Math.max(shown, Math.min(n, items.length));
    more.hidden = shown === items.length;
    more.textContent = `Show ${Math.min(MORE_ROWS, items.length - shown)} more of ${items.length}`;
  };
  more.addEventListener('click', () => {
    const next = shown;
    showTo(shown + MORE_ROWS);
    list.children[next].querySelector('summary').focus();
  });
  showTo(first);
  return { nodes: [list, more], reveal(id) {
    const at = items.findIndex((e) => e.site.id === id);
    if (at === -1) return null;
    if (at >= shown) showTo(at + 1);
    return list.children[at];
  } };
}

/** Today here, like 2026-12-31. (toISOString would give tomorrow in a Colorado evening.) */
function today() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/** The engine's services for a trip and the money left, which every group's plan holds the same. */
function tripServices(trip, plans) {
  const left = plans.get(CARE[trip[0].care].terms);
  const services = trip.map((s) => {
    const { copay, coinsurance, deductibleApplies } = plans.get(CARE[s.care].terms);
    const terms = { copay, coinsurance, deductibleApplies };
    return s.ride ? { ride: s.ride, terms } : { visits: s.visits, terms };
  });
  return { left, services };
}

/** Every place's estimate for the trip, and how to draw one row. One service keeps the page's single-service rows. */
function estimates(prices, trip, plans) {
  if (trip.length === 1) {
    const [{ care, code, visits }] = trip;
    const plan = plans.get(CARE[care].terms);
    const all = care === 'THERAPY' ? estimateAllVisits(prices, visits, plan, today()) : estimateAll(prices, code, plan, today());
    return { all, row: (e, place, at) => siteRow(e, place, at, code),
      missingNote: 'At least one price is missing, or the place doesn\u2019t offer this. "At least" amounts leave out the missing bills.' };
  }
  const { left, services } = tripServices(trip, plans);
  return { all: estimateAllTrips(prices, services, left, today()), row: (t, place, at) => tripRow(t, place, at, trip),
    missingNote: 'These places lack at least one of the services, or a price for it. A place has a total only if it has every service.' };
}

/** The notes under the results: what each kind of care takes for granted. */
function showAssumptions(trip) {
  const notes = trip.flatMap(({ care }) => [...(CARE_ASSUMPTIONS[care] ?? ASSUMPTIONS), ...(care === 'THERAPY' ? [THERAPY_NOTE] : [])]);
  $('assumptions').replaceChildren(...[...new Set([...notes, ...(trip.length > 1 ? [TRIP_NOTE] : [])])].map((a) => el('li', { textContent: a })));
}

/** A trip of ambulance rides only: one typical charge, not tied to any place, so no list or map. */
function showRides(prices, trip, plans) {
  const { left, services } = tripServices(trip, plans);
  const t = estimateTrip(prices, null, services, left, today());
  const hint = (textContent) => el('p', { className: 'hint', textContent });
  $('results').replaceChildren(el('div', { className: 'results-head' }, el('h2', { id: 'results-title', textContent: tripTitle(trip), tabIndex: -1 }),
    hint('Insurers\u2019 price files list almost no Colorado ambulance services, so this is a typical charge, not your area\u2019s service.')),
  el('div', { className: 'ride-result' },
    el('p', {}, costCell(t, costText(t).text)),
    ...(trip.length > 1 ? [hint(`Evidence is rated by the weakest service. ${reasonText(t, t.evidence.reasons[0])}`)] : []),
    ...t.parts.map((p, i) => partBlock(t, p, trip[i], null))));
  $('results').hidden = false;
  showAssumptions(trip);
}

function showResults({ prices, trip, plans, mapData }) {
  if (trip.every((s) => s.ride)) return showRides(prices, trip, plans);
  const { all, row: drawRow, missingNote } = estimates(prices, trip, plans);
  const places = new Map(prices.sites.map((s) => [s.id, s]));
  const done = all.filter((e) => e.memberCost);
  const rest = all.filter((e) => !e.memberCost);
  const offered = rest.filter((e) => e.evidence.rating !== 'not offered');
  // Only full estimates go on the map, unless there are none.
  const located = mapData && placesForMap(done.length ? done : offered, prices.sites, mapData.coordinates);
  const points = new Map(mapData ? Object.entries(mapData.coordinates.places) : []);
  let [map, full, partial] = [null, null, null];

  const heading = el('h2', { id: 'results-title', textContent: tripTitle(trip), tabIndex: -1 });
  const count = done.length ? `Full estimates for ${done.length} of ${all.length} places.` : `No full estimates on this network. Places listed: ${all.length}.`;
  const lists = el('div', { className: 'lists' });
  const mapBox = el('div', { className: 'map-section' });
  const split = el('div', { className: 'split' }, lists, mapBox);

  const input = el('input', { id: 'start', type: 'text', autocomplete: 'off', spellcheck: false, value: start?.label ?? '' });
  input.setAttribute('aria-describedby', 'start-note');
  const note = el('p', { id: 'start-note', className: 'hint' });
  note.setAttribute('role', 'status');
  const sort = el('select', { id: 'sort' }, el('option', { value: 'cost', textContent: 'Lowest cost' }), el('option', { value: 'near', textContent: 'Nearest' }));

  function drawLists() {
    const far = (e) => (points.has(e.site.id) ? miles(start, points.get(e.site.id)) : Infinity);
    const order = (items) => (start && sort.value === 'near' ? items.map((e) => [far(e), e]).sort(([a], [b]) => (a === b ? 0 : a - b)).map(([, e]) => e) : items);
    const row = (e) => drawRow(e, places.get(e.site.id), points.get(e.site.id));
    full = pagedList(order(done), row, FIRST_ROWS);
    partial = pagedList(order(rest), row, FIRST_ROWS);
    const others = el('details', { className: 'others', open: !done.length }, el('summary', { textContent: `${rest.length} without a full estimate` }),
      el('p', { className: 'hint', textContent: missingNote }), ...partial.nodes);
    lists.replaceChildren(...(done.length ? full.nodes : []), ...(rest.length ? [others] : []));
    sort.disabled = !start;
  }

  function setStart() {
    const found = input.value.trim() ? findStart(mapData.basemap, input.value) : { start: null };
    start = found.start ?? null; // an unknown town must not leave the last one's distances up
    input.toggleAttribute('aria-invalid', Boolean(found.message));
    if (found.message) input.setAttribute('aria-invalid', 'true');
    if (!start) sort.value = 'cost';
    note.textContent = found.message ?? (start ? `Straight-line miles from the center of ${start.label}. Driving is farther.` : '');
    map?.setStart(start);
    drawLists();
  }

  /** Open a place's row and bring it into view. */
  function openRow(id, focus) {
    const row = full.reveal(id) ?? partial.reveal(id);
    if (!row) throw new Error(`no row for place ${id}`);
    row.closest('.others')?.setAttribute('open', '');
    lists.querySelectorAll('.on-map').forEach((n) => n.classList.remove('on-map'));
    row.classList.add('on-map');
    row.firstElementChild.open = true;
    if (focus) showView('list');
    row.scrollIntoView({ block: focus ? 'center' : 'nearest' });
    if (focus) row.querySelector('summary').focus({ preventScroll: true });
  }

  const views = ['list', 'map'].map((name) => el('button', { type: 'button', className: 'quiet', textContent: name === 'list' ? 'List' : 'Map', onclick: () => showView(name) }));
  function showView(name) { // phones show one at a time; wider screens ignore this
    split.dataset.view = name;
    views.forEach((b, i) => b.setAttribute('aria-pressed', String((i === 1) === (name === 'map'))));
  }
  showView('list');

  const insurer = Object.values(INSURERS).find((i) => prices.network in i.networks);
  const others = Object.keys(insurer.networks).length > 1 ? ` Other ${insurer.name} networks can have different prices, or none.` : '';
  const twins = (SAME_PRICES[prices.network] ?? []).length ? ' Cigna Pathwell versions have the same prices.' : '';
  const tools = el('div', { className: 'tools' },
    el('div', { className: 'field' }, el('label', { htmlFor: 'start', textContent: 'Distance from' }),
      el('div', { className: 'with-button' }, input, el('button', { type: 'button', className: 'quiet', textContent: 'Set', onclick: setStart }))),
    el('div', { className: 'field' }, el('label', { htmlFor: 'sort', textContent: 'Sort by' }), sort),
    el('div', { className: 'views' }, ...views), note);
  input.placeholder = 'Town, ZIP';
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') setStart(); });
  sort.addEventListener('change', drawLists);

  $('results').replaceChildren(el('div', { className: 'results-head' }, heading,
    el('p', { className: 'hint', textContent: `${count} Insurer prices dated ${prices.insurerFileDate}.${twins}${others}` })), tools, split);
  $('results').hidden = false;
  if (located) {
    const missing = located.missing.length;
    const list = located.places.map((p) => {
      const s = places.get(p.id);
      return { ...p, address: `${addressCase(`${s.address}, ${s.city}`)} ${s.zip}` };
    });
    const left = [done.length && offered.length && 'Only places with a full estimate are on the map.',
      missing && `${missing} more ${missing === 1 ? "isn't" : "aren't"} shown because we couldn't locate the address.`].filter(Boolean).join(' ');
    if (list.length) map = addMap(mapBox, { basemap: mapData.basemap, places: list, note: left, onSelect: (id) => openRow(id, false), onShowInList: (id) => openRow(id, true) });
    else mapBox.replaceChildren(el('p', { className: 'hint', textContent: "We couldn't locate any of these places on the map." }));
    setStart();
  } else {
    mapBox.replaceChildren(el('p', { className: 'hint', textContent: "The map couldn't be loaded. The list has every place and price." }));
    input.disabled = true;
    drawLists();
  }
  showAssumptions(trip);
}

/* Form */

/** The care chosen in each service row so far; rows with no care yet are left out. */
const chosenCares = () => [...$('services').children].map((_, i) => $(`care-${i}`).value).filter(Boolean);
/** The terms groups the chosen care needs, each once, in order. */
const chosenGroups = () => [...new Set(chosenCares().map((care) => CARE[care].terms))];
/** A terms group's name in messages, such as "imaging". */
const groupWhat = (group) => Object.values(CARE).find((c) => c.terms === group).what;

/** A terms group's starting values: the plan summary's, else the starting guesses. */
function initialTerms(group) {
  if (readingSbc) return { copay: '', coinsurance: '', applies: undefined, unread: ['copay', 'coinsurance', 'applies'] };
  const { values, unread } = sbcFields ? fromSbc(sbcFields, group) : { values: {}, unread: [] };
  // Starting guesses fill the boxes only when the plan summary gave neither term, so a read copay never meets a guessed
  // coinsurance. "No copay" read from a summary stays blank. "Deductible comes first" starts at yes whenever the summary
  // didn't say, whatever it said about the copay.
  const guess = !('copay' in values) && !('coinsurance' in values);
  const starts = startingTerms(group);
  const begin = { ...(guess ? starts : { copay: '', coinsurance: '' }), applies: starts.applies };
  return { copay: values.copay ?? begin.copay, coinsurance: values.coinsurance ?? begin.coinsurance, applies: values.applies ?? begin.applies,
    unread: unread.filter((id) => !begin[id]) };
}

/** What a terms group's boxes hold now, or what was kept for it while its boxes are not drawn. */
function readTerms(group) {
  const kept = termsByGroup.get(group);
  if (!kept) throw new Error(`no terms for ${group}`);
  if (!$(`copay-${group}`)) return kept;
  return { copay: $(`copay-${group}`).value, coinsurance: $(`coinsurance-${group}`).value,
    applies: document.querySelector(`[name=applies-${group}]:checked`)?.value, unread: kept.unread };
}

/** Draw one block of copay and coinsurance boxes for each terms group the chosen care needs, keeping what was typed. */
function drawTerms() {
  for (const group of termsByGroup.keys()) termsByGroup.set(group, readTerms(group));
  const groups = chosenGroups();
  for (const group of groups) if (!termsByGroup.has(group)) termsByGroup.set(group, initialTerms(group));
  const box = (group, key, label, unit) => {
    const input = el('input', { id: `${key}-${group}`, type: 'number', inputMode: 'decimal', min: '0', step: key === 'copay' ? '0.01' : '0.1',
      value: termsByGroup.get(group)[key] });
    if (key === 'coinsurance') input.max = '100';
    input.setAttribute('aria-describedby', 'share-hint');
    const sign = el('span', { textContent: unit });
    sign.setAttribute('aria-hidden', 'true');
    return el('div', { className: 'field' }, el('label', { htmlFor: input.id, textContent: label }),
      el('div', { className: key === 'copay' ? 'unit' : 'unit after' }, ...(key === 'copay' ? [sign, input] : [input, sign])));
  };
  const blocks = groups.map((group) => {
    const radio = (value, text) => el('label', {}, el('input', { type: 'radio', name: `applies-${group}`, value, checked: termsByGroup.get(group).applies === value }), ` ${text}`);
    return el('div', { className: 'terms-group' }, el('p', { textContent: `Your plan's terms for ${groupWhat(group)}:` }),
      el('div', { className: 'row' }, box(group, 'copay', 'Copay', '$'), box(group, 'coinsurance', 'Coinsurance', '%'),
        el('fieldset', { className: 'field', id: `applies-${group}` }, el('legend', { textContent: 'Deductible comes first?' }),
          el('div', { className: 'choices' }, radio('yes', 'Yes'), radio('no', 'No')))));
  });
  $('terms-groups').replaceChildren(...(blocks.length ? blocks : [el('p', { textContent: 'Choose a type of care first. Terms differ by care.' })]));
  showTerms();
}

function showTerms() {
  const groups = chosenGroups();
  if (!groups.length) {
    $('terms-summary').textContent = 'Choose a type of care first.';
    return;
  }
  const name = (g) => `${groupWhat(g)[0].toUpperCase()}${groupWhat(g).slice(1)}`;
  $('terms-summary').textContent = groups.length === 1 ? termsSummary(readTerms(groups[0]))
    : groups.map((g) => `${name(g)}: ${termsSummary(readTerms(g))}`).join(' ');
}

/** Replace every terms group with the plan summary's, or with the starting guesses when there is none. */
function resetTerms() {
  termsByGroup.clear();
  $('terms-groups').replaceChildren();
  drawTerms();
}

/** Add a service row: type of care, which one, and miles for an ambulance ride. -> its care menu. */
function addService() {
  const i = $('services').children.length;
  const care = el('select', { id: `care-${i}`, required: true }, el('option', { value: '', textContent: 'Choose a type' }),
    ...SHOWN.map((value) => el('option', { value, textContent: CARE[value].name })));
  const code = el('select', { id: `code-${i}`, required: true });
  const miles = el('input', { id: `miles-${i}`, type: 'number', inputMode: 'decimal', min: '1', max: '500', step: 'any', required: true, value: String(DEFAULT_MILES) });
  miles.setAttribute('aria-describedby', `miles-hint-${i}`);
  const codeLabel = el('label', { htmlFor: code.id, textContent: 'Which one?' });
  const codeField = el('div', { className: 'field', hidden: true }, codeLabel, code);
  const milesField = el('div', { className: 'field', hidden: true }, el('label', { htmlFor: miles.id, textContent: 'Miles in the ambulance' }), miles,
    el('p', { className: 'hint', id: `miles-hint-${i}`, textContent: 'Each mile with you on board is billed. A guess is fine.' }));
  const fields = [el('div', { className: 'field' }, el('label', { htmlFor: care.id, textContent: i ? `Service ${i + 1}` : 'Type of care' }), care), codeField, milesField];
  const remove = i ? [el('button', { type: 'button', className: 'quiet remove', textContent: 'Remove', onclick: () => removeService(i) })] : [];
  care.addEventListener('input', () => { // 'input', so the terms are drawn before the form's own input handler reads them
    const chosen = CARE[care.value];
    codeField.hidden = !chosen || Object.keys(chosen.codes).length === 1; // one option is already chosen
    milesField.hidden = care.value !== 'AMBULANCE';
    if (chosen) {
      codeLabel.textContent = chosen.label;
      fillMenu(code, 'Choose one', chosen.codes);
      if (chosen.start) code.value = chosen.start; // a starting guess the person can change
    } else {
      code.replaceChildren();
    }
    drawTerms();
  });
  $('services').append(el('li', { className: 'service' }, el('div', { className: 'row' }, ...fields), ...remove));
  return care;
}

/** The service rows as form strings. */
const serviceRows = () => [...$('services').children].map((_, i) => ({ care: $(`care-${i}`).value, code: $(`code-${i}`).value, miles: $(`miles-${i}`).value }));

/** Remove one service row, keeping the others' choices in order. */
function removeService(at) {
  const rows = serviceRows().filter((_, i) => i !== at);
  $('services').replaceChildren();
  rows.forEach((r, i) => {
    const care = addService();
    care.value = r.care;
    care.dispatchEvent(new Event('change'));
    $(`code-${i}`).value = r.code;
    $(`miles-${i}`).value = r.miles;
  });
  clearResults();
  drawTerms();
  $('add-service').focus();
}

function clearResults() {
  $('results').hidden = true;
  $('error').textContent = '';
  document.querySelectorAll('#form [aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
}

/** Fold the form to one line, or open it again. */
function fold(closed) {
  $('form').hidden = closed;
  $('answers').hidden = !closed;
}

function fail(error) {
  fold(false);
  if (!(error instanceof FormError)) {
    console.error(error);
    $('form').querySelector('.submit').prepend($('error'));
    $('error').textContent = "Something went wrong, so there's no estimate to show. Reload the page and try again.";
    return;
  }
  const found = $(error.field);
  const control = found?.tagName === 'FIELDSET' ? found.querySelector('input') : found;
  if (!control) throw new Error(`no form control for ${error.field}`);
  const section = control.closest('details');
  if (section) section.open = true;
  control.closest('.field').append($('error')); // beside the answer to fix, so it's in view on a phone
  $('error').textContent = error.message;
  control.setAttribute('aria-errormessage', 'error');
  control.setAttribute('aria-invalid', 'true');
  control.focus({ preventScroll: true });
  control.closest('.field').scrollIntoView({ block: 'center' });
}

const answers = () => JSON.stringify([['area', 'insurer', 'network', ...LEFT].map((id) => $(id).value), serviceRows(),
  chosenGroups().map((g) => readTerms(g))]);

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  clearResults();
  const button = $('form').querySelector('[type=submit]');
  try {
    const [area, insurer, network] = ['area', 'insurer', 'network'].map((id) => $(id).value);
    if (!area) throw new FormError('area', 'Choose an area.');
    const trip = tripFromRows(serviceRows());
    if (!insurer) throw new FormError('insurer', 'Choose an insurer.');
    if (!network) throw new FormError('network', 'Choose a network, or find it by employer below.');
    const plans = new Map(termsGroups(trip).map((group) => {
      const ids = { copay: `copay-${group}`, coinsurance: `coinsurance-${group}`, applies: `applies-${group}` };
      return [group, planFromForm({
        ...Object.fromEntries(LEFT.map((id) => [id, $(id).value])),
        ...readTerms(group),
        badInput: [...LEFT, ids.copay, ids.coinsurance].filter((id) => $(id).validity.badInput),
      }, groupWhat(group), ids)];
    }));
    const asked = answers();
    button.textContent = 'Loading prices…';
    const [file, mapData] = await Promise.all([loadJson(`prices/${area}/${network}.json`),
      loadMapData(area).catch((error) => { console.error(error); return null; })]); // without the map, the list still has every price
    if (asked !== answers()) return;
    const prices = { ...file, sites: file.sites.map((s) => ({ ...s, name: placeName(s.name) })) };
    showResults({ prices, trip, plans, mapData });
    const money = (id) => range({ low: Number($(id).value), high: Number($(id).value) });
    $('answers-text').textContent = [$('area').selectedOptions[0].textContent.split(' (')[0],
      [INSURERS[insurer].name, INSURERS[insurer].networks[network]].join(' '), `${money('deductible')} deductible left`,
      `${money('oop')} out-of-pocket max left`].join(' · ');
    fold(true);
    $('results-title').focus({ preventScroll: true });
    $('answers').scrollIntoView();
  } catch (error) {
    fail(error);
  } finally {
    button.textContent = 'Show my costs';
  }
});

$('edit').addEventListener('click', () => {
  fold(false);
  $('form').scrollIntoView();
  $('area').focus({ preventScroll: true });
});

// A result must never sit beside inputs it wasn't worked out from.
$('form').addEventListener('input', (event) => {
  if (event.target === $('employer')) return; // only a search; it changes the estimate if it sets the network
  clearResults();
  showTerms();
});

function fillMenu(select, placeholder, options) {
  const entries = Object.entries(options);
  select.replaceChildren(...(entries.length > 1 ? [el('option', { value: '', textContent: placeholder })] : []),
    ...entries.map(([value, textContent]) => el('option', { value, textContent })));
}

$('add-service').addEventListener('click', () => {
  addService().focus();
  clearResults();
});

$('insurer').addEventListener('change', () => {
  const insurer = INSURERS[$('insurer').value];
  $('network-field').hidden = !insurer;
  $('employer-details').hidden = !insurer;
  $('employer-result').textContent = '';
  if (insurer) fillMenu($('network'), 'Choose a network', insurer.networks);
  else $('network').replaceChildren();
  $('network-note').textContent = insurer?.note ?? '';
});

async function lookUpEmployer() {
  const insurer = $('insurer').value;
  const typed = $('employer').value;
  const out = $('employer-result');
  if (typed.replace(/[^a-z0-9]/gi, '').length < 3) {
    out.textContent = 'Type at least 3 letters.';
    return;
  }
  out.textContent = 'Searching…';
  try {
    const list = await loadJson(`plans/${INSURERS[insurer].employers}.json`);
    if (insurer !== $('insurer').value || typed !== $('employer').value) return;
    const { message, network } = employerAnswer(findEmployer(list, typed), insurer);
    out.textContent = message;
    if (network && network !== $('network').value) {
      $('network').value = network;
      clearResults();
    }
  } catch (error) {
    console.error(error);
    out.textContent = "The search didn't work. Try again, or choose a network above.";
  }
}
$('employer-find').addEventListener('click', lookUpEmployer);
$('employer').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault(); // Enter here searches; it must not send the form
  lookUpEmployer();
});

$('sbc').addEventListener('change', async () => {
  const file = $('sbc').files[0];
  const out = $('sbc-result');
  out.replaceChildren();
  if (!file) return;
  sbcFields = null;
  readingSbc = true; // a new plan replaces every kind of care's terms, unknown until this file is read
  resetTerms();
  out.textContent = 'Reading your plan summary…';
  try {
    const [pdfjs, { pdfPages }, { readSbc }] = await Promise.all([
      import('./pdfjs/pdf.min.mjs'), import('./engine/pdf_text.js'), import('./engine/sbc.js')]);
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdfjs/pdf.worker.min.mjs', import.meta.url).href;
    const pages = await pdfPages(pdfjs, new Uint8Array(await file.arrayBuffer()));
    if (file !== $('sbc').files[0]) return; // another file was picked meanwhile
    sbcFields = readSbc(pages);
    readingSbc = false;
    resetTerms();
    clearResults();
    const unread = [...termsByGroup.values()].some((t) => t.unread.length);
    out.replaceChildren(...[
      termsByGroup.size ? 'Done. Check the boxes below.' : 'Done. Choose a type of care to see its terms.',
      ...yearlyNotes(sbcFields),
      unread && "Some of it couldn't be read. Enter the blanks yourself, or 0 if your plan has none.",
    ].filter(Boolean).map((t) => el('p', { textContent: t })));
  } catch (error) {
    console.error(error);
    if (file !== $('sbc').files[0]) return;
    readingSbc = false;
    resetTerms(); // nothing was read, so the person is entering their own terms: blank means "none" again
    out.textContent = "Couldn't read that file. It may be a scan or not a PDF. Enter your plan details below.";
  }
});

addService();
$('insurer').append(...Object.entries(INSURERS).map(([value, { name }]) => el('option', { value, textContent: name })));
$('assumptions').append(...ASSUMPTIONS.map((a) => el('li', { textContent: a })));
$('oop').value = String(DEFAULT_OOP_LEFT);
$('deductible').value = String(DEFAULT_DEDUCTIBLE_LEFT);
drawTerms();
