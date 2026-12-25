// Map logic with no page access, so Node can test it. Costs come ready-made from engine/cost.js; nothing is recalculated.
import { range } from './form.js?v=018d9390c6';
import { cashText, costText, floorText, ratingWord, reasonText } from './wording.js?v=018d9390c6';

const KM_PER_DEGREE = 111.32;
const MID_LAT = 39.9; // the map is small enough to draw flat around one latitude
const COS = Math.cos(MID_LAT * Math.PI / 180);

/** Latitude and longitude -> flat map position in km, y pointing down. */
export const project = ({ lat, lon }) => ({ x: (lon + 106) * COS * KM_PER_DEGREE, y: (MID_LAT - lat) * KM_PER_DEGREE });

/** One base-map line ([x, y, dx, dy, ...] in 1/scale degrees) -> SVG path data in km. */
export function pathData(steps, scale) {
  let [lon, lat, d] = [0, 0, ''];
  for (let i = 0; i < steps.length; i += 2) {
    lon += steps[i];
    lat += steps[i + 1];
    const p = project({ lat: lat / scale, lon: lon / scale });
    d += `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
  }
  return d;
}

/** Straight-line miles between two points (haversine). */
export function miles(a, b) {
  const rad = (deg) => deg * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}

/** "About 7 miles", in a straight line. */
export function distanceText(start, place) {
  const d = miles(start, place);
  return d < 1 ? 'Less than 1 mile' : `About ${Math.round(d)} ${Math.round(d) === 1 ? 'mile' : 'miles'}`;
}

/** The words for one estimate: amount is the pin's first line. A missing price is always words, never $0. */
export function costLabel(e) {
  if (e.memberCost) return { full: true, amount: `${costText(e).short} · ${ratingWord(e)}`, detail: cashText(e).short };
  return { full: false, amount: 'No full estimate', detail: floorText(e) };
}

/** The lowest-cost full estimate, by the high end the page shows, or null. */
export const lowestCost = (estimates) => estimates.filter((e) => e.memberCost)
  .reduce((best, e) => (best && best.memberCost.high <= e.memberCost.high ? best : e), null);

/** The words for places drawn as one marker. Short, so fewer markers collide; "incomplete" means no full estimate. */
export function groupLabel(estimates) {
  const without = estimates.filter((e) => !e.memberCost).length;
  const best = lowestCost(estimates);
  const lines = [`${estimates.length} places`];
  if (best) lines.push(`from ${costLabel(best).amount}`);
  if (without) lines.push(best ? `${without} incomplete` : 'No full estimate');
  return lines;
}

/** Label and value pairs for the selected place. */
export function placeFacts(place, start) {
  const e = place.estimate;
  const facts = [['With your insurance', e.memberCost ? costText(e).text : ['No full estimate', floorText(e)].filter(Boolean).join('. ')]];
  if (e.memberCost) facts.push(['Evidence', `${ratingWord(e)}. ${reasonText(e, e.evidence.reasons[0])}`]);
  else facts.push(['Why', reasonText(e, e.evidence.reasons[0])]);
  const network = e.evidence.reasons.slice(1).find((r) => r.key === 'networkUnknown');
  if (network) facts.push(['Network', reasonText(e, network)]);
  if (e.cash.status === 'priced') {
    const cheaper = cashText(e).cheaper ? ' It may be cheaper than your insured price.' : '';
    facts.push(['Cash price, without insurance', `${range(e.cash)} (${e.cash.covers}).${cheaper} Cash usually doesn't count toward your deductible.`]);
  }
  else facts.push(['Cash price, without insurance', e.cash.reason]);
  if (start) facts.push(['Distance', `${distanceText(start, place)} from the center of ${start.label}, in a straight line`]);
  return facts;
}

/**
 * Join engine results to coordinates ({places, notOnMap}, one area's file from build_site.js). -> {places, missing}
 * missing holds the estimates whose address could not be located. Throws if a place is in neither list, or if its address
 * changed since it was looked up.
 */
export function placesForMap(estimates, sites, coordinates) {
  const byId = new Map(sites.map((s) => [s.id, s]));
  const [places, missing] = [[], []];
  for (const estimate of estimates) {
    const { id, name } = estimate.site;
    const s = byId.get(id);
    const address = `${s.address}, ${s.city}, CO ${s.zip}`;
    const at = coordinates.places[id];
    const known = at ?? coordinates.notOnMap[id];
    if (!known) throw new Error(`no coordinates for ${id} (${name}); run scripts/89_geocode.py`);
    if (known.address !== address) throw new Error(`${id} was located at "${known.address}" but is now at "${address}"; run scripts/89_geocode.py`);
    if (at) places.push({ id, name, lat: at.lat, lon: at.lon, estimate });
    else missing.push(estimate);
  }
  return { places, missing };
}

/** Look up a typed town or ZIP on this device. -> {start}, or {message} saying what to try instead. */
export function findStart(basemap, text) {
  const query = text.trim().toLowerCase().replace(/,?\s+(co|colorado)$/, '');
  if (/^\d+$/.test(query)) {
    const zip = basemap.zips.find(([z]) => z === query);
    return zip ? { start: { label: zip[0], lat: zip[1], lon: zip[2] } }
      : { message: `We don't have ZIP ${query}. PO box ZIPs and places outside this map aren't included. Try a town.` };
  }
  const named = (q) => basemap.places.find(([name]) => name.toLowerCase() === q);
  const hit = named(query) ?? named(query.replace(/ city$/, '')); // the Census calls Central City "Central"
  if (hit) return { start: { label: hit[0], lat: hit[1], lon: hit[2] } };
  const same = basemap.places.map(([name]) => name).filter((name) => name.toLowerCase().startsWith(`${query} (`));
  return { message: same.length ? `More than one place has that name. Enter ${same.join(' or ')}.`
    : "We don't have that town. Check the spelling, or try a ZIP." };
}

/** Marker size in pixels. Text widths are estimates on the wide side, so markers never overlap. */
export function markerSize(lines) {
  return { w: Math.max(44, Math.max(...lines.map((t) => t.length)) * 6.8 + 16), h: 14 + lines.length * 17 };
}

const TAIL = 7; // the point under a single marker

function box(group, k) {
  const { w, h } = group;
  const [x, y] = [group.x * k, group.y * k];
  const top = group.members.length > 1 ? y - h / 2 : y - h - TAIL;
  return { left: x - w / 2, right: x + w / 2, top, bottom: top + h };
}

const GAP = 3;
export const overlap = (a, b) => a.left < b.right + GAP && b.left < a.right + GAP && a.top < b.bottom + GAP && b.top < a.bottom + GAP;

/**
 * Where the starting point's label goes: the nearest spot around the point that is on the map and covers nothing in taken.
 * point: {x, y}, label and view: {w, h}, taken: boxes, all in pixels. -> a box, or null if every spot near the point is covered.
 */
export function startLabelBox(point, label, taken, view) {
  const { x, y } = point;
  const { w, h } = label;
  const here = { left: x - 8, right: x + 8, top: y - 8, bottom: y + 8 };
  for (let d = 12; d <= 180; d += 8) {
    const spots = [[x - 8, y + d], [x - w + 8, y + d], [x + d, y - h / 2], [x - d - w, y - h / 2], [x - 8, y - d - h], [x - w + 8, y - d - h]];
    for (const spot of spots) {
      const left = Math.max(4, Math.min(spot[0], view.w - 4 - w)); // slide in from the map's edge
      const top = Math.max(4, Math.min(spot[1], view.h - 4 - h));
      const b = { left, right: left + w, top, bottom: top + h };
      if (![here, ...taken].some((t) => overlap(t, b))) return b;
    }
  }
  return null;
}

function group(members) {
  const lines = members.length > 1 ? groupLabel(members.map((m) => m.estimate))
    : Object.values(costLabel(members[0].estimate)).filter((v) => typeof v === 'string');
  const mean = (key) => members.reduce((t, m) => t + m[key], 0) / members.length;
  return { members, lines, x: mean('x'), y: mean('y'), ...markerSize(lines) };
}

/**
 * Merge markers that would overlap at k pixels per km, so each can be read and pressed.
 * points: [{id, x, y, estimate}], x and y in km. -> [{members, lines, x, y, w, h, box}]; each point is in exactly one group.
 */
export function cluster(points, k) {
  const done = [];
  const waiting = points.map((p) => group([p])).reverse();
  while (waiting.length) {
    const next = waiting.pop();
    next.box = box(next, k);
    const hit = done.findIndex((g) => overlap(g.box, next.box));
    if (hit === -1) done.push(next);
    else waiting.push(group([...done.splice(hit, 1)[0].members, ...next.members]));
  }
  return done;
}
