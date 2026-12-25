// Small helpers shared by the page's scripts.

/** Build an element; text is always set as text, never as HTML. */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const files = new Map();

/** Add the build's version tag (the ?v= on this script's own address) to a data path, so cached data matches the page. */
export const versioned = (path, moduleUrl) => {
  const v = new URL(moduleUrl).searchParams.get('v');
  return v ? `${path}?v=${v}` : path;
};

/** Fetch a JSON file from this site once. A failed load is not kept, so the next call tries again. */
export function loadJson(path) {
  if (!files.has(path)) {
    const file = fetch(versioned(path, import.meta.url)).then((res) => {
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      return res.json();
    });
    file.catch(() => files.delete(path));
    files.set(path, file);
  }
  return files.get(path);
}
