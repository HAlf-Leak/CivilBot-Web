import { opticalFilter } from './lens-filter.js?v=e0431701084b9710';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function swipe(element, move) {
  let start, suppressClick = false;
  element.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' && event.isPrimary) {
      start = { id: event.pointerId, x: event.clientX, y: event.clientY };
      suppressClick = false;
    }
  });
  element.addEventListener('pointercancel', () => { start = null; });
  element.addEventListener('pointerup', event => {
    if (event.pointerId !== start?.id) return;
    const x = event.clientX - start.x, y = event.clientY - start.y;
    start = null;
    if (Math.abs(x) < 44 || Math.abs(x) < Math.abs(y) * 1.4) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 250);
    if (move(Math.sign(x)) === false && !reduced() && typeof element.animate === 'function') {
      element.animate([{ transform: 'translateX(' + Math.sign(x) * 10 + 'px)' }, { transform: 'none' }],
        { duration: 230, easing: 'cubic-bezier(.14,.8,.25,1)' });
    }
  });
  element.addEventListener('click', event => {
    if (suppressClick && event.detail !== 0) { event.preventDefault(); event.stopPropagation(); }
  }, { capture: true });
}

export function particleFeedback(target) {
  if (reduced() || typeof target.animate !== 'function') return;
  target.querySelectorAll('.feedback-spark').forEach(item => item.remove());
  for (let index = 0; index < 5; index++) {
    const spark = document.createElement('span');
    spark.className = 'feedback-spark';
    spark.setAttribute('aria-hidden', 'true');
    target.append(spark);
    const angle = index * Math.PI * 2 / 5;
    spark.animate([{ opacity: 1, transform: 'translate(-50%, -50%) scale(.8)' }, {
      opacity: 0,
      transform: 'translate(' + Math.cos(angle) * 27 + 'px, ' + Math.sin(angle) * 23 + 'px) scale(.1)'
    }], { duration: 340, easing: 'ease-out' }).finished.catch(() => {}).then(() => spark.remove());
  }
}

export function confirmHold({ title, hold, cancel }) {
  if (document.querySelector('.hold-confirm[open]')) return Promise.resolve(false);
  const dialog = document.createElement('dialog');
  const heading = document.createElement('h2');
  const action = document.createElement('button');
  const cancelButton = document.createElement('button');
  dialog.className = 'hold-confirm';
  dialog.setAttribute('aria-labelledby', 'hold-confirm-title');
  heading.id = 'hold-confirm-title';
  heading.textContent = title;
  action.type = 'button';
  action.className = 'secondary danger hold-action';
  action.textContent = hold;
  cancelButton.type = 'button';
  cancelButton.className = 'secondary';
  cancelButton.textContent = cancel;
  cancelButton.autofocus = true;
  dialog.append(heading, action, cancelButton);
  document.body.append(dialog);
  let timer, bounds;
  const reset = () => { clearTimeout(timer); timer = null; action.removeAttribute('data-holding'); };
  action.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || timer) return;
    bounds = action.getBoundingClientRect();
    action.setAttribute('data-holding', '');
    timer = setTimeout(() => { reset(); dialog.close('confirm'); }, 800);
  });
  action.addEventListener('pointermove', ({ clientX, clientY }) => {
    if (timer && (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom)) reset();
  });
  for (const event of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) action.addEventListener(event, reset);
  action.addEventListener('contextmenu', event => event.preventDefault());
  action.addEventListener('click', event => {
    if (event.detail === 0) dialog.close('confirm');
  });
  cancelButton.addEventListener('click', () => dialog.close());
  return new Promise(resolve => {
    window.addEventListener('blur', reset);
    dialog.addEventListener('close', () => {
      reset();
      window.removeEventListener('blur', reset);
      dialog.remove();
      resolve(dialog.returnValue === 'confirm');
    }, { once: true });
    dialog.showModal();
  });
}

// The lens is decorative: native buttons remain the sole interactive controls.
export function installLens(nav) {
  if (!document.getElementById('civilbot-optical')) {
    const parsed = new DOMParser().parseFromString(opticalFilter, 'image/svg+xml');
    const svg = document.importNode(parsed.documentElement, true);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    document.body.prepend(svg);
  }
  const controls = [...nav.querySelectorAll('button.nav-item')];
  if (!controls.length) return () => {};
  const lens = document.createElement('div');
  lens.className = 'nav-lens'; lens.setAttribute('aria-hidden', 'true'); lens.inert = true;
  const sample = document.createElement('div'); sample.className = 'lens-sample';
  const content = document.createElement('div'); content.className = 'lens-content';
  for (const control of controls) {
    const item = document.createElement('span'); item.className = 'nav-item';
    for (const child of control.children) item.append(child.cloneNode(true));
    content.append(item);
  }
  sample.append(content); lens.append(sample); nav.append(lens);
  let pointer = null, startX = 0, dragged = false, suppressClick = false;
  const move = event => {
    if (event.pointerId !== pointer) return;
    if (Math.abs(event.clientX - startX) > 8) dragged = true;
    const rect = nav.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    nav.style.setProperty('--lens-x', `${x / rect.width * 100}%`);
    nav.style.setProperty('--nav-width', `${rect.width}px`);
    nav.style.setProperty('--nav-height', `${rect.height}px`);
    nav.style.setProperty('--lens-offset', `${90 - x}px`);
    nav.style.setProperty('--lens-origin', `${x}px`);
    controls.forEach(control => control.style.setProperty('--lens-local-x', `${event.clientX - control.getBoundingClientRect().left}px`));
  };
  const down = event => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = event.pointerId; startX = event.clientX; dragged = false; suppressClick = false;
    nav.classList.add('lens-dragging'); move(event);
  };
  const end = event => {
    if (event.pointerId !== pointer) return;
    pointer = null; suppressClick = dragged; nav.classList.remove('lens-dragging');
    if (suppressClick) setTimeout(() => { suppressClick = false; }, 250);
  };
  const click = event => { if (suppressClick && event.detail !== 0) { event.preventDefault(); event.stopImmediatePropagation(); } };
  nav.addEventListener('click', click, true);
  nav.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  return () => {
    nav.removeEventListener('click', click, true);
    nav.removeEventListener('pointerdown', down);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    nav.classList.remove('lens-dragging'); lens.remove();
  };
}
