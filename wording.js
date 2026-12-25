// Every word and rounded amount for an estimate, shared by the list and the map. No page access, so Node can test it.
// Rounding is for showing only: sort, compare and check bills with the engine's own numbers.
import { CARE, range } from './form.js?v=018d9390c6';

const STEP = 10;
const WIDE = 100; // show both ends from this difference up; a judgment call
const exact = (n) => range({ low: n, high: n });
const up = (n) => Math.ceil(Math.round(n * 100) / (STEP * 100)) * STEP;
const down = (n) => Math.floor(Math.round(n * 100) / (STEP * 100)) * STEP;

/** What the care is called after "this place". */
const DOES = { MRI: 'does this scan', CT: 'does this scan', XRAY: 'does this X-ray', VISIT: 'offers this kind of visit',
  URGENT: 'offers urgent care', THERAPY: 'offers physical therapy', EQUIPMENT: 'sells this item', AMBULANCE: 'runs this kind of ambulance', ER: 'has an emergency room' };
const THING = { MRI: 'this scan', CT: 'this scan', XRAY: 'this X-ray', VISIT: 'this kind of visit', URGENT: 'urgent care',
  THERAPY: 'physical therapy', EQUIPMENT: 'this item', AMBULANCE: 'this kind of ambulance', ER: 'emergency care' };
const BILL = { facility: 'facility', read: 'radiologist', global: 'scan', technical: 'scan', visit: 'visit', therapy: 'therapy', equipment: 'item', ride: 'ride', mileage: 'mileage', doctor: 'ER doctor' };
/** A bill's name where it starts a line on the page. */
const BILL_LABEL = { facility: 'Facility', read: 'Radiologist', global: 'Scan and radiologist together', technical: 'Scan',
  visit: 'Visit', therapy: 'Therapy', equipment: 'Item', ride: 'Ride, base rate', mileage: 'Miles', doctor: 'ER doctor' };
/** Bills from a provider you don't choose, priced as a range over many. */
const ROAMING = ['read', 'doctor'];

const known = (table, key, name) => {
  if (!Object.hasOwn(table, key)) throw new Error(`no words for ${name} ${JSON.stringify(key)}`);
  return table[key];
};

/** A range as shown, rounded out to $10: {text: "About $550", short: "$550"}, or both ends when they are far apart. cap: the most it can be. */
function amountText(low, high, cap = Infinity) {
  const top = exact(Math.min(up(high), cap));
  if (high - low < WIDE) return { text: `About ${top}`, short: top };
  const both = `${exact(down(low))} to ${top}`;
  return { text: both, short: both };
}

/** The cost as shown: {text: "About $550", short: "$550"}. Only for a full estimate. Never above what is left of the out-of-pocket max. */
export function costText(e) {
  if (e.planSetsAmount) return { text: exact(e.memberCost.high), short: exact(e.memberCost.high) };
  return amountText(e.memberCost.low, e.memberCost.high, e.oopLeft);
}

/**
 * The cash price beside the insured one: {text for the row, short for the map label or null, cheaper}. Only a cash price
 * for the whole bill goes on the map or is compared; cheaper means it is below the lowest insured share.
 */
export function cashText(e) {
  const { cash } = e;
  if (cash.status !== 'priced') {
    return { text: e.parts ? 'No cash total' : e.visits > 1 ? 'No cash total for several visits' : 'No cash price listed', short: null, cheaper: false };
  }
  if (typeof cash.whole !== 'boolean') throw new Error('a cash price must say whether it covers the whole bill');
  const amount = cash.low === cash.high ? exact(cash.low) : amountText(cash.low, cash.high).text;
  if (!cash.whole) return { text: `Cash: ${amount}, hospital bill only`, short: null, cheaper: false };
  return { text: `Cash: ${amount}`, short: `Cash ${amount}`, cheaper: Boolean(e.memberCost) && cash.high < e.memberCost.low };
}

/** The least a place could cost when a bill has no price, or null. A floor of $0 would read as free. */
export const floorText = (e) => (e.atLeast >= 1 ? `At least ${exact(Math.floor(e.atLeast))}` : null);

/** Why the cost isn't one number, or null if the plan sets it or the difference is too small to matter. */
export function rangeText(e) {
  if (!e.memberCost) return null;
  if (e.planSetsAmount) return "Your plan sets this amount, so the price doesn't change it.";
  if (e.status === 'typical') return 'The amount depends on which service comes, what your insurer pays it and how rural the area is.';
  const varies = e.bills.filter((b) => b.low !== b.high);
  const causes = [
    varies.some((b) => !ROAMING.includes(b.bill) && b.source === 'hospital file') && 'which plan you have',
    varies.some((b) => !ROAMING.includes(b.bill) && b.source === 'insurer file') && 'which of its listed prices applies',
    e.bills.some((b) => b.basis === 'same price for every therapy code') && 'whether the price is per visit or per 15 minutes',
    varies.some((b) => b.bill === 'read') && 'the radiologist',
    varies.some((b) => b.bill === 'doctor') && 'the ER doctor',
  ].filter(Boolean).join(' and ');
  const { low, high } = e.memberCost;
  const less = Math.round((high - low) / STEP) * STEP;
  if (high - low >= WIDE) return `The amount depends on ${causes}.`;
  return less ? `It could be about ${exact(less)} less, depending on ${causes}.` : null;
}

/** "High", "Medium" or "Low". Only for a full estimate. */
export const billLabel = (bill) => known(BILL_LABEL, bill, 'bill');
export const ratingWord = (e) => known({ high: 'High', medium: 'Medium', low: 'Low' }, e.evidence.rating, 'rating');
export const ratingText = (e) => `Evidence: ${ratingWord(e).toLowerCase()}`;

/** One reason in words. */
export function reasonText(e, reason) {
  if (reason.key === 'weakestPart') { // a trip: the reason of its weakest service, named
    const part = e.parts[reason.part];
    return `${known(CARE, part.care, 'care').name}: ${reasonText(part, part.evidence.reasons[0])}`;
  }
  const thing = known(THING, e.care, 'care');
  const does = known(DOES, e.care, 'care');
  const words = {
    oneClearPrice: () => "The insurer lists one price for the whole scan, and the place's website lists this kind of scan.",
    notOffered: () => `Its website doesn't list ${thing}. Call to check.`,
    notConfirmed: () => `We couldn't confirm this place ${does}.`,
    notChecked: () => `We haven't checked that this place ${does}.`,
    noPrice: () => `We have no price for the ${known(BILL, reason.bill, 'bill')} bill. ${reason.why}`,
    dailyRate: () => `The insurer lists a daily rate, which may not cover ${e.care === 'CT' ? 'the whole CT' : 'everything'}.`,
    severalPlans: () => "This price is from the hospital's own file. It covers several plans, and we can't tell which is yours.",
    networkUnknown: () => "This hospital may not be in your network. UnitedHealthcare's file doesn't list hospital prices, so it can't show that.",
    notChoicePlus: () => "This price is from the hospital's own file, over several UnitedHealthcare plans. It doesn't name Choice Plus, so your price may differ.",
    billUnclear: () => "The hospital's file doesn't say whose bill this is. We took it as the hospital's because it is far above what a radiologist is paid.",
    flatTherapy: () => 'The insurer lists one price for every kind of therapy here. It may be per visit or per 15 minutes.',
    defaultFee: () => 'The insurer lists the same fee for nearly every urgent care center, so it may not be what this one is paid.',
    sourcesDiffer: () => 'The insurer and the hospital list different prices.',
    oldFile: () => `This price comes from a file that is ${reason.days} days old.`,
    sourcesAgree: () => "The insurer's and the hospital's files list about the same price.",
    typicalCharge: () => `A typical charge for this kind of ride, not your area's ambulance service: ${known(TYPICAL, reason.kind, 'kind of ride')}`,
    dailyRateMri: () => 'The insurer lists a daily rate, taken here as the price of one scan.',
    fewRadiologists: () => 'The radiologist price comes from fewer than 5 providers.',
    fewDoctors: () => 'The ER doctor price comes from fewer than 5 doctors.',
    severalPrices: () => 'The insurer lists more than one price for this place.',
    sourcesMixed: () => "The hospital's file lists several prices for this insurer. At least one is close to this price.",
    oneSource: () => 'The price comes from one source.',
  };
  return known(words, reason.key, 'reason')();
}

/** Where a typical ambulance charge comes from, by kind of ride (engine/ambulance.js MULTIPLE). */
const TYPICAL = {
  ground: "1 to 3 times Medicare's 2026 Colorado rate. Employer plans paid 2 times Medicare on average in 2022, from about 1 to over 3 across states (Health Care Cost Institute).",
  air: "3.5 to 5.6 times Medicare's 2026 Colorado rate, what commercial plans paid on average for helicopter rides in 2016 and 2017 (USC-Brookings Schaeffer Initiative).",
};

/** The first reason in a few words for a row in the list, or null if the details are enough. reasonText() has the full sentence. */
export function rowReason(e) {
  const { rating, reasons } = e.evidence;
  if (reasons[0]?.key === 'weakestPart') {
    const part = e.parts[reasons[0].part];
    const words = rowReason(part);
    return words && `${known(CARE, part.care, 'care').name}: ${words}`;
  }
  if (rating === 'not offered') return null; // the amount already says so
  if (rating === 'low') {
    const network = 'may not be in your network';
    const first = known({ notConfirmed: "couldn't confirm they offer this", dailyRate: 'daily rate, may not cover everything', severalPlans: 'price covers several plans',
      networkUnknown: network, notChoicePlus: 'price covers several plans', billUnclear: 'unclear whose bill the price is for',
      flatTherapy: 'unclear if per visit or per 15 minutes', defaultFee: 'may be a default fee', sourcesDiffer: 'two sources disagree',
      oldFile: `price file is ${reasons[0].days} days old`, typicalCharge: 'typical charge, not your area\u2019s service' }, reasons[0].key, 'low reason');
    // The network warning always shows beside the price, even when another reason comes first.
    return first !== network && reasons.some((r) => r.key === 'networkUnknown') ? `${first} · ${network}` : first;
  }
  return reasons.some((r) => ['notChecked', 'notConfirmed'].includes(r.key)) ? 'call to confirm they offer this' : null;
}

/** What to ask about the first reason, and whom. null for high, where the price file leaves nothing to ask. code: the menu's code. */
export function question(e, code) {
  const { rating, reasons } = e.evidence;
  if (rating === 'high' || e.status === 'typical') return null; // you don't choose the ambulance, so there is no one to ask beforehand
  const therapy = e.care === 'THERAPY';
  const codes = therapy ? 'codes 97161 and 97110' : `code ${code}`;
  const what = { MRI: () => `this MRI, ${codes}`, CT: () => `this CT scan, ${codes}`, XRAY: () => `this X-ray, ${codes}`, VISIT: () => `visits under ${codes}`,
    URGENT: () => `urgent care visits under ${codes}`, THERAPY: () => `physical therapy, ${codes}`, EQUIPMENT: () => `this item, ${codes}` };
  const here = e.site.kind === 'hospital' ? 'this hospital' : 'this place';
  const offers = { who: 'the place', text: e.care === 'ER' ? 'Do you have an emergency room?' : `Do you offer ${known(what, e.care, 'care')()}?` };
  const allowed = { who: 'your insurer', text: `What is the allowed amount for ${codes} at ${here} on my plan?` };
  const perWhat = { who: 'your insurer', text: `For ${codes} at ${here}, is your rate ${therapy ? 'per visit or per 15 minutes' : 'for everything or per day'}?` };
  const included = { who: 'the place', text: "Is the radiologist's bill included in that price?" };
  const bills = { who: 'the place', text: `Which separate bills will I get for ${codes}?` };
  const general = e.bills.some((b) => b.bill === 'read') ? included : bills;
  const asks = { notOffered: offers, notConfirmed: offers, notChecked: offers, noPrice: allowed, dailyRate: perWhat, flatTherapy: perWhat,
    networkUnknown: { who: 'your insurer', text: `Is ${here} in my network, and what is the allowed amount for ${codes} there on my plan?` },
    notChoicePlus: allowed, billUnclear: allowed, severalPlans: allowed, defaultFee: allowed, sourcesDiffer: allowed, oldFile: allowed, severalPrices: allowed, sourcesMixed: allowed,
    sourcesAgree: general, dailyRateMri: general, fewRadiologists: general, fewDoctors: general, oneSource: general };
  return known(asks, reasons[0].key, 'question');
}


/** What a trip without a full total lacks, such as "No X-ray listed here", or null if it has every part. */
export function tripGaps(trip) {
  const gaps = trip.parts.map((p) => {
    const name = known(CARE, p.care, 'care').name;
    if (p.status === 'not listed') return `No ${name} listed here`;
    if (p.evidence.rating === 'not offered') return `${name} not offered`;
    return p.memberCost ? null : `No price for ${name}`;
  }).filter(Boolean);
  return gaps.length ? gaps.join(' · ') : null;
}
