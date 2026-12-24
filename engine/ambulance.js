// A typical ambulance charge in Colorado, not any one service's price: the insurers' files list almost no Colorado ambulance
// services (scripts/care_rules.py ON_PAGE), so the page shows Medicare's rate times what commercial plans are reported to pay.
//
// Medicare rates: CMS Ambulance Fee Schedule, CY 2026 public use file (https://www.cms.gov/files/zip/cy-2026-file.zip, saved
// in data/raw/cms/afs), rows for contractor 04112, locality 01, which is all of Colorado. Dollars, as the file lists them.
// "top" is the rural base rate in the lowest quartile of population density ("super rural"). Rural ground miles 1 to 17
// pay more than later miles. Rural helicopter rates are 50% higher than urban ones for the base and every mile.
//
// Multiples of Medicare:
// - Ground: 1 to 3. The Health Care Cost Institute found employer plans paid 2.0 times Medicare for a ground ride in 2022,
//   from close to 1 times in some states to over 3 in others, with no figure for Colorado ("Commercial prices for ground
//   ambulance are double Medicare rates", 2024-12-16).
// - Helicopter: 3.5 to 5.6. Commercial plans' average allowed amounts for helicopter rides in 2016 and 2017 were 3.5 times
//   Medicare for hospital, nonprofit and independent services and 5.6 times for private equity-owned and public ones
//   (Adler, Milhaupt, Ly and Trish, USC-Brookings Schaeffer Initiative, 2021-11-16).
// Low is the urban Medicare rate times the low multiple; high is the rural (top) rate times the high multiple.

export const RIDES = {
  A0429: { kind: 'ground', mileCode: 'A0425', base: { urban: 485.21, top: 600.69 } }, // basic life support, emergency
  A0427: { kind: 'ground', mileCode: 'A0425', base: { urban: 576.18, top: 713.32 } }, // advanced life support, emergency
  A0431: { kind: 'air', mileCode: 'A0436', base: { urban: 4633.38, top: 6950.08 } }, // helicopter
};
const MILE = { // urban, rural for miles 1 to 17, rural after
  A0425: { urban: 9.33, ruralFirst: 14.13, rural: 9.42 },
  A0436: { urban: 29.23, ruralFirst: 43.85, rural: 43.85 },
};
const FIRST_MILES = 17;
export const MULTIPLE = { ground: { low: 1, high: 3 }, air: { low: 3.5, high: 5.6 } };

const cents = (dollars) => Math.round(dollars * 100);

/**
 * ride: {code, miles}, miles a whole number of 1 or more. -> {code, miles, kind, medicare: {low, high}, multiple, allowed: {low, high}},
 * all in dollars. Throws on a code with no typical charge.
 */
export function typicalRide({ code, miles }) {
  if (!Object.hasOwn(RIDES, code)) throw new Error(`no typical charge for the ride ${code}`);
  if (!(Number.isInteger(miles) && miles > 0)) throw new Error(`a ride needs a whole number of miles, 1 or more, got ${JSON.stringify(miles)}`);
  const { kind, mileCode, base } = RIDES[code];
  const mile = MILE[mileCode];
  const first = Math.min(miles, FIRST_MILES);
  const medicare = {
    low: cents(base.urban) + cents(mile.urban) * miles,
    high: cents(base.top) + cents(mile.ruralFirst) * first + cents(mile.rural) * (miles - first),
  };
  const multiple = MULTIPLE[kind];
  return {
    code, miles, kind, multiple,
    medicare: { low: medicare.low / 100, high: medicare.high / 100 },
    allowed: { low: Math.round(medicare.low * multiple.low) / 100, high: Math.round(medicare.high * multiple.high) / 100 },
  };
}
