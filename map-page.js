// Loads the map's files and puts the map on the results page. The list itself is in app.js.
import { createMap } from './map.js?v=018d9390c6';
import { el, loadJson } from './page.js?v=018d9390c6';

/** The base map and one area's coordinates. Loaded again after a failure, and kept after a success (see loadJson). */
export async function loadMapData(area) {
  const [basemap, coordinates] = await Promise.all([loadJson('map/basemap.json'), loadJson(`map/coordinates/${area}.json`)]);
  return { basemap, coordinates };
}

/**
 * Draw the map in host. places: [{id, name, address, lat, lon, estimate}] in list order. note says what the map leaves out.
 * onSelect(id) runs when a place is picked on the map, onShowInList(id) when someone asks for it in the list.
 * -> the map from createMap()
 */
export function addMap(host, { basemap, places, note, onSelect, onShowInList }) {
  const holder = el('div');
  host.replaceChildren(holder, ...[note, 'The word after a price describes the evidence, not the price. A dashed border means low.',
    'Markers are approximate. Map: US Census Bureau, Boulder County, © OpenStreetMap contributors.',
  ].filter(Boolean).map((text) => el('p', { className: 'map-note', textContent: text })));
  const map = createMap(holder, { basemap, onSelect, onShowInList });
  map.setPlaces(places);
  return map;
}
