// Every word and rounded amount for an estimate, shared by the list and the map. No page access, so Node can test it.
// Rounding is for showing only: sort, compare and check bills with the engine's own numbers.
import { RIDE_MILES, range } from './form.js';

const STEP = 10;
const WIDE = 100; // show both ends from this difference up; a judgment call
const exact = (n) => range({ low: n, high: n });
const up = (n) => Math.ceil(Math.round(n * 100) / (STEP * 100)) * STEP;
const down = (n) => Math.floor(Math.round(n * 100) / (STEP * 100)) * STEP;

/** What the care is called after "this place". */
const DOES = { MRI: 'does this scan', CT: 'does this scan', XRAY: 'does this X-ray', VISIT: 'offers this kind of visit',
  URGENT: 'offers urgent care', THERAPY: 'offers physical therapy', EQUIPMENT: 'sells this item', AMBULANCE: 'runs this kind of ambulance' };
const THING = { MRI: 'this scan', CT: 'this scan', XRAY: 'this X-ray', VISIT: 'this kind of visit', URGENT: 'urgent care',
  THERAPY: 'physical therapy', EQUIPMENT: 'this item', AMBULANCE: 'this kind of ambulance' };
const BILL = { facility: 'facility', read: 'radiologist', global: 'scan', technical: 'scan', visit: 'visit', therapy: 'therapy', equipment: 'item', ride: 'ride', mileage: 'mileage' };

const known = (table, key, name) => {
  if (!Object.hasOwn(table, key)) throw new Error(`no words for ${name} ${JSON.stringify(key)}`);
  return table[key];
};

/** The cost as shown: {text: "About $550", short: "$550"}. Only for a full estimate. Never above what is left of the out-of-pocket max. */
export function costText(e) {
  const { low, high } = e.memberCost;
  if (e.planSetsAmount) return { text: exact(high), short: exact(high) };
  const top = exact(Math.min(up(high), e.oopLeft));
  if (high - low < WIDE) return { text: `About ${top}`, short: top };
  const both = `${exact(down(low))} to ${top}`;
  return { text: both, short: both };
}

/** The least a place could cost when a bill has no price, or null. A floor of $0 would read as free. */
export const floorText = (e) => (e.atLeast >= 1 ? `At least ${exact(Math.floor(e.atLeast))}` : null);

/** Why the cost isn't one number, or null if the plan sets it or the difference is too small to matter. */
export function rangeText(e) {
  if (!e.memberCost) return null;
  if (e.planSetsAmount) return "Your plan sets this amount, so the price doesn't change it.";
  const varies = e.bills.filter((b) => b.low !== b.high);
  const causes = [
    varies.some((b) => b.bill !== 'read' && b.source === 'hospital file') && 'which plan you have',
    varies.some((b) => b.bill !== 'read' && b.source === 'insurer file') && 'which of its listed prices applies',
    e.bills.some((b) => b.basis === 'same price for every therapy code') && 'whether the price is per visit or per 15 minutes',
    varies.some((b) => b.bill === 'read') && 'the radiologist',
  ].filter(Boolean).join(' and ');
  const { low, high } = e.memberCost;
  const less = Math.round((high - low) / STEP) * STEP;
  if (high - low >= WIDE) return `The amount depends on ${causes}.`;
  return less ? `It could be about ${exact(less)} less, depending on ${causes}.` : null;
}

/** "High", "Medium" or "Low". Only for a full estimate. */
export const ratingWord = (e) => known({ high: 'High', medium: 'Medium', low: 'Low' }, e.evidence.rating, 'rating');
export const ratingText = (e) => `Evidence: ${ratingWord(e).toLowerCase()}`;

/** One reason in words. */
export function reasonText(e, reason) {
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
    dailyRateMri: () => 'The insurer lists a daily rate, taken here as the price of one scan.',
    fewRadiologists: () => 'The radiologist price comes from fewer than 5 providers.',
    severalPrices: () => 'The insurer lists more than one price for this place.',
    sourcesMixed: () => "The hospital's file lists several prices for this insurer. At least one is close to this price.",
    oneSource: () => 'The price comes from one source.',
  };
  return known(words, reason.key, 'reason')();
}

/** The first reason in a few words for a row in the list, or null if the details are enough. reasonText() has the full sentence. */
export function rowReason(e) {
  const { rating, reasons } = e.evidence;
  if (rating === 'not offered') return null; // the amount already says so
  if (rating === 'low') {
    const network = 'may not be in your network';
    const first = known({ notConfirmed: "couldn't confirm they offer this", dailyRate: 'daily rate, may not cover everything', severalPlans: 'price covers several plans',
      networkUnknown: network, notChoicePlus: 'price covers several plans', billUnclear: 'unclear whose bill the price is for',
      flatTherapy: 'unclear if per visit or per 15 minutes', defaultFee: 'may be a default fee', sourcesDiffer: 'two sources disagree',
      oldFile: `price file is ${reasons[0].days} days old` }, reasons[0].key, 'low reason');
    // The network warning always shows beside the price, even when another reason comes first.
    return first !== network && reasons.some((r) => r.key === 'networkUnknown') ? `${first} · ${network}` : first;
  }
  return reasons.some((r) => ['notChecked', 'notConfirmed'].includes(r.key)) ? 'call to confirm they offer this' : null;
}

/** What to ask about the first reason, and whom. null for high, where the price file leaves nothing to ask. code: the menu's code. */
export function question(e, code) {
  const { rating, reasons } = e.evidence;
  if (rating === 'high') return null;
  const therapy = e.care === 'THERAPY';
  const codes = therapy ? 'codes 97161 and 97110' : e.care === 'AMBULANCE' ? `codes ${code} and ${RIDE_MILES[code]}` : `code ${code}`;
  const what = { MRI: () => `this MRI, ${codes}`, CT: () => `this CT scan, ${codes}`, XRAY: () => `this X-ray, ${codes}`, VISIT: () => `visits under ${codes}`,
    URGENT: () => `urgent care visits under ${codes}`, THERAPY: () => `physical therapy, ${codes}`, EQUIPMENT: () => `this item, ${codes}`,
    AMBULANCE: () => `this kind of ride, ${codes}` };
  const here = e.site.kind === 'hospital' ? 'this hospital' : 'this place';
  const offers = { who: 'the place', text: `Do you offer ${known(what, e.care, 'care')()}?` };
  const allowed = { who: 'your insurer', text: `What is the allowed amount for ${codes} at ${here} on my plan?` };
  const perWhat = { who: 'your insurer', text: `For ${codes} at ${here}, is your rate ${therapy ? 'per visit or per 15 minutes' : 'for everything or per day'}?` };
  const included = { who: 'the place', text: "Is the radiologist's bill included in that price?" };
  const bills = { who: 'the place', text: `Which separate bills will I get for ${codes}?` };
  const general = e.bills.some((b) => b.bill === 'read') ? included : bills;
  const asks = { notOffered: offers, notConfirmed: offers, notChecked: offers, noPrice: allowed, dailyRate: perWhat, flatTherapy: perWhat,
    networkUnknown: { who: 'your insurer', text: `Is ${here} in my network, and what is the allowed amount for ${codes} there on my plan?` },
    notChoicePlus: allowed, billUnclear: allowed, severalPlans: allowed, defaultFee: allowed, sourcesDiffer: allowed, oldFile: allowed, severalPrices: allowed, sourcesMixed: allowed,
    sourcesAgree: general, dailyRateMri: general, fewRadiologists: general, oneSource: general };
  return known(asks, reasons[0].key, 'question');
}

