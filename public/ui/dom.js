// Crée des éléments sans jamais interpréter de texte comme du HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (name === 'vars') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (name === 'value') el.value = value;
    else el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

// Remplace le contenu en gardant le focus et le défilement horizontal des éléments nommés par data-id.
export function mount(root, ...children) {
  const focused = root.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  const scrolls = [...root.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollLeft]);
  root.replaceChildren(...children.flat(Infinity).filter(Boolean));
  for (const [name, left] of scrolls) {
    const el = root.querySelector(`[data-scroll="${name}"]`);
    if (el) el.scrollLeft = left;
  }
  if (focused) root.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}
