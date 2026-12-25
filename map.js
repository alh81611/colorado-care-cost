// The map: an SVG drawn from local files, with one button per place on top. It makes no requests.
// In: places with estimates (setPlaces), a selection (select) and a starting point (setStart). Out: onSelect(id).
import { cluster, costLabel, lowestCost, overlap, pathData, placeFacts, project, startLabelBox } from './map-model.js?v=018d9390c6';
import { el } from './page.js?v=018d9390c6';

const SVG = 'http://www.w3.org/2000/svg';
const MAX_K = 125; // pixels per km, about 8 m a pixel; the base map has no more detail than that
const KM_PER_MILE = 1.609344;
const PAN = 80;
const CONTROLS = { w: 60, h: 164 }; // the zoom buttons' corner, bottom right; see .map-controls

function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

/** "$550 · Low" is read out as "$550, evidence low". */
const spoken = (g) => g.lines.join(', ').replace(/ · (\w+)/, (_, r) => `, evidence ${r.toLowerCase()}`);
const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

/**
 * Put a map in host. basemap is data/map/basemap.json.
 * onSelect(id) runs when someone picks a place on the map. onShowInList(id) runs when they ask to see it in the list.
 */
export function createMap(host, { basemap, onSelect, onShowInList }) {
  const [west, south, east, north] = basemap.bounds;
  const [min, max] = [project({ lat: north, lon: west }), project({ lat: south, lon: east })];
  const towns = basemap.places.map(([name, lat, lon, people]) => ({ name, people, ...project({ lat, lon }) })); // biggest first
  let places = [];
  let groups = [];
  let start = null;
  let selected = null;
  let view = { x: 0, y: 0, k: 1 };
  let moved = false; // once someone moves the map, a resize no longer re-centers it
  let frame = 0;

  const layer = (key, name) => svg('path', { class: name, d: basemap[key].map((l) => pathData(l, basemap.scale)).join('') });
  const world = svg('g', {}, layer('towns', 'map-town'), layer('counties', 'map-county'), layer('roads', 'map-road'), layer('highways', 'map-highway'));
  const names = svg('g', { class: 'map-names' });
  const startLine = svg('path', { class: 'map-start-line' });
  const startPoint = svg('path', { class: 'map-start-point', d: 'M0-8 8 0 0 8-8 0Z' });
  const drawing = svg('svg', { 'aria-hidden': 'true', focusable: 'false' }, world, names, startLine, startPoint);
  const markers = el('div', { className: 'map-markers' });
  const startLabel = el('div', { className: 'map-start', hidden: true });
  const scaleBar = el('div', { className: 'map-scale' });
  scaleBar.setAttribute('aria-hidden', 'true');
  const viewport = el('div', { className: 'map-view', tabIndex: 0 }, drawing, startLabel, markers, scaleBar); // markers come later, so a price is always on top
  viewport.setAttribute('role', 'group');
  const button = (text, label, run) => {
    const b = el('button', { type: 'button', textContent: text, onclick: run });
    b.setAttribute('aria-label', label);
    return b;
  };
  const controls = el('div', { className: 'map-controls' },
    button('+', 'Zoom in', () => zoomBy(1.6)), button('−', 'Zoom out', () => zoomBy(1 / 1.6)),
    button('All', 'Show all places', () => { moved = false; fitAll(); }));
  const panel = el('div', { className: 'map-panel', hidden: true });
  panel.setAttribute('role', 'status');
  const root = el('div', { className: 'map' }, el('div', { className: 'map-frame' }, viewport, controls), panel);
  host.append(root);

  const size = () => ({ w: viewport.clientWidth, h: viewport.clientHeight });
  const minK = () => Math.min(size().w / (max.x - min.x), size().h / (max.y - min.y));
  const toScreen = (p) => ({ x: (p.x - view.x) * view.k + size().w / 2, y: (p.y - view.y) * view.k + size().h / 2 });

  function setView(next) {
    const k = clamp(next.k, minK(), MAX_K);
    const rescaled = k !== view.k;
    view = { x: clamp(next.x, min.x, max.x), y: clamp(next.y, min.y, max.y), k };
    if (rescaled) regroup();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  }

  /** Zoom, keeping the map point under (px, py) still. */
  function zoomBy(factor, px = size().w / 2, py = size().h / 2) {
    moved = true;
    const k = clamp(view.k * factor, minK(), MAX_K);
    const [dx, dy] = [px - size().w / 2, py - size().h / 2];
    setView({ x: view.x + dx / view.k - dx / k, y: view.y + dy / view.k - dy / k, k });
  }

  function panBy(dx, dy) {
    moved = true;
    setView({ ...view, x: view.x - dx / view.k, y: view.y - dy / view.k });
  }

  function fit(points) {
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const { w, h } = size();
    // Room for half a marker at each side, a whole one at the top, and the zoom buttons. A single point has no extent, so MAX_K / 8 caps the zoom.
    const k = Math.min((w - 110 - CONTROLS.w) / (x1 - x0), (h - 110) / (y1 - y0), points.length > 1 ? MAX_K : MAX_K / 8);
    setView({ x: (x0 + x1) / 2 + CONTROLS.w / 2 / k, y: (y0 + y1) / 2 - 18 / k, k });
  }

  const fitAll = () => { if (places.length) fit(start ? [...places, start] : places); };
  const groupOf = (id) => groups.find((g) => g.members.some((m) => m.id === id));

  function regroup() {
    const focused = groups.find((g) => g.button === document.activeElement)?.members[0].id;
    groups = cluster(places, view.k);
    markers.replaceChildren(...groups.map((g) => {
      const [first, ...rest] = g.lines;
      g.button = el('button', { type: 'button', onclick: () => press(g) }, el('strong', { textContent: first }),
        ...rest.map((t) => el('span', { textContent: t })));
      g.button.style.width = `${g.w}px`;
      g.button.style.height = `${g.h}px`;
      const one = g.members.length === 1;
      const best = lowestCost(g.members.map((m) => m.estimate));
      g.button.className = [one ? 'map-place' : 'map-group', best ? 'full' : 'partial', best?.evidence.rating === 'low' && 'low'].filter(Boolean).join(' ');
      g.button.setAttribute('aria-label', one ? `${spoken(g)}: ${g.members[0].name}` : `${spoken(g).replace('incomplete', 'with no full estimate')}. Zoom in or list them.`);
      return g.button;
    }));
    markSelected();
    if (focused) groupOf(focused).button.focus({ preventScroll: true });
  }

  function markSelected() {
    for (const g of groups) {
      const on = g.members.some((m) => m.id === selected);
      g.button.classList.toggle('selected', on);
      if (g.members.length === 1) g.button.setAttribute('aria-pressed', String(on));
    }
  }

  function render() {
    const { w, h } = size();
    if (!w || !h) return; // hidden; the resize observer draws it once it shows
    drawing.setAttribute('viewBox', `0 0 ${w} ${h}`);
    world.setAttribute('transform', `translate(${w / 2 - view.x * view.k} ${h / 2 - view.y * view.k}) scale(${view.k})`);
    const taken = [{ left: w - CONTROLS.w, right: w, top: h - CONTROLS.h, bottom: h }, { left: 0, right: 130, top: h - 30, bottom: h }];
    for (const g of groups) {
      const p = toScreen(g);
      const left = p.x - g.w / 2;
      const top = p.y - (g.y * view.k - g.box.top);
      g.button.style.transform = `translate(${left}px, ${top}px)`;
      const inside = left < w && left + g.w > 0 && top < h && top + g.h > 0;
      // Off-screen places leave the tab order; a focused one stays so focus isn't lost.
      g.button.hidden = !inside && g.button !== document.activeElement;
      if (inside) taken.push({ left, right: left + g.w, top, bottom: top + g.h + 8 });
    }
    const from = start && toScreen(start);
    const startShown = Boolean(from) && from.x > 0 && from.x < w && from.y > 0 && from.y < h;
    startLabel.hidden = !startShown;
    startPoint.setAttribute('visibility', startShown ? 'visible' : 'hidden');
    startLine.setAttribute('d', '');
    if (startShown) {
      startPoint.setAttribute('transform', `translate(${from.x} ${from.y})`);
      const b = startLabelBox(from, { w: startLabel.offsetWidth, h: startLabel.offsetHeight }, taken, { w, h });
      startLabel.hidden = !b; // with no clear spot only the point shows; the note above the map still names the start
      if (b) {
        startLabel.style.transform = `translate(${b.left}px, ${b.top}px)`;
        startLine.setAttribute('d', `M${from.x} ${from.y}L${clamp(from.x, b.left, b.right)} ${clamp(from.y, b.top, b.bottom)}`);
        taken.push(b);
      }
      taken.push({ left: from.x - 10, right: from.x + 10, top: from.y - 10, bottom: from.y + 10 });
    }
    const shown = [];
    for (const t of towns) {
      const p = toScreen(t);
      // A bigger town's name moves aside for a marker; a small one is left out.
      const spot = (t.people > 5000 ? [0, 20, -20, 40, -40] : [0]).find((dy) => {
        const b = { left: p.x - t.name.length * 3.4, right: p.x + t.name.length * 3.4, top: p.y + dy - 8, bottom: p.y + dy + 8 };
        if (b.left < 0 || b.right > w || b.top < 0 || b.bottom > h || taken.some((o) => overlap(o, b))) return false;
        taken.push(b);
        return true;
      });
      if (spot === undefined) continue;
      const text = svg('text', { x: p.x, y: p.y + spot + 4 });
      text.textContent = t.name;
      shown.push(text);
      if (shown.length === 30) break;
    }
    names.replaceChildren(...shown);
    const widest = 110 / view.k / KM_PER_MILE;
    const length = [100, 50, 20, 10, 5, 2, 1, 0.5, 0.25].find((m) => m <= widest);
    scaleBar.textContent = `${length} ${length === 1 ? 'mile' : 'miles'}`;
    scaleBar.style.width = `${length * KM_PER_MILE * view.k}px`;
  }

  /** The least zoom, from the current one up, at which test(groups) holds; null if none does. */
  function zoomUntil(test) {
    for (let k = view.k; ; k = Math.min(k * 1.25, MAX_K)) {
      if (test(cluster(places, k))) return k;
      if (k >= MAX_K) return null;
    }
  }

  function press(g) {
    if (g.members.length === 1) {
      select(g.members[0].id);
      onSelect(g.members[0].id);
      return;
    }
    const ids = new Set(g.members.map((m) => m.id));
    const k = zoomUntil((all) => all.filter((c) => c.members.some((m) => ids.has(m.id))).length > 1);
    if (k === null) {
      listPlaces(g.members);
      return;
    }
    moved = true;
    setView({ x: g.x, y: g.y, k });
    groupOf(g.members[0].id).button.focus({ preventScroll: true });
  }

  /** For places too close to separate, such as two in one building. */
  function listPlaces(members) {
    panel.hidden = false;
    panel.classList.remove('map-one');
    panel.replaceChildren(el('h3', { textContent: `${members.length} places close together` }),
      el('ul', { className: 'map-together' }, ...members.map((m) => {
        const cost = costLabel(m.estimate);
        return el('li', {}, el('button', { type: 'button', onclick: () => { select(m.id); onSelect(m.id); } },
          `${m.name}: ${[cost.amount, cost.detail].filter(Boolean).join(', ')}`));
      })));
  }

  function showPanel() {
    const place = places.find((p) => p.id === selected);
    panel.hidden = !place;
    panel.classList.toggle('map-one', Boolean(place)); // hidden beside the list, which shows the same facts
    if (!place) {
      panel.replaceChildren();
      return;
    }
    panel.replaceChildren(el('h3', { textContent: place.name }), el('p', { className: 'map-address', textContent: place.address }),
      el('dl', {}, ...placeFacts(place, start).map(([name, value]) => el('div', {}, el('dt', { textContent: name }), el('dd', { textContent: value })))),
      el('button', { type: 'button', className: 'map-to-list', textContent: 'See this place in the list', onclick: () => onShowInList(place.id) }));
  }

  /** Select a place and make sure its marker is on screen, or clear the selection with null. Does not call onSelect. */
  function select(id) {
    const place = places.find((p) => p.id === id);
    if (id !== null && !place) throw new Error(`unknown place ${id}`);
    selected = id;
    if (place) {
      const alone = zoomUntil((all) => all.some((c) => c.members.length === 1 && c.members[0].id === id));
      const k = alone ?? MAX_K; // places in one building never separate, so show their shared marker
      const p = toScreen(place);
      const { w, h } = size();
      if (k !== view.k || p.x < 70 || p.x > w - 70 || p.y < 60 || p.y > h - 20) {
        moved = true;
        setView({ x: place.x, y: place.y, k });
      }
    }
    markSelected();
    showPanel();
  }

  // Mouse: drag to move. Touch: one finger scrolls the page as usual, two fingers move and zoom the map.
  let drag = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.button !== 0 || e.target.closest('button')) return;
    drag = { x: e.clientX, y: e.clientY };
    viewport.setPointerCapture(e.pointerId);
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!drag) return;
    panBy(e.clientX - drag.x, e.clientY - drag.y);
    drag = { x: e.clientX, y: e.clientY };
  });
  for (const type of ['pointerup', 'pointercancel']) viewport.addEventListener(type, () => { drag = null; });

  let pinch = null;
  const fingers = (e) => {
    const r = viewport.getBoundingClientRect();
    const [a, b] = e.touches;
    return { x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
  };
  viewport.addEventListener('touchstart', (e) => { pinch = e.touches.length === 2 ? fingers(e) : null; }, { passive: true });
  viewport.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const now = fingers(e);
    panBy(now.x - pinch.x, now.y - pinch.y);
    zoomBy(now.d / pinch.d, now.x, now.y);
    pinch = now;
  }, { passive: false });
  viewport.addEventListener('touchend', () => { pinch = null; });

  viewport.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return; // plain scrolling moves the page
    e.preventDefault();
    const r = viewport.getBoundingClientRect();
    zoomBy(Math.exp(-clamp(e.deltaY, -50, 50) / 100), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  viewport.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    const r = viewport.getBoundingClientRect();
    zoomBy(2, e.clientX - r.left, e.clientY - r.top);
  });
  const KEYS = {
    ArrowLeft: () => panBy(PAN, 0), ArrowRight: () => panBy(-PAN, 0), ArrowUp: () => panBy(0, PAN), ArrowDown: () => panBy(0, -PAN),
    '+': () => zoomBy(1.6), '=': () => zoomBy(1.6), '-': () => zoomBy(1 / 1.6), 0: () => { moved = false; fitAll(); },
  };
  viewport.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !Object.hasOwn(KEYS, e.key)) return;
    e.preventDefault();
    KEYS[e.key]();
  });
  new ResizeObserver(() => { if (size().w) { if (moved) setView(view); else fitAll(); } }).observe(viewport);

  return {
    /** places: [{id, name, address, lat, lon, estimate}], in the order the list shows them. */
    setPlaces(next) {
      places = next.map((p) => ({ ...p, ...project(p) }));
      selected = null;
      moved = false;
      viewport.setAttribute('aria-label', `Map of ${places.length} places. Arrow keys move it, plus and minus zoom, 0 shows all places.`);
      regroup();
      fitAll();
      showPanel();
    },
    select,
    /** start: {label, lat, lon}, or null for none. */
    setStart(next) {
      start = next && { ...next, ...project(next) };
      startLabel.textContent = start ? `Start: ${start.label}` : '';
      moved = false;
      fitAll();
      showPanel();
    },
    /** Move keyboard focus to the marker that shows a place. */
    focusPlace(id) { groupOf(id).button.focus(); },
  };
}
