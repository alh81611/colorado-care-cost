import { ASSUMPTIONS, CARE_ASSUMPTIONS, estimateAll, estimateAllVisits } from './engine/cost.js';
import { findEmployer } from './engine/plans.js';
import { CARE, DEFAULT_DEDUCTIBLE_LEFT, DEFAULT_MILES, DEFAULT_OOP_LEFT, FormError, INSURERS, MENU, SAME_PRICES, THERAPY_NOTE, addressCase, ambulanceRide, careTitle, employerAnswer, fromSbc, placeName, startingTerms,
  planFromForm, range, rideMiles, termsSummary, therapyVisits, yearlyNotes } from './form.js';
import { addMap, loadMapData } from './map-page.js';
import { costText, floorText, question, rangeText, ratingText, reasonText, rowReason } from './wording.js';
import { distanceText, findStart, miles, placesForMap } from './map-model.js';
import { el, loadJson } from './page.js';

const $ = (id) => document.getElementById(id);
const BILLS = { facility: 'Facility', read: 'Radiologist', global: 'Scan and radiologist together', technical: 'Scan',
  visit: 'Visit', therapy: 'Therapy', equipment: 'Item', ride: 'Ride, base rate', mileage: 'Miles' };
/** What one code of a series is, after its bill's name. */
const PARTS = { 97161: 'evaluation', 97110: 'each 15 minutes', A0425: 'each mile', A0436: 'each mile' };
const NUMBERS = ['deductible', 'oop', 'copay', 'coinsurance'];
const FIRST_ROWS = 12;
const MORE_ROWS = 25;
const termsByCare = new Map(); // plan summary row -> what was typed or read for it, so one kind of care's terms never price another
let termsKey = null; // the row the copay and coinsurance boxes hold now
let sbcFields = null; // readSbc() of the chosen plan summary
let unreadTerms = []; // form ids the plan summary had but we couldn't read
let start = null; // the town or ZIP distances are measured from

/* Results */

function facts(e, place) {
  const items = [];
  const add = (name, value, hint) => items.push(el('div', {}, el('dt', { textContent: name }),
    el('dd', { textContent: value }), ...(hint ? [el('dd', { className: 'hint', textContent: hint })] : [])));
  if (e.allowed) add("Total price before your plan's share", range(e.allowed));
  const bills = e.evidence.rating === 'not offered' ? [] : e.bills;
  for (const b of bills) {
    const name = PARTS[b.code] ? `${BILLS[b.bill]}, ${PARTS[b.code]}` : BILLS[b.bill];
    if (b.status === 'priced') add(name, range(b), `From the ${b.source}, ${b.sourceDate}`);
    else add(name, 'No price');
  }
  if (e.cash.status === 'priced') add('Cash price without insurance', range(e.cash), `Covers the ${e.cash.covers}. Cash usually doesn't count toward your deductible.`);
  add('Address', `${addressCase(`${place.address}, ${place.city}`)} ${place.zip}`);
  return el('dl', {}, ...items);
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
      el('span', { className: 'cost' }, el('strong', { textContent: amount }),
        ...(e.memberCost ? [el('span', { className: `evidence ${rating}`, textContent: ratingText(e) })] : []))),
    el('div', { className: 'more' }, ...[rangeText(e), ...reasons.map((r) => reasonText(e, r))].filter(Boolean).map(hint),
      ...(ask ? [el('p', { className: 'ask' }, `Ask ${ask.who}: `, el('strong', { textContent: ask.text }))] : []),
      ...(rating === 'not offered' ? [hint(`Checked ${reasons[0].checkedOn}: ${reasons[0].source}`)] : []), facts(e, place))));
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

function showResults({ prices, care, code, miles, plan, mapData }) {
  const visits = { THERAPY: () => therapyVisits(Number(code)), AMBULANCE: () => ambulanceRide(code, miles) }[care];
  const all = visits ? estimateAllVisits(prices, visits(), plan, today()) : estimateAll(prices, code, plan, today());
  const places = new Map(prices.sites.map((s) => [s.id, s]));
  const done = all.filter((e) => e.memberCost);
  const rest = all.filter((e) => !e.memberCost);
  const offered = rest.filter((e) => e.evidence.rating !== 'not offered');
  // Only full estimates go on the map, unless there are none.
  const located = mapData && placesForMap(done.length ? done : offered, prices.sites, mapData.coordinates);
  const points = new Map(mapData ? Object.entries(mapData.coordinates.places) : []);
  let [map, full, partial] = [null, null, null];

  const heading = el('h2', { id: 'results-title', textContent: careTitle(care, code, miles), tabIndex: -1 });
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
    const row = (e) => siteRow(e, places.get(e.site.id), points.get(e.site.id), code);
    full = pagedList(order(done), row, FIRST_ROWS);
    partial = pagedList(order(rest), row, FIRST_ROWS);
    const others = el('details', { className: 'others', open: !done.length }, el('summary', { textContent: `${rest.length} without a full estimate` }),
      el('p', { className: 'hint', textContent: 'At least one price is missing, or the place doesn\u2019t offer this. "At least" amounts leave out the missing bills.' }), ...partial.nodes);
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
  $('assumptions').replaceChildren(...[...(CARE_ASSUMPTIONS[care] ?? ASSUMPTIONS), ...(care === 'THERAPY' ? [THERAPY_NOTE] : [])]
    .map((a) => el('li', { textContent: a })));
}

/* Form */

const terms = () => ({ copay: $('copay').value, coinsurance: $('coinsurance').value,
  applies: document.querySelector('[name=applies]:checked')?.value, unread: unreadTerms });

/** Replace every plan term at once, so terms from an earlier file or another kind of care can't mix with these. */
function setTerms(values, unread) {
  // Starting guesses fill the boxes only when the plan summary gave neither term, so a read copay never meets a guessed
  // coinsurance. "No copay" read from a summary stays blank.
  const guess = !('copay' in values) && !('coinsurance' in values);
  // "Deductible comes first" starts at yes whenever the summary didn't say, whatever it said about the copay.
  const starts = startingTerms(termsKey);
  const start = { ...(guess ? starts : { copay: '', coinsurance: '' }), applies: starts.applies };
  unreadTerms = unread.filter((id) => !start[id]);
  $('copay').value = values.copay ?? start.copay;
  $('coinsurance').value = values.coinsurance ?? start.coinsurance;
  const applies = values.applies ?? start.applies;
  document.querySelectorAll('[name=applies]').forEach((r) => { r.checked = r.value === applies; });
  showTerms();
}

function showTerms() {
  $('terms-summary').textContent = termsSummary(terms());
}

/** Show the terms for the chosen kind of care: what was typed for it before, else what the plan summary says. */
function switchTerms() {
  const next = CARE[$('care').value]?.terms ?? null;
  if (next === termsKey) return;
  if (termsKey) termsByCare.set(termsKey, terms());
  termsKey = next;
  const kept = next && termsByCare.get(next);
  if (kept) setTerms(kept, kept.unread);
  else fillFromSbc();
  $('terms-for').textContent = next ? `Your plan's terms for ${CARE[$('care').value].what}:` : 'Choose a type of care first. Terms differ by care.';
}

function fillFromSbc() {
  if (!sbcFields || !termsKey) return setTerms({}, []);
  const { values, unread } = fromSbc(sbcFields, termsKey);
  return setTerms(values, unread);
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
  const control = $(error.field) ?? document.querySelector(`[name=${error.field}]`);
  const section = control.closest('details');
  if (section) section.open = true;
  control.closest('.field').append($('error')); // beside the answer to fix, so it's in view on a phone
  $('error').textContent = error.message;
  control.setAttribute('aria-errormessage', 'error');
  control.setAttribute('aria-invalid', 'true');
  control.focus({ preventScroll: true });
  control.closest('.field').scrollIntoView({ block: 'center' });
}

const answers = () => ['area', 'care', 'code', 'miles', 'insurer', 'network', ...NUMBERS].map((id) => $(id).value).join('|') + terms().applies;

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  clearResults();
  const button = $('form').querySelector('[type=submit]');
  try {
    const [area, care, code, insurer, network] = ['area', 'care', 'code', 'insurer', 'network'].map((id) => $(id).value);
    if (!area) throw new FormError('area', 'Choose an area.');
    if (!care) throw new FormError('care', 'Choose a type of care.');
    if (!code) throw new FormError('code', 'Choose one.');
    const miles = care === 'AMBULANCE' ? rideMiles($('miles').value) : null;
    if (!insurer) throw new FormError('insurer', 'Choose an insurer.');
    if (!network) throw new FormError('network', 'Choose a network, or find it by employer below.');
    const plan = planFromForm({
      ...Object.fromEntries(NUMBERS.map((id) => [id, $(id).value])),
      ...terms(),
      badInput: NUMBERS.filter((id) => $(id).validity.badInput),
    }, CARE[care].what);
    const asked = answers();
    button.textContent = 'Loading prices…';
    const [file, mapData] = await Promise.all([loadJson(`prices/${area}/${network}.json`),
      loadMapData(area).catch((error) => { console.error(error); return null; })]); // without the map, the list still has every price
    if (asked !== answers()) return;
    const prices = { ...file, sites: file.sites.map((s) => ({ ...s, name: placeName(s.name) })) };
    showResults({ prices, care, code, miles, plan, mapData });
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

$('care').addEventListener('change', () => {
  const care = CARE[$('care').value];
  $('code-field').hidden = !care || Object.keys(care.codes).length === 1; // one option is already chosen
  $('miles-field').hidden = $('care').value !== 'AMBULANCE';
  if (care) {
    $('code-label').textContent = care.label;
    fillMenu($('code'), 'Choose one', care.codes);
  } else {
    $('code').replaceChildren();
  }
  switchTerms();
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
  termsByCare.clear(); // a new plan replaces every kind of care's terms
  setTerms({}, ['copay', 'coinsurance', 'applies']); // unknown until this file is read
  out.textContent = 'Reading your plan summary…';
  try {
    const [pdfjs, { pdfPages }, { readSbc }] = await Promise.all([
      import('./pdfjs/pdf.min.mjs'), import('./engine/pdf_text.js'), import('./engine/sbc.js')]);
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdfjs/pdf.worker.min.mjs', import.meta.url).href;
    const pages = await pdfPages(pdfjs, new Uint8Array(await file.arrayBuffer()));
    if (file !== $('sbc').files[0]) return; // another file was picked meanwhile
    sbcFields = readSbc(pages);
    fillFromSbc();
    clearResults();
    out.replaceChildren(...[
      termsKey ? 'Done. Check the boxes below.' : 'Done. Choose a type of care to see its terms.',
      ...yearlyNotes(sbcFields),
      unreadTerms.length && "Some of it couldn't be read. Enter the blanks yourself, or 0 if your plan has none.",
    ].filter(Boolean).map((t) => el('p', { textContent: t })));
  } catch (error) {
    console.error(error);
    if (file !== $('sbc').files[0]) return;
    setTerms({}, []); // nothing was read, so the person is entering their own terms: blank means "none" again
    out.textContent = "Couldn't read that file. It may be a scan or not a PDF. Enter your plan details below.";
  }
});

$('care').append(...MENU.map((value) => el('option', { value, textContent: CARE[value].name })));
$('insurer').append(...Object.entries(INSURERS).map(([value, { name }]) => el('option', { value, textContent: name })));
$('assumptions').append(...ASSUMPTIONS.map((a) => el('li', { textContent: a })));
$('terms-for').textContent = 'Choose a type of care first. Terms differ by care.';
$('miles').value = String(DEFAULT_MILES);
$('oop').value = String(DEFAULT_OOP_LEFT);
$('deductible').value = String(DEFAULT_DEDUCTIBLE_LEFT);
setTerms({}, []);
showTerms();
