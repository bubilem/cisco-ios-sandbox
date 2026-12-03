// Nastavení vzhledu: šířka konzole, písmo, motiv, české vysvětlivky. Pamatuje se v prohlížeči.
const KEY = 'ios-sandbox:ui';
const DEFAULTS = { width: 50, font: 14, theme: 'dark', hints: true, solo: false, missionCollapsed: false };
const LIMITS = { width: [30, 75], font: [11, 22] };

const clamp = (value, [lo, hi]) => Math.min(hi, Math.max(lo, value));

function read() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function createSettings({ app, splitter, tabs }) {
  const state = read();
  const $ = (id) => document.getElementById(id);
  const widthButtons = [...document.querySelectorAll('[data-width]')];

  function apply() {
    state.width = clamp(Number(state.width) || DEFAULTS.width, LIMITS.width);
    state.font = clamp(Number(state.font) || DEFAULTS.font, LIMITS.font);
    document.documentElement.dataset.theme = state.theme;
    app.style.setProperty('--console-width', `${state.width}%`);
    app.style.setProperty('--console-ratio', state.width / 100);
    app.style.setProperty('--term-font', `${state.font}px`);
    app.classList.toggle('solo', state.solo);
    app.classList.toggle('mission-collapsed', state.missionCollapsed);
    splitter.setAttribute('aria-valuenow', Math.round(state.width));
    widthButtons.forEach((b) => b.setAttribute('aria-pressed', !state.solo && Number(b.dataset.width) === state.width));
    $('btn-solo').setAttribute('aria-pressed', state.solo);
    $('btn-hints').setAttribute('aria-pressed', state.hints);
    $('btn-theme').textContent = state.theme === 'dark' ? 'Světlý motiv' : 'Tmavý motiv';
  }

  function set(changes) {
    Object.assign(state, changes);
    apply();
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // Bez úložiště se nastavení jen nezapamatuje.
    }
  }

  widthButtons.forEach((b) => b.addEventListener('click', () => set({ width: Number(b.dataset.width), solo: false })));
  $('btn-solo').addEventListener('click', () => set({ solo: !state.solo }));
  $('btn-font-down').addEventListener('click', () => set({ font: state.font - 1 }));
  $('btn-font-up').addEventListener('click', () => set({ font: state.font + 1 }));
  $('btn-theme').addEventListener('click', () => set({ theme: state.theme === 'dark' ? 'light' : 'dark' }));
  $('btn-hints').addEventListener('click', () => set({ hints: !state.hints }));

  $('mission').addEventListener('click', (e) => {
    if (e.target.closest('[data-collapse]')) set({ missionCollapsed: !state.missionCollapsed });
  });

  // Táhlo mezi konzolí a vizualizací: myš, dotyk i šipky.
  splitter.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    splitter.setPointerCapture(e.pointerId);
    const move = (ev) => {
      // Šířka se počítá bez panelu mise, pokud je zobrazený.
      const box = app.getBoundingClientRect();
      const left = app.querySelector('.console').getBoundingClientRect().left;
      set({ width: ((ev.clientX - left) / (box.right - left)) * 100 });
    };
    const stop = () => {
      splitter.removeEventListener('pointermove', move);
      splitter.removeEventListener('lostpointercapture', stop);
    };
    splitter.addEventListener('pointermove', move);
    splitter.addEventListener('lostpointercapture', stop);
  });
  splitter.addEventListener('dblclick', () => set({ width: DEFAULTS.width }));
  splitter.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -2, ArrowRight: 2 }[e.key];
    if (!step) return;
    e.preventDefault();
    set({ width: state.width + step });
  });

  // Na úzké obrazovce se přepíná mezi konzolí a zařízením.
  tabs.forEach((tab) => tab.addEventListener('click', () => {
    app.dataset.view = tab.dataset.view;
    tabs.forEach((t) => t.setAttribute('aria-pressed', t === tab));
  }));

  apply();
  return state;
}
