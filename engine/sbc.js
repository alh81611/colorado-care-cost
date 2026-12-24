// Rule-based reader for the standard federal Summary of Benefits and Coverage (SBC). No network or model calls.
// Input: pages of positioned text and ruling lines from pdf_text.js. Each field comes back as {status: 'read', value}
// or {status: 'unread', reason}. A cell must match a known wording in full; anything else is unread, never guessed.

const squash = (s) => s.replace(/\s+/g, ' ').trim();
const read = (value) => ({ status: 'read', value });
const unread = (reason) => ({ status: 'unread', reason });
const SAME_LINE = 0.4; // in text heights
const NEW_CELL_GAP = 0.8; // a wider gap on one line starts a new table cell (a word space is about 0.3)
const SAME_CELL_LINES = 1.4; // lines closer than this belong to the same cell
const HEADER_BAND = 2; // header cells of one table row may sit this many text heights apart (two-line headers)
const RULE_SPAN = 0.6; // a table border crosses at least this share of the value column

/** Join text pieces into segments: runs of text on one line within one table cell. */
function segments(items) {
  const lines = [];
  for (const it of items.filter((i) => !i.rule && i.str.trim()).sort((a, b) => b.y - a.y)) {
    const line = lines.at(-1);
    if (line && line.y - it.y < it.h * SAME_LINE) line.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  return lines.flatMap(({ y, items: row }) => {
    const out = [];
    for (const it of row.sort((a, b) => a.x - b.x)) {
      const last = out.at(-1);
      const gap = last ? it.x - last.x1 : Infinity;
      if (gap < it.h * NEW_CELL_GAP) {
        last.text += (gap > it.h * 0.15 ? ' ' : '') + it.str;
        last.x1 = it.x + it.w;
      } else {
        out.push({ text: it.str, x0: it.x, x1: it.x + it.w, y, h: it.h });
      }
    }
    return out.map((s) => ({ ...s, text: squash(s.text) }));
  });
}

/** Label text as one line: dashes made plain and words broken after a hyphen ("x- ray") joined again. */
const joinLabel = (s) => squash(s).replace(/[–—]/g, '-').replace(/- (?=\w)/g, '-');

/** The three header cells of a table on one page: label column, value column, the column after it. */
function header(segs, [labelHead, valueHead, nextHead]) {
  for (const h0 of segs.filter((s) => labelHead.test(s.text))) {
    const band = segs.filter((s) => Math.abs(s.y - h0.y) <= HEADER_BAND * h0.h);
    const h1 = band.find((s) => s.x0 > h0.x0 && valueHead.test(s.text));
    const h2 = h1 && band.find((s) => s.x0 > h1.x0 && nextHead.test(s.text));
    if (h2) return [h0, h1, h2];
  }
  return null;
}
const TIER = /^Tier \d/i;

/**
 * The value cell beside a row label. headers: regexes for the label column, the value column and the one after it.
 * labelStart finds the label's first line; labelFull must match the whole label. Returns {text} or {error}.
 * Rows are bounded by the table's drawn borders; without borders, by the midpoints between labels.
 */
function cell(pages, headers, labelStart, labelFull) {
  let tiered = false;
  let wording = false;
  for (const { segs, rules } of pages) {
    const heads = header(segs, headers);
    if (!heads) {
      const h0 = segs.find((s) => headers[0].test(s.text));
      if (h0 && segs.some((s) => TIER.test(s.text) && Math.abs(s.y - h0.y) <= HEADER_BAND * h0.h)) tiered = true;
      continue;
    }
    const top = Math.min(...heads.map((h) => h.y));
    const body = segs.filter((s) => s.y < top);
    // Headers may be centred, so take each column's left edge from where its body text starts.
    const edge = (i) => Math.min(...body.filter((s) => s.x0 > heads[i - 1].x1 && s.x0 < heads[i].x1).map((s) => s.x0)) - 1;
    const [valueLeft, nextLeft] = [edge(1), edge(2)];
    if (!(valueLeft < nextLeft && nextLeft < Infinity)) return { error: 'the table columns could not be told apart' };
    const left = body.filter((s) => s.x0 < valueLeft);
    let found = null;
    for (const label0 of left.filter((s) => labelStart.test(s.text))) {
      // Text left of the label column (the "Common Medical Event" names) is told apart by the label's own left edge.
      const labels = left.filter((s) => s.x0 > label0.x0 - label0.h);
      const first = labels.indexOf(label0);
      let last = first;
      let text = label0.text;
      while (!labelFull.test(joinLabel(text)) && last + 1 < labels.length && text.length < 80) {
        last += 1;
        text += ` ${labels[last].text}`;
      }
      if (labelFull.test(joinLabel(text))) { found = { labels, first, last }; break; }
    }
    if (!found) {
      if (left.some((s) => labelStart.test(s.text))) wording = true; // may still be found in full on a later page
      continue;
    }
    const { labels, first, last } = found;
    const column = body.filter((s) => s.x0 >= valueLeft && s.x0 < nextLeft);
    const [yLabelTop, yLabelBottom] = [labels[first].y, labels[last].y];
    const borders = rules.filter((r) => r.y < top && r.x <= valueLeft && r.x + r.w >= valueLeft + RULE_SPAN * (nextLeft - valueLeft));
    const above = borders.filter((r) => r.y > yLabelTop).map((r) => r.y);
    const below = borders.filter((r) => r.y < yLabelBottom).map((r) => r.y);
    let mine;
    if (above.length && below.length) {
      if (borders.some((r) => r.y <= yLabelTop && r.y >= yLabelBottom)) return { error: 'the row label crosses a table border' };
      const [yTop, yBottom] = [Math.min(...above), Math.max(...below)];
      const inRow = (s) => s.y < yTop && s.y > yBottom;
      if (labels.some((s, i) => inRow(s) !== (i >= first && i <= last))) {
        return { error: 'the row borders do not match the row label' };
      }
      mine = column.filter(inRow);
    } else {
      const yTop = first > 0 ? (labels[first - 1].y + yLabelTop) / 2 : top;
      const yBottom = last + 1 < labels.length ? (yLabelBottom + labels[last + 1].y) / 2 : -Infinity;
      mine = column.filter((s) => s.y < yTop && s.y > yBottom);
      const touching = column.some((s) => !mine.includes(s) && mine.some((m) => Math.abs(m.y - s.y) < SAME_CELL_LINES * m.h));
      if (mine.length && touching) return { error: 'the cell could not be separated from the row next to it' };
    }
    if (!mine.length) return { error: 'the cell is empty' };
    return { text: squash(mine.map((s) => s.text).join(' ')) };
  }
  if (wording) return { error: 'the row label has unexpected wording' };
  return { error: tiered ? 'the plan has more than one network tier' : 'this row was not found' };
}

const amount = (s) => Number(s.replaceAll(',', ''));
const NUM = String.raw`\$(\d[\d,]*(?:\.\d\d)?)`;
const WHO = '(?:individual|person|member|participant|single|self[- ]only)';
const AMOUNT_THEN_WHO = new RegExp(String.raw`${NUM}\s*(?:/|per|for an?|for)?\s*${WHO}`, 'g');
const WHO_THEN_AMOUNT = new RegExp(String.raw`${WHO}\s*[:/-]?\s*${NUM}`, 'g');
const IN_NETWORK_LABEL = /(?:for )?(?:in-network|participating|network)\b/;

/** In-network individual amount from a page-1 answer such as "$500 / individual or $1,000 / family". */
function individualAmount({ text, error }) {
  if (error) return unread(error);
  let inNetwork = text.toLowerCase().replace(/[–—]/g, '-')
    .split(/(?:for )?(?:out-of-network|non-network|non-participating)/)[0].trim();
  // A network label after the amounts ("$500 person / $1,000 family In-network ...") ends the in-network part.
  const label = inNetwork.search(IN_NETWORK_LABEL);
  if (label > 0 && /\$\d/.test(inNetwork.slice(0, label))) inNetwork = inNetwork.slice(0, label).trim();
  if (/\btier|preferred/.test(inNetwork)) return unread('the plan has more than one network tier');
  if (/^\$0\.?$/.test(inNetwork)) return read(0);
  let found = [...inNetwork.matchAll(AMOUNT_THEN_WHO)];
  if (!found.length) found = [...inNetwork.matchAll(WHO_THEN_AMOUNT)];
  const values = [...new Set(found.map((m) => amount(m[1])))];
  if (values.length > 1) return unread('more than one individual amount is listed');
  return values.length ? read(values[0]) : unread('no individual amount was recognised');
}

const UNIT = '(?:office visit|visit|test|scan|procedure|service|image|item|transport|trip)';
const PER = String.raw` ?(?:/|per) ?${UNIT}`;
const CO = 'co-?pay(?:ment)?';
// "$30 copay", "$30 copay/visit", "$30/visit copay", or a bare amount with its unit: "$30 / visit".
const COPAY = String.raw`\$(?<copay>\d[\d,]*(?:\.\d\d)?)(?: ${CO}(?:${PER})?|(?:${PER}) ${CO}|${PER})`;
const COINS = String.raw`(?<coins>\d{1,3})% co-?insurance(?:${PER})?`;
const DED = String.raw`(?:[;,.]? ?\(?(?<ded>(?:the )?(?:plan )?deductible (?:does not|doesn['’]t) apply|(?:the )?deductible waived|not subject to (?:the )?deductible|(?:after|subject to) (?:the )?(?:plan )?deductible)\)?)?\.?`;
const COST_WORDINGS = [
  new RegExp(`^${COPAY} ?(?:,? ?(?:and|plus|then)|\\+|&) ?${COINS}${DED}$`, 'i'),
  new RegExp(`^${COPAY}${DED}$`, 'i'),
  new RegExp(`^${COINS}${DED}$`, 'i'),
  new RegExp(`^(?<free>no charge)${DED}$`, 'i'),
];

/**
 * {copay, coinsurance, deductibleApplies} from one in-network cell of the cost chart. what names the care in reasons.
 * chart: {afterDeductible: the form's note above the chart, before: page 1's list of care covered before the
 * deductible (null when unread)}; mentions matches this care in that list.
 */
function costFields({ text, error }, chart, what, mentions) {
  const all = (f) => ({ copay: f, coinsurance: f, deductibleApplies: f });
  if (error) return all(unread(error));
  if (/^not covered\.?$/i.test(text)) return all(unread(`the plan says ${what} is not covered`));
  const match = COST_WORDINGS.map((re) => text.match(re)).find(Boolean);
  if (!match) return all(unread(`the ${what} cost is worded in a way this reader does not know`));
  const { copay, coins, free, ded } = match.groups;
  if (coins && Number(coins) > 100) return all(unread('the coinsurance is above 100%'));
  let applies = unread('the form does not say whether the deductible comes first');
  if (ded) applies = read(!/not|n['’]t|waived/i.test(ded));
  else if (chart.afterDeductible) {
    // The standard note above the chart says costs are after the deductible "if a deductible applies"; page 1
    // lists the care for which it does not. Care named there is read as not applying (care named only after
    // "except" is not on the list). Otherwise, including when page 1 could not be read, the note is taken as
    // applying: a default the user chose, not something the cell says.
    const listed = chart.before === null ? '' : chart.before.replace(/\bexcept\b[^).;]*/gi, '');
    applies = read(!mentions.test(listed));
  }
  return {
    copay: read(copay ? amount(copay) : null), // null: the plan has no copay for this
    coinsurance: read(coins ? Number(coins) / 100 : free ? 0 : null), // null: no coinsurance
    deductibleApplies: applies,
  };
}

const QUESTIONS = [/^Important Questions/i, /^Answers/i, /^Why This Matters/i];
const CHART = [/^Services You\b/i, /^(?:In-?)?Network(?: Provider)?$|^(?:In-Network|Plan|Participating) Provider/i,
  /^(?:Out-of-|Non-)(?:Network|Plan|Participating)/i];
/** Rows of the cost chart: [first line of the label, whole label, name for messages, words for it in page 1's list]. */
const ROWS = {
  imaging: [/^Imaging/i, /^Imaging \(CT\/ ?PET scans, MRI['’]?s\)$/i, 'imaging', /imaging|\bMRI|\bCT\b|\bscan/i],
  primaryVisit: [/^Primary care visit/i, /^Primary care visit to treat an injury or illness$/i, 'primary care visit',
    /primary care|office visit|\bPCP\b/i],
  specialistVisit: [/^Specialist visit/i, /^Specialist visit$/i, 'specialist visit', /specialist|office visit/i],
  xray: [/^Diagnostic test/i, /^Diagnostic test \(x-ray, blood work\)$/i, 'X-ray', /x-?ray|diagnostic test/i],
  emergency: [/^Emergency\b/i, /^Emergency room care$/i, 'emergency room care', /emergency room|\bER\b/],
  ambulance: [/^Emergency\b/i, /^Emergency medical transportation$/i, 'emergency transport', /ambulance|transport/i],
  urgentCare: [/^Urgent care/i, /^Urgent care$/i, 'urgent care', /urgent/i],
  therapy: [/^Rehabilitation/i, /^Rehabilitation services$/i, 'physical therapy', /rehabilitat|therap/i],
  equipment: [/^Durable medical/i, /^Durable medical equipment$/i, 'equipment', /durable medical|\bDME\b/i],
};
const CHART_NOTE = /copayment and coinsurance costs shown in this chart are after your deductible has been met/i;

/** pages: [[{str, x, y, w, h} | {rule: true, x, y, w}]] with y growing upwards, as pdf_text.js returns them. Amounts are yearly totals, not what is left. */
export function readSbc(pages) {
  const parsed = pages.map((items) => ({ segs: segments(items), rules: items.filter((i) => i.rule) }));
  const everything = squash(parsed.flatMap((p) => p.segs).map((s) => s.text).join(' '));
  const before = cell(parsed, QUESTIONS, /^Are there services/i, /^Are there services covered before you meet your deductible\?$/i);
  const chart = { afterDeductible: CHART_NOTE.test(everything), before: before.error ? null : before.text };
  const care = Object.fromEntries(Object.entries(ROWS)
    .map(([k, [start, full, what, mentions]]) => [k, costFields(cell(parsed, CHART, start, full), chart, what, mentions)]));
  return {
    deductible: individualAmount(cell(parsed, QUESTIONS, /^What is the overall/i, /^What is the overall deductible\?$/i)),
    outOfPocketMax: individualAmount(
      cell(parsed, QUESTIONS, /^What is the out-of-|^What is the out–of–/i, /^What is the out-of-pocket limit for this plan\?$/i)),
    imagingCopay: care.imaging.copay, // these three are what the page reads today
    imagingCoinsurance: care.imaging.coinsurance,
    imagingDeductibleApplies: care.imaging.deductibleApplies,
    care,
  };
}
