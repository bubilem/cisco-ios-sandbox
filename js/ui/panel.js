// Pravá část: čelní panel, detail portu a přehledy. Vše se kreslí ze stavu zařízení.
import {
  MODELS, linkState, isPhysical, isSwitchport, isSubinterface, isTrunk, parentName, shortName,
  operSpeed, effectiveLinkLocal, sortedInterfaces, isPortChannel, portRuntime, portfastOn, bpduGuardOn,
  peerMac, secureMacs, channelMembers, memberFlag, logicalPorts, addressOf, isSwitch, tagsOf,
} from '../core/device.js';
import { routingTable, routingTable6, describeRoute } from '../core/routing.js';
import { poolCounts } from '../core/dhcp.js';
import { hsrpGroups, snoopingBindings, threatStatus } from '../core/lan.js';
import { formatVlanList } from '../core/parser.js';
import { vlanIds, accessPorts } from '../commands/vlan.js';
import { maskToPrefix } from '../core/net.js';
import { runningConfig } from '../core/runconfig.js';

// Bezpečné vytváření prvků – texty od uživatele se nikdy nevkládají jako HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

function stateClass(device, i) {
  const st = linkState(device, i);
  if (device.runtime?.ports[i.name]?.errDisabled) return 'err';
  if (i.shutdown) return 'admin';
  if (st.up) return 'up';
  return i.cable ? 'waiting' : 'off';
}

const badge = (device, i) => {
  const st = linkState(device, i);
  const err = device.runtime?.ports[i.name]?.errDisabled ? ' (err-disabled)' : '';
  return el('span', { className: `badge ${stateClass(device, i)}` }, `${st.status} / ${st.protocol}${err}`);
};

function ipText(device, i) {
  const a = addressOf(device, i);
  if (a) return `${a.ip}/${maskToPrefix(a.mask)}${i.ipDhcp ? ' (DHCP)' : ''}`;
  return i.ipDhcp ? 'DHCP (čeká)' : '—';
}

// Barva VLAN: výchozí VLAN 1 je bez barvy, ostatní mají stálý odstín podle čísla.
const PEERS = {
  pc: 'Počítač', switch: 'Switch', rogue: 'Falešný DHCP server', attacker: 'Útočník (ARP spoofing)',
};

const vlanColor = (id) => (id === 1 ? 'var(--off)' : `hsl(${(id * 47) % 360} 75% 62%)`);

function vlanTag(i) {
  const trunk = isTrunk(i);
  const text = i.channelGroup ? `Po${i.channelGroup.id}` : trunk ? 'T' : String(i.accessVlan);
  const tag = el('span', { className: `vlan-tag${trunk ? ' trunk' : ''}` }, text);
  if (!trunk) tag.style.setProperty('--vlan', vlanColor(i.accessVlan));
  return tag;
}

// Hodnoty, které se v detailu skrývají, dokud je uživatel nezmění.
const DEFAULTS = {
  Popis: ['—'], 'IPv4 adresa': ['—'], 'IPv6 adresy': ['—'], 'IPv6 link-local': ['—'],
  'Režim portu': ['dynamic auto (výchozí)'], 'Access VLAN': ['1 (default)'], 'Voice VLAN': ['—'],
  'Nativní VLAN': ['1 (default)'], 'Povolené VLAN': ['všechny'], DTP: ['zapnuto'], PortFast: ['vypnuto'],
  'BPDU Guard': ['vypnuto'], EtherChannel: ['—'], 'Port security': ['vypnuto'], Duplex: ['auto'],
  'DHCP snooping port': ['nedůvěryhodný'], 'ARP inspection port': ['nedůvěryhodný'],
};
const isDefault = (label, text) => label === 'MAC adresa'
  || (label === 'Rychlost' && text.startsWith('auto'))
  || Boolean(DEFAULTS[label]?.includes(text));

export function createPanel(root, onAction) {
  let device = null;
  let selected = null;
  let tab = 'interfaces';
  let previous = new Map();
  let flashing = new Set();
  let summary = null;
  let pulsing = new Set();
  let showAll = false;

  // visible určuje, které řádky se ukážou; změny se sledují u všech.
  const list = (key, pairs, visible = () => true) => el('dl', {}, ...pairs.flatMap(([label, value]) => {
    const id = `${key}:${label}`;
    const text = String(value);
    if (previous.has(id) && previous.get(id) !== text) flashing.add(id);
    previous.set(id, text);
    if (!visible(label, text) && !flashing.has(id)) return [];
    return [el('dt', {}, label), el('dd', { className: flashing.has(id) ? 'changed' : '' }, text)];
  }));

  const select = (name) => {
    selected = name;
    flashing = new Set();
    render();
  };

  function port(i) {
    const classes = ['port', stateClass(device, i), i.cable && 'cabled', i.name === selected && 'selected',
      device.type === 'router' && 'router-port', pulsing.has(i.name) && 'pulse'].filter(Boolean).join(' ');
    return el('button', {
      className: classes, title: `${i.name}: ${linkState(device, i).status}`,
      onclick: () => select(i.name),
    }, el('span', { className: 'led' }), el('span', { className: 'jack' }), device.type === 'switch' ? shortName(i.name).replace('0/', ' ')
      : device.type === 'l3switch' ? shortName(i.name).slice(2) : shortName(i.name),
    isSwitchport(device, i.name) && vlanTag(i),
    i.routed && el('span', { className: 'vlan-tag trunk' }, 'L3'));
  }

  function faceplate() {
    const physical = sortedInterfaces(device).filter((i) => isPhysical(i.name));
    const groups = [...new Set(physical.map((i) => i.name.replace(/\d+$/, '')))]
      .map((kind) => el('div', { className: 'port-group' }, ...physical.filter((i) => i.name.replace(/\d+$/, '') === kind).map(port)));
    const legend = [['up', 'aktivní'], ['waiting', 'kabel, ale linka dole'], ['admin', 'shutdown'], ['err', 'err-disabled'], ['off', 'bez kabelu']]
      .map(([c, text]) => el('span', { className: c }, el('i', { className: 'led' }), text));
    return el('div', { className: 'card' },
      el('h2', {}, device.hostname, ' ', el('small', {}, `${MODELS[device.type].label} · ${MODELS[device.type].model}`)),
      el('div', { className: 'faceplate' }, ...groups),
      el('div', { className: 'legend' }, ...legend,
        isSwitch(device) && el('span', {}, 'číslo pod portem = access VLAN, T = trunk, L3 = směrovaný port')));
  }

  function detail() {
    const i = device.interfaces[selected];
    if (!i) return el('div', { className: 'card muted' }, 'Klikni na port nebo na řádek v tabulce a uvidíš jeho nastavení.');
    const physical = isPhysical(i.name);
    const switched = isSwitchport(device, i.name);
    const ll = effectiveLinkLocal(i);
    const rows = [
      ['Popis', i.description || '—'],
      ['IPv4 adresa', ipText(device, i)],
      ['IPv6 adresy', i.ipv6.map((a) => `${a.address}/${a.prefix}`).join(', ') || '—'],
      ['IPv6 link-local', ll || '—'],
      ['MAC adresa', i.mac],
    ];
    if (physical && !i.name.startsWith('Serial')) {
      rows.push(['Rychlost', i.speed === 'auto' ? `auto (${operSpeed(i)})` : operSpeed(i)], ['Duplex', i.duplex]);
    }
    if (isSwitchport(device, i.name)) {
      const vlanName = (id) => `${id} (${device.vlans[id] || 'neexistuje'})`;
      rows.splice(1, 3,
        ['Režim portu', { access: 'access', trunk: 'trunk' }[i.swMode] || i.swMode || 'dynamic auto (výchozí)'],
        ['Access VLAN', vlanName(i.accessVlan)],
        ['Voice VLAN', i.voiceVlan ? vlanName(i.voiceVlan) : '—'],
        ['Nativní VLAN', vlanName(i.nativeVlan)],
        ['Povolené VLAN', i.allowedVlans ? formatVlanList(i.allowedVlans) || 'žádné' : 'všechny'],
        ['DTP', i.nonegotiate || i.swMode === 'access' ? 'vypnuto' : 'zapnuto']);
      rows.push(
        ['PortFast', portfastOn(device, i) ? 'zapnuto' : 'vypnuto'],
        ['BPDU Guard', bpduGuardOn(device, i) ? 'zapnuto' : 'vypnuto'],
        ['EtherChannel', i.channelGroup ? `skupina ${i.channelGroup.id}, režim ${i.channelGroup.mode}, stav ${memberFlag(device, i)}` : '—'],
      );
      if (physical) {
        const rt = portRuntime(device, i.name);
        rows.push(['Port security', i.psec.enabled
          ? `zapnuto · max ${i.psec.max} · ${i.psec.violation}${i.psec.sticky ? ' · sticky' : ''} · porušení ${rt.violations}`
          : 'vypnuto']);
        if (i.psec.enabled) rows.push(['Bezpečné MAC', secureMacs(device, i).map((m) => m.mac).join(', ') || '—']);
        if (i.cable) rows.push(['Připojeno', i.peer === 'switch' ? 'sousední switch (posílá BPDU)' : `${PEERS[i.peer || 'pc'].toLowerCase()} ${peerMac(i)}`]);
        rows.push(['DHCP snooping port', i.snoopTrust ? 'důvěryhodný' : 'nedůvěryhodný'], ['ARP inspection port', i.arpTrust ? 'důvěryhodný' : 'nedůvěryhodný']);
      }
    }
    const lease = device.runtime?.leases?.[i.name];
    if (lease) rows.push(['Počítač za rozhraním', `${lease.ip} (z poolu ${lease.pool})`]);
    const v6 = device.runtime?.v6?.[i.name];
    if (v6) rows.push(['Počítač – IPv6', `${v6.addresses.join(', ')} (${v6.methods.join(' + ')})`]);
    for (const g of hsrpGroups(device).filter((x) => x.iface === i.name)) {
      rows.push([`HSRP skupina ${g.group}`, `${g.ip || 'bez virtuální IP'} · ${g.state} · priorita ${g.priority}${g.preempt ? ' · preempt' : ''}`]);
    }
    if (i.helpers?.length) rows.push(['Helper address', i.helpers.join(', ')]);
    if (isSubinterface(i.name)) {
      const e = i.encapsulation;
      rows.push(['802.1Q VLAN', e ? `${e.vlan}${e.native ? ' (nativní)' : ''}` : 'nenastaveno'], ['Nadřazené rozhraní', parentName(i.name)]);
    }
    return el('div', { className: 'card' },
      el('h3', {}, i.name, ' ', badge(device, i)),
      list(i.name, rows, (label, text) => showAll || !isDefault(label, text)),
      !showAll && rows.every(([label, value]) => isDefault(label, String(value)))
        && el('p', { className: 'muted' }, 'Port má výchozí nastavení.'),
      el('button', {
        className: 'link', onclick: () => { showAll = !showAll; flashing = new Set(); render(); },
      }, showAll ? 'Ukázat jen nastavené' : 'Zobrazit vše'),
      physical && el('div', { className: 'actions' },
        action(i.name, 'cable', i.cable ? 'Odpojit kabel' : 'Připojit kabel'),
        switched && i.cable && i.peer !== 'switch' && action(i.name, 'new-pc', 'Jiný počítač (nová MAC)'),
        switched && i.cable && i.peer !== 'switch' && i.peerMac && action(i.name, 'original-pc', 'Vrátit původní počítač')),
      switched && physical && i.cable && el('div', { className: 'actions' },
        el('span', { className: 'muted' }, 'Na druhé straně kabelu:'),
        ...Object.entries(PEERS).map(([kind, label]) => {
          const button = action(i.name, `peer:${kind}`, label);
          if ((i.peer || 'pc') === kind) button.className = 'chosen';
          return button;
        })),
      switched && physical && threatStatus(device, i) && el('p', { className: 'warning' }, threatStatus(device, i)),
      portRuntime(device, i.name).errDisabled && el('p', { className: 'muted' },
        'Port obnovíš příkazy shutdown a no shutdown, nejdřív ale odstraň příčinu.'));
  }

  function action(name, kind, label) {
    return el('button', { onclick: () => onAction(name, kind) }, label);
  }

  function stpView() {
    const groups = sortedInterfaces(device).filter((i) => isPortChannel(i.name));
    const priorities = Object.entries(device.stp.priority).map(([v, p]) => `VLAN ${v}: ${p}`).join(', ');
    return el('div', {},
      list('stp', [
        ['Režim STP', device.stp.mode],
        ['Priorita', priorities || '32768 (výchozí)'],
        ['PortFast default', device.stp.portfastDefault ? 'zapnuto' : 'vypnuto'],
        ['BPDU Guard default', device.stp.bpduguardDefault ? 'zapnuto' : 'vypnuto'],
      ]),
      el('h3', { className: 'section' }, 'EtherChannel'),
      groups.length
        ? list('channels', groups.map((po) => [
          `${shortName(po.name)} (${linkState(device, po).up ? 'v provozu' : 'dole'})`,
          channelMembers(device, Number(po.name.replace('Port-channel', '')))
            .map((m) => `${shortName(m.name)} ${m.channelGroup.mode} (${memberFlag(device, m)})`).join(', ') || 'bez portů',
        ]))
        : el('p', { className: 'muted' }, 'Žádný EtherChannel.'),
      el('p', { className: 'muted' }, 'P = ve svazku, D = linka dole, s = neshodné nastavení, I = soused nevyjednává. Počítá se s tím, že sousední switch je nastaven správně.'));
  }

  function summaryCard() {
    if (!summary) {
      return el('div', { className: 'card summary info' }, el('h3', {}, 'Co se právě stalo'),
        el('p', { className: 'muted' }, 'Zadej příkaz a tady uvidíš, co v zařízení změnil.'));
    }
    const shown = summary.lines.slice(0, 7);
    return el('div', { className: `card summary ${summary.kind}` },
      el('h3', {}, 'Co se právě stalo'),
      el('ul', {}, ...shown.map((line) => el('li', {}, line))),
      summary.lines.length > shown.length && el('p', { className: 'muted' }, `… a dalších ${summary.lines.length - shown.length} změn`),
      summary.note && el('p', { className: 'muted' }, summary.note));
  }

  function interfacesTable() {
    const rows = sortedInterfaces(device).map((i) => el('tr', { onclick: () => select(i.name) },
      el('td', {}, shortName(i.name)), el('td', {}, badge(device, i)), el('td', {}, ipText(device, i)), el('td', {}, i.description)));
    const head = el('tr', {}, ...['Rozhraní', 'Stav / protokol', 'IPv4', 'Popis'].map((h) => el('th', {}, h)));
    return el('table', {}, el('thead', {}, head), el('tbody', {}, ...rows));
  }

  function vlanView() {
    const head = el('tr', {}, ...['VLAN', 'Název', 'Porty (access / voice)', 'IP (SVI)'].map((h) => el('th', {}, h)));
    const rows = vlanIds(device).map((id) => {
      const dot = el('i', { className: 'dot' });
      dot.style.background = vlanColor(id);
      const svi = device.interfaces[`Vlan${id}`];
      return el('tr', {}, el('td', {}, dot, String(id)), el('td', {}, device.vlans[id]),
        el('td', {}, accessPorts(device, id).map((i) => shortName(i.name)).join(', ') || '—'),
        el('td', {}, svi ? ipText(device, svi) : '—'));
    });
    const trunks = sortedInterfaces(device).filter((i) => isSwitchport(device, i.name) && isTrunk(i));
    return el('div', {},
      el('table', {}, el('thead', {}, head), el('tbody', {}, ...rows)),
      el('h3', { className: 'section' }, 'Trunky'),
      trunks.length
        ? list('trunks', trunks.map((i) => [shortName(i.name),
          `nativní ${i.nativeVlan} · povolené ${i.allowedVlans ? formatVlanList(i.allowedVlans) || 'žádné' : 'všechny'}${linkState(device, i).up ? '' : ' · linka dole'}`]))
        : el('p', { className: 'muted' }, 'Žádný port není nastaven jako trunk.'));
  }

  function securityView() {
    const yes = (v) => (v ? 'ano' : 'ne');
    const line = (l) => [
      l.password ? 'heslo nastaveno' : 'bez hesla',
      l.loginLocal ? 'login local' : l.login ? 'login' : 'bez přihlášení',
      l.transport && `transport ${l.transport}`,
      l.execTimeout && `timeout ${l.execTimeout[0]}m ${l.execTimeout[1]}s`,
    ].filter(Boolean).join(' · ');
    const secured = logicalPorts(device).filter((i) => i.psec?.enabled)
      .map((i) => [`Port security ${shortName(i.name)}`, `max ${i.psec.max} · ${i.psec.violation} · porušení ${portRuntime(device, i.name).violations}`]);
    return list('security', [
      ...secured,
      ...(isSwitch(device) ? [
        ['DHCP snooping', device.snoop.enabled ? `zapnuto, VLAN ${formatVlanList(device.snoop.vlans) || '—'}` : 'vypnuto'],
        ['Vazby snoopingu', snoopingBindings(device).map((b) => `${shortName(b.iface)} ${b.ip}`).join(', ') || '—'],
        ['ARP inspection', device.dai.vlans.length ? `VLAN ${formatVlanList(device.dai.vlans)}` : 'vypnuto'],
      ] : []),
      ['Enable secret', yes(device.enableSecret)],
      ['Enable password', yes(device.enablePassword)],
      ['Šifrování hesel', yes(device.passwordEncryption)],
      ['Min. délka hesla', device.minPasswordLength ?? '—'],
      ['Konzole', line(device.lines.console)],
      ['VTY 0–4', line(device.lines.vtyLow)],
      ...(isSwitch(device) ? [['VTY 5–15', line(device.lines.vtyHigh)]] : []),
      ['Uživatelé', Object.keys(device.users).join(', ') || '—'],
      ['Doménové jméno', device.domainName || '—'],
      ['RSA klíče', device.rsaBits ? `${device.rsaBits} bitů` : '—'],
      ['SSH', device.rsaBits ? `zapnuto, verze ${device.sshVersion === 2 ? '2.0' : '1.99'}` : 'vypnuto'],
      ['Banner MOTD', device.banner || '—'],
    ]);
  }

  function routingView() {
    if (device.type === 'switch') {
      return list('routing', [['Default gateway', device.defaultGateway || '—'], ['Uložená konfigurace', device.startupConfig ? 'ano' : 'ne']]);
    }
    const table = (routes) => el('table', {}, el('tbody', {}, ...routes.map((r) => el('tr', {},
      el('td', {}, r.prefix === 0 ? `${r.code}*` : r.code), el('td', {}, `${r.network}/${r.prefix}`), el('td', {}, describeRoute({ ...r, ad: r.ad ?? 0 }))))));
    const v4 = routingTable(device);
    const v6 = routingTable6(device);
    const configured = device.routes.length + device.routes6.length;
    const installed = [...v4, ...v6].filter((r) => r.code === 'S').length;
    return el('div', {},
      list('routing', [
        ...(device.type === 'l3switch' ? [['IP routing', device.ipRouting ? 'zapnuto' : 'vypnuto – switch zatím nesměruje']] : []),
        ['IPv6 unicast-routing', device.ipv6Routing ? 'zapnuto' : 'vypnuto'], ['Nastavené statické cesty', configured],
      ]),
      el('h3', { className: 'section' }, 'IPv4'),
      v4.length ? table(v4) : el('p', { className: 'muted' }, 'Tabulka je prázdná – nastav IP adresu a zapni rozhraní s kabelem.'),
      v6.length ? el('h3', { className: 'section' }, 'IPv6') : null,
      v6.length ? table(v6) : null,
      configured > installed && el('p', { className: 'muted' }, 'Některé statické cesty v tabulce nejsou: next hop není dosažitelný, rozhraní je dole nebo existuje lepší cesta.'));
  }

  function dhcpView() {
    const pools = Object.entries(device.dhcp.pools);
    const leases = Object.entries(device.runtime.leases || {});
    return el('div', {},
      list('dhcp', [
        ['Služba DHCP', device.dhcp.enabled ? 'zapnuta' : 'vypnuta'],
        ['Vyloučené adresy', device.dhcp.excluded.map(([a, b]) => (a === b ? a : `${a} – ${b}`)).join(', ') || '—'],
        ...pools.map(([name, p]) => [`Pool ${name}`, [
          p.network ? `${p.network}/${maskToPrefix(p.mask)}` : 'bez sítě', p.gateway && `brána ${p.gateway}`,
          p.dns.length && `DNS ${p.dns.join(', ')}`, `přiděleno ${poolCounts(device, name).leased}`,
        ].filter(Boolean).join(' · ')]),
      ]),
      el('h3', { className: 'section' }, 'Přidělené adresy'),
      leases.length
        ? el('table', {}, el('tbody', {}, ...leases.map(([name, l]) => el('tr', { onclick: () => select(name) },
          el('td', {}, l.ip), el('td', {}, l.mac), el('td', {}, shortName(name))))))
        : el('p', { className: 'muted' }, 'Žádné. Počítač dostane adresu, když je LAN rozhraní aktivní a existuje pool pro jeho síť.'),
      el('h3', { className: 'section' }, 'IPv6 klienti (SLAAC / DHCPv6)'),
      Object.keys(device.runtime.v6 || {}).length
        ? list('v6', Object.entries(device.runtime.v6).map(([name, c]) => [shortName(name),
          `${c.addresses.join(', ')} · ${c.methods.join(' + ')}${c.dns.length ? ` · DNS ${c.dns.join(', ')}` : ''}`]))
        : el('p', { className: 'muted' }, 'Žádní. Je potřeba ipv6 unicast-routing a aktivní rozhraní s IPv6 adresou /64.'));
  }

  const TABS = {
    interfaces: ['Rozhraní', interfacesTable],
    vlan: ['VLAN', vlanView, 'switch'],
    stp: ['STP a EtherChannel', stpView, 'switch'],
    dhcp: ['DHCP', dhcpView, 'routing'],
    security: ['Bezpečnost', securityView],
    routing: ['Směrování', routingView],
    running: ['running-config', () => el('pre', {}, runningConfig(device))],
  };

  function render() {
    const scroll = root.scrollTop;
    if (TABS[tab][2] && !tagsOf(device).includes(TABS[tab][2])) tab = 'interfaces';
    const buttons = Object.entries(TABS).filter(([, t]) => !t[2] || tagsOf(device).includes(t[2])).map(([key, [label]]) => el('button', {
      className: key === tab ? 'active' : '',
      onclick: () => { tab = key; flashing = new Set(); render(); },
    }, label));
    root.replaceChildren(summaryCard(), faceplate(), detail(),
      el('div', { className: 'tabs' }, ...buttons),
      el('div', { className: 'card' }, TABS[tab][1]()));
    root.scrollTop = scroll;
  }

  return {
    show(next) {
      device = next;
      selected = null;
      summary = null;
      pulsing = new Set();
      previous = new Map();
      flashing = new Set();
      render();
    },
    // Po příkazu: přepne detail na právě konfigurovaný port a zvýrazní změny.
    update(focus, { ports = [], summary: next = null } = {}) {
      if (focus && focus !== selected) selected = focus;
      if (next) summary = next;
      pulsing = new Set(ports);
      flashing = new Set();
      render();
      pulsing = new Set();
      if (next?.kind === 'change') root.scrollTop = 0;
    },
  };
}
