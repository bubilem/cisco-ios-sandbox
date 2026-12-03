import { MODELS, createDevice, tagsOf } from './core/device.js';
import { evaluate } from './core/simulate.js';
import { Session } from './core/cli.js';
import { runningConfig, vlanCommands } from './core/runconfig.js';
import { capture, describeChanges, groupChanges, summarize } from './core/changes.js';
import { CAMPAIGNS, findMission } from './campaigns/data.js';
import { createMissionState, restoreMissionState, checkSteps } from './campaigns/engine.js';
import { createTerminal } from './ui/terminal.js';
import { createPanel } from './ui/panel.js';
import { createSettings } from './ui/settings.js';
import { createModeMap } from './ui/modemap.js';
import { createGuide } from './ui/guide.js';
import { createMissionPanel, renderCampaigns } from './ui/mission.js';
import * as storage from './storage.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
let device = null;
let session = null;
let state = null; // stav po poslední akci, s ním se porovnává
let active = null; // spuštěná mise: { ...findMission, progress }

const settings = createSettings({
  app, splitter: $('splitter'), tabs: [...document.querySelectorAll('.view-tabs [data-view]')],
});
const modeMap = createModeMap($('modemap'));
const guide = createGuide($('guide'), {
  onInsert: (text) => {
    showView('console');
    terminal.insert(text);
  },
  onClose: () => toggleGuide(false),
});
const missionPanel = createMissionPanel($('mission'), { onNext: openMission, onHome: home });

function showView(view) {
  app.dataset.view = view;
  document.querySelectorAll('.view-tabs [data-view]').forEach((t) => t.setAttribute('aria-pressed', t.dataset.view === view));
}

function toggleGuide(open = !app.classList.contains('guide-open')) {
  app.classList.toggle('guide-open', open);
  $('btn-guide').setAttribute('aria-pressed', open);
  if (!open) return showView('console');
  guide.setContext(tagsOf(device), session.mode);
  showView('device');
  return guide.focus();
}

function persist() {
  if (!active) return storage.save(device);
  active.progress.executed = session.executed;
  return storage.saveMission(active.id, active.progress);
}

function checkMission() {
  if (!active) return;
  active.progress.executed = session.executed;
  const results = checkSteps(active.mission, active.progress, session.mode);
  if (results.every(Boolean)) storage.complete(active.id);
  missionPanel.update(results);
}

// Porovná stav s minulým a vrátí změny i dotčené porty.
function advance() {
  const before = state;
  state = capture(device);
  const ports = [...new Set(describeChanges(before, state).map((c) => c.port).filter(Boolean))];
  return { before, after: state, ports };
}

// Akce z vizualizace: kabel, typ souseda a výměna počítače.
const panel = createPanel($('panel'), (name, action) => {
  const port = device.interfaces[name];
  if (action === 'cable') port.cable = !port.cable;
  else if (action.startsWith('peer:')) port.peer = action.slice(5);
  else if (action === 'new-pc') {
    const next = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
    port.peerMac = `0090.0c${next.slice(0, 2)}.${next}`;
  } else if (action === 'original-pc') delete port.peerMac;
  const messages = evaluate(device);
  checkMission();
  persist();
  const { before, after, ports } = advance();
  const lines = groupChanges(describeChanges(before, after));
  panel.update(name, { ports, summary: lines.length ? { kind: 'change', lines } : null });
  terminal.log(messages);
});

const terminal = createTerminal(
  { root: $('terminal'), output: $('output'), prompt: $('prompt'), input: $('input') },
  (info) => {
    checkMission();
    persist();
    const { before, after, ports } = advance();
    const summary = summarize({
      ...info, before, after, mode: session.mode, context: session.context, waiting: Boolean(session.pending),
    });
    const configuring = ['if', 'ifrange'].includes(session.mode);
    panel.update(configuring ? session.context[0] : ports.find((p) => device.interfaces[p]) || null, {
      // Prázdný Enter ani odpověď beze změny kartu nepřepisují.
      ports, summary: info.command || summary.kind === 'change' ? summary : null,
    });
    modeMap.show(session);
    guide.setContext(tagsOf(device), session.mode);
  },
  () => settings.hints,
);

function start() {
  storage.saveLast(active ? { mission: active.id } : { device: device.type });
  session = new Session(device);
  if (active) session.executed = [...active.progress.executed];
  $('picker').hidden = true;
  app.hidden = false;
  app.classList.toggle('with-mission', Boolean(active));
  showView('console');
  $('btn-reset').textContent = active ? 'Začít misi znovu' : 'Smazat zařízení';
  evaluate(device);
  state = capture(device);
  panel.show(device);
  if (active) missionPanel.show(active, checkSteps(active.mission, active.progress, session.mode));
  terminal.attach(session);
  modeMap.show(session);
  guide.setContext(tagsOf(device), session.mode);
}

function openDevice(type) {
  active = null;
  device = storage.load(type) || createDevice(type);
  start();
}

function openMission(id, fresh = false) {
  const found = findMission(id);
  const saved = !fresh && storage.loadMission(id);
  const progress = saved ? restoreMissionState(saved) : createMissionState(found.mission);
  active = { ...found, progress };
  device = progress.device;
  start();
}

// Nabídka pokračovat tam, kde student skončil; splněná mise nabídne další.
function renderContinue() {
  const last = storage.loadLast();
  let label = null;
  let run = null;
  if (last?.device && MODELS[last.device]) {
    label = `Volný režim: ${MODELS[last.device].label}`;
    run = () => openDevice(last.device);
  } else if (last?.mission) {
    let found = findMission(last.mission);
    if (found && storage.completed().includes(found.id)) found = found.next && findMission(found.next);
    // Po poslední misi kampaně se nabídne první nesplněná.
    found ||= CAMPAIGNS.flatMap((c) => c.missions.map((m) => findMission(`${c.id}/${m.id}`)))
      .find((f) => !storage.completed().includes(f.id));
    if (found) {
      label = `${found.campaign.title}: ${found.mission.title}`;
      run = () => openMission(found.id);
    }
  }
  const button = document.createElement('button');
  button.className = 'primary';
  button.textContent = `Pokračovat → ${label}`;
  button.addEventListener('click', run);
  $('continue').replaceChildren(...(label ? [button] : []));
}

function home() {
  active = null;
  app.hidden = true;
  $('picker').hidden = false;
  renderCampaigns($('campaigns'), storage.completed(), (id) => openMission(id));
  renderContinue();
}

document.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => openDevice(b.dataset.type)));
$('btn-switch').addEventListener('click', home);
$('btn-guide').addEventListener('click', () => toggleGuide());

const homeGuide = createGuide($('home-guide-body'), { onClose: () => $('home-guide').close() });
$('btn-home-guide').addEventListener('click', () => {
  homeGuide.setContext(['switch', 'router', 'routing', 'l3'], null);
  $('home-guide').showModal();
});

$('btn-more').addEventListener('click', () => {
  const open = app.querySelector('.toolbar').classList.toggle('open');
  $('btn-more').setAttribute('aria-expanded', open);
});

$('btn-reset').addEventListener('click', () => {
  if (active) {
    if (window.confirm('Začít tuto misi od začátku?')) openMission(active.id, true);
  } else if (window.confirm('Smazat celou konfiguraci tohoto zařízení včetně uložené?')) {
    storage.clear(device.type);
    openDevice(device.type);
  }
});

$('btn-export').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([[vlanCommands(device), runningConfig(device)].filter(Boolean).join('\n')], { type: 'text/plain' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `${device.hostname}-config.txt` });
  link.click();
  URL.revokeObjectURL(url);
});

home();
