// Panel mise vedle konzole a přehled kampaní na úvodní obrazovce.
import { CAMPAIGNS } from '../campaigns/data.js';

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const bar = (done, total) => el('progress', { value: done, max: total, ariaLabel: `${done} z ${total}` });

export function createMissionPanel(root, { onNext, onHome }) {
  let found = null;
  let done = [];
  let level = 0;
  let hintFor = -1;

  function render() {
    if (!found) return;
    const { mission, campaign, next } = found;
    const count = done.filter(Boolean).length;
    const current = done.indexOf(false);
    if (current !== hintFor) {
      hintFor = current;
      level = 0;
    }
    const steps = mission.steps.map((step, i) => el('li', {
      className: done[i] ? 'done' : i === current ? 'current' : 'todo',
    },
    el('span', { className: 'mark', ariaHidden: 'true' }, done[i] ? '✓' : String(i + 1)),
    el('div', {},
      step.text,
      done[i] && el('span', { className: 'sr' }, ' – splněno'),
      i === current && level > 0 && el('ul', { className: 'hint-list' },
        ...step.hints.slice(0, level).map((h) => el('li', {}, h))),
      i === current && level < step.hints.length && el('button', {
        onclick: () => { level += 1; render(); },
      }, level === 0 ? 'Nápověda' : level === 1 ? 'Ukázat příkaz' : 'Ukázat řešení'))));

    const content = [
      el('p', { className: 'muted' }, campaign.title),
      el('h2', {}, mission.title),
      el('p', {}, mission.intro),
      el('p', { className: 'muted' }, `${count} z ${done.length} splněno`),
      bar(count, done.length),
      el('ol', { className: 'steps' }, ...steps),
      current === -1 && el('div', { className: 'finished', role: 'status' },
        el('strong', {}, 'Mise splněna!'),
        next ? el('button', { onclick: () => onNext(next) }, 'Další mise →')
          : el('p', {}, 'Tím je celá kampaň hotová.'),
        el('button', { onclick: onHome }, 'Zpět na přehled')),
    ];
    // Sbalený panel ukazuje jen postup, aby měla konzole víc místa.
    const rail = el('button', { className: 'mission-rail', title: 'Rozbalit zadání mise' },
      el('span', {}, '»'), el('strong', {}, current === -1 ? '✓' : `${count}/${done.length}`), el('span', { className: 'vertical' }, 'Mise'));
    rail.dataset.collapse = '';
    const collapse = el('button', { className: 'mission-collapse' }, '« Sbalit');
    collapse.dataset.collapse = '';
    root.replaceChildren(rail, el('div', { className: 'mission-body' }, collapse, ...content.filter(Boolean)));
  }

  return {
    show(nextFound, results) {
      found = nextFound;
      done = results;
      level = 0;
      hintFor = -1;
      render();
    },
    update(results) {
      done = results;
      render();
    },
  };
}

export function renderCampaigns(root, completed, onOpen) {
  root.replaceChildren(...CAMPAIGNS.map((campaign) => {
    const ids = campaign.missions.map((m) => `${campaign.id}/${m.id}`);
    const count = ids.filter((id) => completed.includes(id)).length;
    return el('article', { className: 'campaign' },
      el('h3', {}, campaign.title),
      el('p', { className: 'muted' }, campaign.description),
      el('p', { className: 'muted' }, `${count} z ${ids.length} misí`),
      bar(count, ids.length),
      el('ol', {}, ...campaign.missions.map((mission, i) => el('li', {},
        el('button', { onclick: () => onOpen(ids[i]) },
          el('span', {}, mission.title),
          el('span', { className: completed.includes(ids[i]) ? 'ok' : 'muted' }, completed.includes(ids[i]) ? '✓ splněno' : 'spustit'))))));
  }));
}
