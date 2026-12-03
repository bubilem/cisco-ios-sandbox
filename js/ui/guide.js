// Panel příručky vedle konzole.
import { BASICS, filterGuide } from '../guide/data.js';

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.filter(Boolean));
  return node;
}

export function createGuide(root, { onInsert, onClose }) {
  let tags = [];
  let mode = 'user';
  const toggled = new Map(); // ručně otevřené nebo zavřené oddíly

  const search = el('input', { type: 'search', placeholder: 'Hledat příkaz nebo téma, např. heslo', ariaLabel: 'Hledat v příručce' });
  const body = el('div', {});
  root.replaceChildren(
    el('div', { className: 'guide-head' }, el('h2', {}, 'Příručka'), el('button', { onclick: onClose }, 'Zavřít')),
    search, body,
  );

  function section(key, title, openByDefault, content, here) {
    const query = search.value.trim();
    const node = el('details', { open: query ? true : toggled.get(key) ?? openByDefault, className: here ? 'here' : '' },
      el('summary', {}, title, here && el('span', { className: 'badge up' }, 'jsi tady')), content);
    node.querySelector('summary').addEventListener('click', () => toggled.set(key, !node.open));
    return node;
  }

  function render() {
    const query = search.value.trim();
    const current = mode === 'ifrange' ? 'if' : mode;
    // Pro více typů zařízení najednou se stejný zápis neopakuje.
    const modes = filterGuide(tags, query).map((m) => ({ ...m, commands: [...new Map(m.commands.map((c) => [c[0], c])).values()] }));
    // Aktuální režim je nahoře.
    modes.sort((a, b) => (b.id === current) - (a.id === current));

    const sections = modes.map((m) => section(m.id, `${m.title} ${m.prompt}`, m.id === current,
      el('div', {},
        el('p', { className: 'muted' }, `Jak se sem dostat: ${m.enter}`),
        el('ul', { className: 'commands' }, ...m.commands.map(([syntax, example, text]) => el('li', {},
          el('div', {}, el('code', {}, syntax), el('p', {}, text), example !== syntax && el('p', { className: 'muted' }, 'Příklad: ', el('code', {}, example))),
          onInsert && el('button', { onclick: () => onInsert(example), title: 'Jen předepíše příkaz, odešleš ho Enterem' }, 'Vložit'))))),
      m.id === current));

    if (!query) {
      sections.unshift(section('basics', 'Základní ovládání', mode === null,
        el('dl', {}, ...BASICS.flatMap(([key, text]) => [el('dt', {}, el('code', {}, key)), el('dd', {}, text)]))));
    }
    body.replaceChildren(...sections);
    if (!sections.length) body.append(el('p', { className: 'muted' }, 'Nic nenalezeno. Zkus jiné slovo.'));
  }

  search.addEventListener('input', render);

  return {
    setContext(nextTags, nextMode) {
      // Po změně režimu se znovu otevře ten aktuální.
      if (nextMode !== mode) toggled.clear();
      tags = nextTags;
      mode = nextMode;
      render();
    },
    focus: () => search.focus(),
  };
}
