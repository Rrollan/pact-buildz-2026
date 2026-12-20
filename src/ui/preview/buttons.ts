// SL UI Library 1.3.1 product-public-private, MIT. React owns mount and cleanup.
export type View = 'public' | 'private';
// mount(root, { value, onChange(value) }) → { state, set(value), toggle(), destroy() }
// value is 'public' or 'private'.
export function mount(root: HTMLElement, onChange: (next: View) => void) {
  const options = [...root.querySelectorAll<HTMLButtonElement>('.vp-opt')];
  let current: View = 'private';
  const paint = () => {
    root.dataset.value = current;
    options.forEach((option) => {
      const on = option.dataset.value === current;
      option.setAttribute('aria-checked', String(on));
      option.tabIndex = on ? 0 : -1;
    });
  };
  const set = (next?: string) => {
    if (next === current || (next !== 'public' && next !== 'private')) return;
    current = next;
    paint();
    onChange(current);
  };
  const toggle = () => set(current === 'public' ? 'private' : 'public');
  const off = new AbortController();
  options.forEach((option) => {
    option.addEventListener('click', () => set(option.dataset.value), { signal: off.signal });
    option.addEventListener(
      'keydown',
      (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        toggle();
        options.find((item) => item.dataset.value === current)?.focus();
      },
      { signal: off.signal },
    );
  });
  paint();
  const api = {
    get state() {
      return { value: current };
    },
    set,
    toggle,
    destroy() {
      off.abort();
    },
  };

  return api;
}
