// Loaded first, as a plain script: if any of the page's scripts or stylesheets fails to load (a module import
// included), say so on the page and log which file, instead of leaving a form that quietly doesn't work.
window.addEventListener('error', (event) => {
  const el = event.target;
  if (!el || (el.tagName !== 'SCRIPT' && el.tagName !== 'LINK')) return; // not a file that failed to load
  console.error(`Failed to load ${el.src || el.href} or a file it imports.`);
  const show = () => { document.getElementById('load-error').hidden = false; };
  if (document.getElementById('load-error')) show();
  else window.addEventListener('DOMContentLoaded', show);
}, true);
