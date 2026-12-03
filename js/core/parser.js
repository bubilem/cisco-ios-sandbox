// Strom příkazů: z jedné definice vzniká provádění, zkratky, Tab i nápověda "?".
import { ipToInt, expandIpv6 } from './net.js';

const IF_TYPES = ['FastEthernet', 'GigabitEthernet', 'Serial', 'Loopback', 'Vlan', 'Port-channel'];

// Rozpozná jméno rozhraní v jednom ("g0/1") nebo dvou slovech ("gig 0/1").
export function parseInterface(words) {
  const first = words[0] || '';
  let m = /^([a-z]+(?:-[a-z]+)?)(\d[\d/]*(?:\.\d+)?)$/i.exec(first);
  let used = 1;
  if (!m && /^[a-z]+(-[a-z]+)?$/i.test(first) && /^\d[\d/]*(\.\d+)?$/.test(words[1] || '')) {
    m = [null, first, words[1]];
    used = 2;
  }
  if (!m) return null;
  const types = IF_TYPES.filter((t) => t.toLowerCase().startsWith(m[1].toLowerCase()));
  if (types.length !== 1) return null;
  return { name: types[0] + m[2], used };
}

// "10,20,30-32" -> [10, 20, 30, 31, 32]
export function parseVlanList(text) {
  const ids = new Set();
  for (const part of text.split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    const [lo, hi] = m ? [Number(m[1]), Number(m[2] ?? m[1])] : [0, 0];
    if (lo < 1 || hi > 4094 || hi < lo) return null;
    for (let id = lo; id <= hi; id++) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b);
}

// Opačný směr: [10, 11, 12, 20] -> "10-12,20"
export function formatVlanList(ids) {
  const parts = [];
  for (let i = 0; i < ids.length; i++) {
    let j = i;
    while (ids[j + 1] === ids[j] + 1) j++;
    parts.push(j > i ? `${ids[i]}-${ids[j]}` : String(ids[i]));
    i = j;
  }
  return parts.join(',');
}

const one = (fn) => (words) => {
  const value = fn(words[0]);
  return value === undefined || value === null ? null : { value, used: 1 };
};

const TYPES = {
  word: { label: 'WORD', match: one((w) => w) },
  line: { label: 'LINE', match: (words, raw) => ({ value: raw, used: words.length }) },
  ip: { label: 'A.B.C.D', match: one((w) => (ipToInt(w) === null ? null : w)) },
  ipv6: { label: 'X:X:X:X::X', match: one((w) => (expandIpv6(w) ? w : null)) },
  ipv6prefix: {
    label: 'X:X:X:X::X/<0-128>',
    match: one((w) => {
      const [a, p, extra] = w.split('/');
      const ok = extra === undefined && expandIpv6(a) && /^\d+$/.test(p || '') && Number(p) <= 128;
      return ok ? { address: a, prefix: Number(p) } : null;
    }),
  },
  mac: { label: 'H.H.H', match: one((w) => (/^([0-9a-f]{4}\.){2}[0-9a-f]{4}$/i.test(w) ? w : null)) },
  vlanlist: { label: 'WORD', match: one(parseVlanList) },
  iface: {
    label: 'IFACE',
    match: (words) => {
      const r = parseInterface(words);
      return r && { value: r.name, used: r.used };
    },
  },
};

function paramType(spec) {
  const range = /^(\d+)-(\d+)$/.exec(spec);
  if (!range) return TYPES[spec];
  const [lo, hi] = [Number(range[1]), Number(range[2])];
  return {
    label: `<${lo}-${hi}>`,
    match: one((w) => (/^\d+$/.test(w) && Number(w) >= lo && Number(w) <= hi ? Number(w) : null)),
  };
}

const visible = (node, tags) => node.devices.has(null) || [].concat(tags).some((t) => node.devices.has(t));

const newNode = () => ({ keywords: new Map(), params: [], run: null, help: '' });

export class CommandTree {
  constructor() {
    this.modes = {};
  }

  // pattern: "ip address <ip:ip> <mask:ip>"; help: texty pro jednotlivá slova oddělené "|".
  add(modes, pattern, help, run, device = null) {
    const helps = help.split('|');
    for (const mode of [].concat(modes)) {
      let node = (this.modes[mode] ||= newNode());
      pattern.split(' ').forEach((part, i) => {
        const p = /^<(\w+):([\w-]+)>$/.exec(part);
        let next;
        if (p) {
          next = node.params.find((x) => x.name === p[1] && x.spec === p[2])?.node;
          if (!next) {
            next = newNode();
            next.devices = new Set();
            node.params.push({ name: p[1], spec: p[2], type: paramType(p[2]), node: next });
          }
          next.devices.add(device);
        } else {
          next = node.keywords.get(part);
          if (!next) {
            next = newNode();
            next.devices = new Set();
            node.keywords.set(part, next);
          }
          next.devices.add(device);
        }
        if (helps[i]) next.help = helps[i];
        node = next;
      });
      node.run = run;
    }
  }

  keywordsFor(node, prefix, device) {
    const p = prefix.toLowerCase();
    return [...node.keywords]
      .filter(([k, n]) => k.startsWith(p) && (visible(n, device)))
      .map(([word, n]) => ({ word, node: n }));
  }

  paramsFor(node, device) {
    return node.params.filter((p) => visible(p.node, device));
  }

  // Projde slova stromem. Vrací { node, args } nebo { error, at }.
  walk(mode, line, device) {
    const words = [...line.matchAll(/\S+/g)].map((m) => ({ text: m[0], at: m.index }));
    let node = this.modes[mode] || newNode();
    const args = {};
    const path = [];
    let i = 0;
    while (i < words.length) {
      const text = words[i].text;
      let matches = this.keywordsFor(node, text, device);
      const exact = matches.find((m) => m.word === text.toLowerCase());
      if (exact) matches = [exact];
      if (matches.length > 1) return { error: 'ambiguous', at: words[i].at };
      if (matches.length === 1) {
        node = matches[0].node;
        path.push(matches[0].word);
        i++;
        continue;
      }
      let found = null;
      for (const p of this.paramsFor(node, device)) {
        const rest = words.slice(i).map((w) => w.text);
        const r = p.type.match(rest, line.slice(words[i].at).trimEnd());
        if (r) {
          found = { p, r };
          break;
        }
      }
      if (!found) return { error: 'invalid', at: words[i].at };
      args[found.p.name] = found.r.value;
      node = found.p.node;
      path.push(...words.slice(i, i + found.r.used).map((w) => w.text));
      i += found.r.used;
    }
    return { node, args, path };
  }

  parse(mode, line, device) {
    const r = this.walk(mode, line, device);
    if (r.error) return r;
    if (!r.node.run) return { error: 'incomplete' };
    return { run: r.node.run, args: r.args, command: r.path.join(' ') };
  }

  // Nápověda po stisku "?". Vrací seznam [slovo, popis].
  help(mode, line, device) {
    const partial = /\s$/.test(line) || line === '' ? '' : line.split(/\s+/).pop();
    const head = line.slice(0, line.length - partial.length);
    const r = this.walk(mode, head, device);
    if (r.error) return null;
    const rows = this.keywordsFor(r.node, partial, device).map((m) => [m.word, m.node.help]);
    rows.sort((a, b) => a[0].localeCompare(b[0]));
    if (partial) return rows;
    for (const p of this.paramsFor(r.node, device)) rows.push([p.type.label, p.node.help]);
    if (r.node.run) rows.push(['<cr>', '']);
    return rows;
  }

  // Doplnění posledního slova klávesou Tab; null, pokud není jednoznačné.
  complete(mode, line, device) {
    if (!line || /\s$/.test(line)) return null;
    const partial = line.split(/\s+/).pop();
    const head = line.slice(0, line.length - partial.length);
    const r = this.walk(mode, head, device);
    if (r.error) return null;
    const matches = this.keywordsFor(r.node, partial, device);
    return matches.length === 1 ? `${head}${matches[0].word} ` : null;
  }
}
