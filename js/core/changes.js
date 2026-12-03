// "Co se právě stalo": porovná stav zařízení před akcí a po ní a popíše rozdíly česky.
// Hesla se do popisů nikdy nevypisují.
import { linkState, shortName, sortedInterfaces } from './device.js';
import { maskToPrefix } from './net.js';
import { formatVlanList } from './parser.js';
import { routingTable } from './routing.js';

export function capture(device) {
  const state = structuredClone(device);
  state.links = {};
  for (const i of Object.values(device.interfaces)) state.links[i.name] = linkState(device, i).status;
  state.installed = device.type === 'switch' ? []
    : routingTable(device).filter((r) => r.code === 'S').map((r) => `${r.network}/${r.prefix}`);
  return state;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const empty = (v) => v === null || v === undefined || v === false || v === '' || (Array.isArray(v) && !v.length);
const onOff = (what) => (v) => `${what} ${v ? 'zapnuto' : 'vypnuto'}`;
const setting = (what) => (v) => (empty(v) ? `${what}: zrušeno` : `${what}: ${v}`);
const secret = (what) => (v) => (v ? `${what} nastaveno` : `${what} zrušeno`);
const vlans = (list) => formatVlanList(list || []) || 'žádné';

const GLOBAL = {
  hostname: (v) => `Zařízení se nově jmenuje ${v}`,
  enableSecret: secret('Heslo enable secret'),
  enablePassword: secret('Heslo enable password'),
  passwordEncryption: onOff('Šifrování hesel'),
  minPasswordLength: setting('Minimální délka hesla'),
  banner: (v) => (v ? 'Nastaven úvodní banner' : 'Banner zrušen'),
  domainName: setting('Doménové jméno'),
  domainLookup: onOff('Překlad jmen přes DNS'),
  rsaBits: (v) => (v ? `Vytvořeny RSA klíče (${v} bitů), SSH je připravené` : 'RSA klíče smazány'),
  sshVersion: setting('Verze SSH'),
  sshTimeout: setting('Časový limit SSH'),
  sshRetries: setting('Počet pokusů SSH'),
  loginBlock: (v) => (v ? `Po ${v.attempts} chybných pokusech se přihlášení na ${v.seconds} s zablokuje` : 'Blokování přihlášení zrušeno'),
  defaultGateway: setting('Výchozí brána'),
  ipv6Routing: onOff('IPv6 směrování'),
  ipRouting: onOff('IP směrování'),
};

const PORT = {
  description: setting('popis'),
  shutdown: (v) => (v ? 'vypnuto (shutdown)' : 'zapnuto (no shutdown)'),
  cable: (v) => (v ? 'připojen kabel' : 'odpojen kabel'),
  peer: (v) => `na druhé straně: ${{ pc: 'počítač', switch: 'switch', rogue: 'falešný DHCP server', attacker: 'útočník' }[v || 'pc']}`,
  peerMac: () => 'připojen jiný počítač',
  speed: setting('rychlost'),
  duplex: setting('duplex'),
  ipDhcp: (v) => (v ? 'adresu si vyžádá přes DHCP' : 'DHCP klient vypnut'),
  linkLocal: setting('IPv6 link-local'),
  ipv6Enabled: onOff('IPv6'),
  routed: (v) => (v ? 'port je nově směrovaný (L3)' : 'port je nově přepínaný (L2)'),
  swMode: (v) => `režim portu: ${v || 'výchozí (dynamic auto)'}`,
  accessVlan: (v) => `access VLAN ${v}`,
  voiceVlan: setting('voice VLAN'),
  nativeVlan: (v) => `nativní VLAN ${v}`,
  allowedVlans: (v) => `na trunku povoleny VLAN: ${v ? vlans(v) : 'všechny'}`,
  nonegotiate: (v) => `DTP ${v ? 'vypnuto' : 'zapnuto'}`,
  portfast: (v) => (v === null ? 'PortFast podle výchozího nastavení' : onOff('PortFast')(v)),
  bpduguard: (v) => (v === null ? 'BPDU Guard podle výchozího nastavení' : onOff('BPDU Guard')(v)),
  stpCost: setting('cena STP'),
  stpPriority: setting('priorita portu STP'),
  channelGroup: (v) => (v ? `zařazen do EtherChannelu ${v.id} (${v.mode})` : 'vyřazen z EtherChannelu'),
  snoopTrust: (v) => `pro DHCP snooping ${v ? 'důvěryhodný' : 'nedůvěryhodný'}`,
  snoopRate: setting('limit DHCP paketů'),
  arpTrust: (v) => `pro ARP inspection ${v ? 'důvěryhodný' : 'nedůvěryhodný'}`,
  encapsulation: (v) => (v ? `802.1Q VLAN ${v.vlan}${v.native ? ' (nativní)' : ''}` : 'zapouzdření zrušeno'),
  helpers: setting('helper-address'),
  standbyVersion: setting('verze HSRP'),
  standby: (v) => (Object.keys(v || {}).length
    ? `HSRP: ${Object.entries(v).map(([g, h]) => `skupina ${g}, ${h.ip || 'bez virtuální IP'}, priorita ${h.priority}${h.preempt ? ', preempt' : ''}`).join('; ')}`
    : 'HSRP zrušeno'),
  dhcp6Server: setting('DHCPv6 pool'),
  dhcp6Relay: setting('DHCPv6 relay'),
  ndManaged: onOff('příznak M (adresa z DHCPv6)'),
  ndOther: onOff('příznak O (ostatní údaje z DHCPv6)'),
  ndNoAutoconfig: (v) => `SLAAC ${v ? 'vypnuto' : 'zapnuto'}`,
};

const PSEC = {
  enabled: onOff('port security'),
  max: (v) => `nejvýše ${v} MAC adres`,
  violation: (v) => `při porušení: ${v}`,
  sticky: onOff('sticky učení MAC'),
  static: (v) => `ručně zadané MAC: ${v.join(', ') || 'žádné'}`,
  stickyMacs: (v) => (v.length ? `uložené sticky MAC: ${v.join(', ')}` : 'sticky MAC smazány'),
};

const LINE_NAMES = { console: 'Konzole', vtyLow: 'VTY 0–4', vtyHigh: 'VTY 5–15' };
const LINE = {
  password: secret('heslo'),
  login: onOff('vyžadování hesla (login)'),
  loginLocal: onOff('přihlášení lokálním uživatelem'),
  execTimeout: (v) => (v ? `odhlášení po ${v[0]} min ${v[1]} s nečinnosti` : 'časový limit zrušen'),
  transport: setting('vzdálený přístup'),
  loggingSync: onOff('logging synchronous'),
};

// Změny v pojmenovaných položkách (VLAN, uživatelé, pooly).
function entries(before = {}, after = {}, { added, changed, removed }, out) {
  for (const [key, value] of Object.entries(after)) {
    if (!(key in before)) out.push({ text: added(key, value) });
    else if (!same(before[key], value)) out.push({ text: changed(key, value) });
  }
  for (const key of Object.keys(before)) if (!(key in after)) out.push({ text: removed(key) });
}

function interfaceChanges(a, b, out) {
  for (const i of sortedInterfaces(b)) {
    const old = a.interfaces[i.name];
    const port = i.name;
    const add = (text) => out.push({ port, text });
    if (!old) add('vytvořeno nové rozhraní');
    const prev = old || {};
    if (old) {
      for (const [field, say] of Object.entries(PORT)) {
        if (!same(old[field], i[field])) add(say(i[field]));
      }
      for (const [field, say] of Object.entries(PSEC)) {
        if (i.psec && !same(old.psec?.[field], i.psec[field])) add(say(i.psec[field]));
      }
    }
    if (!same([prev.ip, prev.mask], [i.ip, i.mask])) {
      if (i.ip) add(`IPv4 adresa ${i.ip}/${maskToPrefix(i.mask)}`);
      else if (prev.ip) add('IPv4 adresa odebrána');
    }
    if (!same(prev.ipv6 || [], i.ipv6)) {
      add(i.ipv6.length ? `IPv6 adresy ${i.ipv6.map((x) => `${x.address}/${x.prefix}`).join(', ')}` : 'IPv6 adresy odebrány');
    }
    const errBefore = a.runtime?.ports?.[port]?.errDisabled;
    const errAfter = b.runtime?.ports?.[port]?.errDisabled;
    if (errAfter && errAfter !== errBefore) add(`ZABLOKOVÁN (err-disabled): ${errAfter === 'bpduguard' ? 'BPDU Guard zachytil switch' : 'porušení port security'}`);
    else if (old && a.links[port] !== b.links[port]) add(`stav linky: ${b.links[port]}`);
  }
  for (const name of Object.keys(a.interfaces)) {
    if (!b.interfaces[name]) out.push({ text: `Rozhraní ${shortName(name)} odstraněno` });
  }
}

function serviceChanges(a, b, out) {
  entries(a.vlans, b.vlans, {
    added: (id, name) => `Vznikla VLAN ${id} (${name})`,
    changed: (id, name) => `VLAN ${id} se nově jmenuje ${name}`,
    removed: (id) => `VLAN ${id} smazána – její porty jsou teď neaktivní`,
  }, out);
  entries(a.users, b.users, {
    added: (n) => `Vytvořen uživatel ${n}`,
    changed: (n) => `Uživatel ${n} upraven`,
    removed: (n) => `Uživatel ${n} smazán`,
  }, out);
  const pool = (n, p) => [p.network && `síť ${p.network}/${maskToPrefix(p.mask)}`, p.gateway && `brána ${p.gateway}`,
    p.dns?.length && `DNS ${p.dns.join(', ')}`].filter(Boolean).join(', ') || 'zatím prázdný';
  entries(a.dhcp?.pools, b.dhcp?.pools, {
    added: (n, p) => `Vytvořen DHCP pool ${n} (${pool(n, p)})`,
    changed: (n, p) => `DHCP pool ${n}: ${pool(n, p)}`,
    removed: (n) => `DHCP pool ${n} smazán`,
  }, out);
  entries(a.dhcp6?.pools, b.dhcp6?.pools, {
    added: (n) => `Vytvořen DHCPv6 pool ${n}`,
    changed: (n) => `DHCPv6 pool ${n} upraven`,
    removed: (n) => `DHCPv6 pool ${n} smazán`,
  }, out);

  if (!same(a.dhcp?.excluded, b.dhcp?.excluded)) {
    out.push({ text: `DHCP nebude přidělovat: ${b.dhcp.excluded.map(([x, y]) => (x === y ? x : `${x}–${y}`)).join(', ') || 'žádná výjimka'}` });
  }
  if (a.dhcp?.enabled !== b.dhcp?.enabled) out.push({ text: onOff('Služba DHCP')(b.dhcp.enabled) });

  for (const key of ['routes', 'routes6']) {
    const text = (r) => `${r.net}/${r.mask ? maskToPrefix(r.mask) : r.prefix} přes ${[r.via, r.iface && shortName(r.iface)].filter(Boolean).join(' ')}`;
    const had = new Set((a[key] || []).map((r) => JSON.stringify(r)));
    const has = new Set((b[key] || []).map((r) => JSON.stringify(r)));
    (b[key] || []).filter((r) => !had.has(JSON.stringify(r))).forEach((r) => {
      const hidden = key === 'routes' && !b.installed.includes(`${r.net}/${maskToPrefix(r.mask)}`);
      out.push({ text: `Statická cesta ${text(r)}${hidden ? ' – zatím není ve směrovací tabulce' : ''}` });
    });
    (a[key] || []).filter((r) => !has.has(JSON.stringify(r))).forEach((r) => out.push({ text: `Odebrána cesta ${text(r)}` }));
  }

  if (a.stp && b.stp) {
    if (a.stp.mode !== b.stp.mode) out.push({ text: `Režim STP: ${b.stp.mode}` });
    if (!same(a.stp.priority, b.stp.priority)) {
      out.push({ text: `Priorita STP: ${Object.entries(b.stp.priority).map(([v, p]) => `VLAN ${v} = ${p}`).join(', ') || 'výchozí'}` });
    }
    if (a.stp.portfastDefault !== b.stp.portfastDefault) out.push({ text: onOff('PortFast na všech access portech')(b.stp.portfastDefault) });
    if (a.stp.bpduguardDefault !== b.stp.bpduguardDefault) out.push({ text: onOff('BPDU Guard na PortFast portech')(b.stp.bpduguardDefault) });
  }
  if (a.snoop && !same(a.snoop, b.snoop)) {
    out.push({ text: `DHCP snooping ${b.snoop.enabled ? 'zapnut' : 'vypnut'}, VLAN: ${vlans(b.snoop.vlans)}${b.snoop.option82 ? '' : ', bez option 82'}` });
  }
  if (a.dai && !same(a.dai, b.dai)) {
    out.push({ text: `ARP inspection na VLAN: ${vlans(b.dai.vlans)}${b.dai.validate.length ? `, kontroluje ${b.dai.validate.join(', ')}` : ''}` });
  }

  for (const [name, lease] of Object.entries(b.runtime?.leases || {})) {
    if (a.runtime?.leases?.[name]?.ip !== lease.ip) out.push({ port: name, text: `počítač dostal z DHCP adresu ${lease.ip}` });
  }
  for (const [name, client] of Object.entries(b.runtime?.v6 || {})) {
    if (!same(a.runtime?.v6?.[name]?.addresses, client.addresses)) out.push({ port: name, text: `počítač má IPv6 ${client.addresses.join(', ')} (${client.methods.join(' + ')})` });
  }
}

// Vrací seznam { text, port? }; port je plné jméno rozhraní.
export function describeChanges(a, b) {
  const out = [];
  for (const [field, say] of Object.entries(GLOBAL)) {
    if (!same(a[field], b[field])) out.push({ text: say(b[field]) });
  }
  for (const [key, line] of Object.entries(b.lines)) {
    for (const [field, say] of Object.entries(LINE)) {
      if (!same(a.lines[key][field], line[field])) out.push({ text: `${LINE_NAMES[key]}: ${say(line[field])}` });
    }
  }
  serviceChanges(a, b, out);
  interfaceChanges(a, b, out);
  if (!same(a.startupConfig, b.startupConfig)) {
    out.push({ text: b.startupConfig ? 'Konfigurace uložena – přežije restart' : 'Uložená konfigurace smazána' });
  }
  return out;
}

// Stejné změny na více portech sloučí do jednoho řádku.
export function groupChanges(changes) {
  const groups = new Map();
  for (const { port, text } of changes) {
    const key = port ? `port:${text}` : text;
    if (!groups.has(key)) groups.set(key, { text, ports: [] });
    if (port) groups.get(key).ports.push(shortName(port));
  }
  return [...groups.values()].map(({ text, ports }) => {
    if (!ports.length) return text;
    const names = ports.length > 4 ? `${ports[0]} … ${ports.at(-1)} (${ports.length} portů)` : ports.join(', ');
    return `${names}: ${text}`;
  });
}

const MODE_NAMES = {
  user: 'uživatelském režimu', priv: 'privilegovaném režimu', config: 'globální konfiguraci',
  if: 'konfiguraci rozhraní', ifrange: 'konfiguraci více rozhraní', line: 'konfiguraci linky',
  vlan: 'konfiguraci VLAN', dhcp: 'konfiguraci DHCP poolu', dhcp6: 'konfiguraci DHCPv6 poolu',
};

// Shrnutí jednoho zadaného řádku pro kartu "Co se právě stalo".
export function summarize({ before, after, command, failed, reloaded, modeBefore, mode, context, waiting }) {
  if (reloaded) {
    return {
      kind: 'change', lines: ['Zařízení se restartovalo a načetlo uloženou konfiguraci.', ...groupChanges(describeChanges(before, after))],
      note: 'Co nebylo uložené příkazem "copy running-config startup-config", je pryč.',
    };
  }
  const lines = groupChanges(describeChanges(before, after));
  const where = mode === 'if' || mode === 'ifrange'
    ? ` (${context.length > 3 ? `${context.length} rozhraní` : context.map(shortName).join(', ')})`
    : mode === 'vlan' ? ` (VLAN ${context.join(', ')})` : '';
  const moved = modeBefore.mode !== mode || !same(modeBefore.context, context)
    ? `Teď jsi v ${MODE_NAMES[mode]}${where}.` : null;
  if (lines.length) return { kind: 'change', lines, note: moved };
  if (failed) return { kind: 'error', lines: ['Příkaz se neprovedl, nic se nezměnilo.'], note: 'Důvod najdeš v konzoli.' };
  if (waiting) return { kind: 'info', lines: ['Zařízení čeká na tvoji odpověď v konzoli.'] };
  if (moved) return { kind: 'info', lines: [moved] };
  if (/^(do\s+)?sh/i.test(command)) return { kind: 'info', lines: ['Zobrazil jsi výpis. Nastavení se nemění.'] };
  if (/^(do\s+)?pi/i.test(command)) return { kind: 'info', lines: ['Ping: ! znamená odpověď, . znamená bez odpovědi.'] };
  return { kind: 'info', lines: ['Nic se nezměnilo – hodnota už mohla být nastavená.'] };
}
