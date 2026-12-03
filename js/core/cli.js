// Relace konzole: režimy, výzva, interaktivní dotazy, filtry výstupu.
import { buildCommands } from '../commands/index.js';
import { evaluate } from './simulate.js';
import { tagsOf } from './device.js';
import { explainError } from './explain.js';

const SUFFIX = {
  user: '>', priv: '#', config: '(config)#', if: '(config-if)#',
  ifrange: '(config-if-range)#', line: '(config-line)#', vlan: '(config-vlan)#', dhcp: '(dhcp-config)#', dhcp6: '(config-dhcpv6)#',
};

const tree = buildCommands();

export class Session {
  constructor(device) {
    this.device = device;
    this.mode = 'user';
    this.context = null; // pole jmen rozhraní nebo jména linek
    this.pending = null; // { prompt, hidden, handle }
    this.history = [];
    this.executed = []; // celé zápisy provedených příkazů (pro kontrolu misí)
    this.out = [];
    this.startedAt = Date.now();
  }

  get prompt() {
    if (this.pending) return this.pending.prompt;
    return this.device.hostname + SUFFIX[this.mode];
  }

  get hidden() {
    return Boolean(this.pending?.hidden);
  }

  get isConfig() {
    return !['user', 'priv'].includes(this.mode);
  }

  print(text = '') {
    this.out.push(...String(text).split('\n'));
  }

  ask(prompt, handle, hidden = false) {
    this.pending = { prompt, handle, hidden };
  }

  setMode(mode, context = null) {
    this.mode = mode;
    this.context = context;
  }

  // Provede jeden řádek a vrátí řádky výstupu.
  execute(line) {
    this.out = [];
    this.lastError = null;
    if (this.pending) {
      const { handle } = this.pending;
      this.pending = null;
      handle(this, line);
      return this.finish();
    }
    const text = line.trim();
    if (!text || text.startsWith('!')) return this.out;
    this.history.push(text);
    this.run(text);
    return this.finish();
  }

  // Po každém příkazu se vyhodnotí, jak na změnu reagují připojená zařízení.
  finish() {
    this.out.push(...evaluate(this.device));
    return this.out;
  }

  run(text) {
    const [command, filter] = splitPipe(text);
    let mode = this.mode;
    let body = command;
    const doMatch = /^(\s*do\s+)(.*)$/i.exec(command);
    if (this.isConfig && doMatch) {
      mode = 'priv';
      body = doMatch[2];
    }
    let result = tree.parse(mode, body, tagsOf(this.device));
    // Stejně jako IOS: globální příkaz zadaný v podrežimu nás vrátí do globální konfigurace.
    if (result.error === 'invalid' && ['if', 'ifrange', 'line', 'vlan', 'dhcp', 'dhcp6'].includes(mode)) {
      const global = tree.parse('config', body, tagsOf(this.device));
      if (!global.error) {
        this.setMode('config');
        result = global;
      }
    }
    if (result.error) {
      this.lastError = { type: result.error, mode, body, at: result.at };
      return this.printError(result, body, command.length - body.length);
    }
    if (!this.executed.includes(result.command)) this.executed.push(result.command);
    const start = this.out.length;
    result.run(this, result.args);
    if (filter) {
      const lines = applyFilter(this.out.splice(start), filter);
      if (lines) this.out.push(...lines);
      else this.print("% Invalid input detected at '^' marker.");
    }
  }

  printError(result, body, prefix = 0) {
    if (result.error === 'ambiguous') return this.print(`% Ambiguous command:  "${body.trim()}"`);
    if (result.error === 'incomplete') return this.print('% Incomplete command.');
    if (!this.isConfig && body.trim().split(/\s+/).length === 1 && result.at === 0) {
      this.print(`Translating "${body.trim()}"...domain server (255.255.255.255)`);
      return this.print('% Unknown command or computer name, or unable to find computer address');
    }
    const offset = this.prompt.length + prefix + result.at;
    this.print(`${' '.repeat(offset)}^`);
    this.print("% Invalid input detected at '^' marker.");
    return undefined;
  }

  // České vysvětlení poslední chyby parseru, jinak null.
  explain() {
    return this.lastError && explainError(tree, this.lastError, tagsOf(this.device));
  }

  helpFor(line) {
    if (this.pending) return [];
    if (!this.executed.includes('?')) this.executed.push('?');
    let mode = this.mode;
    let body = line;
    const doMatch = /^\s*do\s+(.*)$/i.exec(line);
    if (this.isConfig && doMatch) {
      mode = 'priv';
      body = doMatch[1];
    }
    const rows = tree.help(mode, body, tagsOf(this.device));
    if (!rows || !rows.length) return ['% Unrecognized command'];
    if (body && !/\s$/.test(body)) return [rows.map((r) => r[0]).join('  ')];
    const width = Math.max(...rows.map((r) => r[0].length)) + 2;
    return rows.map(([word, text]) => `  ${word.padEnd(width)}${text}`);
  }

  complete(line) {
    if (this.pending) return null;
    const doMatch = /^(\s*do\s+)(.*)$/i.exec(line);
    if (this.isConfig && doMatch) {
      const done = tree.complete('priv', doMatch[2], tagsOf(this.device));
      return done && doMatch[1] + done;
    }
    return tree.complete(this.mode, line, tagsOf(this.device));
  }

  // Ctrl+Z / Ctrl+C
  interrupt(key) {
    if (this.pending) this.pending = null;
    if (this.isConfig && (key === 'z' || key === 'c')) this.setMode('priv');
  }
}

function splitPipe(text) {
  // Banner a popisy mohou znak "|" obsahovat, filtr platí jen pro show.
  const m = /^((?:do\s+)?sh\S*\s[^|]*)\|\s*(.*)$/i.exec(text);
  return m ? [m[1].trim(), m[2].trim()] : [text, null];
}

function applyFilter(lines, filter) {
  const [, verb = '', pattern = ''] = /^(\S+)\s+(.+)$/.exec(filter) || [];
  const kind = ['include', 'exclude', 'begin', 'section'].find((k) => verb && k.startsWith(verb.toLowerCase()));
  if (!kind) return null;
  const hit = (l) => l.includes(pattern);
  if (kind === 'include') return lines.filter(hit);
  if (kind === 'exclude') return lines.filter((l) => !hit(l));
  if (kind === 'begin') {
    const i = lines.findIndex(hit);
    return i < 0 ? [] : lines.slice(i);
  }
  const out = [];
  let keep = false;
  for (const l of lines) {
    if (!l.startsWith(' ')) keep = hit(l);
    if (keep) out.push(l);
  }
  return out;
}
