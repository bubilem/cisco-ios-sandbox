// Model zařízení – jediný zdroj pravdy pro konzoli i vizualizaci.
import { linkLocalFromMac } from './net.js';

export const MODELS = {
  switch: {
    type: 'switch', model: 'WS-C2960-24TT-L', label: 'Catalyst 2960', hostname: 'Switch',
    version: '15.0(2)SE4', image: 'c2960-lanbasek9-mz.150-2.SE4.bin',
  },
  router: {
    type: 'router', model: 'ISR4321/K9', label: 'ISR 4321', hostname: 'Router',
    version: '16.9.4', image: 'isr4300-universalk9.16.09.04.SPA.bin',
  },
  l3switch: {
    type: 'l3switch', model: 'WS-C3650-24PS', label: 'Catalyst 3650 (L3)', hostname: 'Switch',
    version: '16.9.4', image: 'cat3k_caa-universalk9.16.09.04.SPA.bin',
  },
};

// Vlastnosti typu zařízení; podle nich se zpřístupňují příkazy.
const TAGS = { switch: ['switch'], router: ['router', 'routing'], l3switch: ['switch', 'l3', 'routing'] };
export const tagsOf = (device) => TAGS[device.type];
export const isSwitch = (device) => device.type !== 'router';

const mac = (n) => `00d0.bc4a.${n.toString(16).padStart(4, '0')}`;

export const kindOf = (name) => name.replace(/[\d/.]+$/, '');
export const isPhysical = (name) => /^(FastEthernet|GigabitEthernet|Serial)[\d/]+$/.test(name);
export const isSubinterface = (name) => name.includes('.');
export const parentName = (name) => name.split('.')[0];
export const isPortChannel = (name) => name.startsWith('Port-channel');
export const isSwitchport = (device, name) => isSwitch(device)
  && (isPhysical(name) || isPortChannel(name)) && !device.interfaces[name]?.routed;

const TYPE_ORDER = ['Port-channel', 'FastEthernet', 'GigabitEthernet', 'Serial', 'Loopback', 'Vlan'];
const rank = (name) => TYPE_ORDER.findIndex((t) => name.startsWith(t));
export const sortedInterfaces = (device) => Object.values(device.interfaces)
  .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'en', { numeric: true }));

export const switchportDefaults = () => ({
  swMode: null, accessVlan: 1, voiceVlan: null, nativeVlan: 1, allowedVlans: null, nonegotiate: false,
  snoopTrust: false, snoopRate: null, arpTrust: false,
  portfast: null, bpduguard: null, stpCost: null, stpPriority: null, channelGroup: null,
  psec: { enabled: false, max: 1, violation: 'shutdown', sticky: false, static: [], stickyMacs: [] },
});

// Nastavení, která musí mít všechny porty jednoho EtherChannelu stejná.
export const SWITCHPORT_FIELDS = ['swMode', 'accessVlan', 'nativeVlan', 'allowedVlans'];
const defaultDhcp = () => ({ enabled: true, excluded: [], pools: {} });

// Platná IPv4 adresa rozhraní: nastavená ručně, nebo získaná přes DHCP.
export function addressOf(device, iface) {
  if (iface.ip) return { ip: iface.ip, mask: iface.mask };
  return (iface.ipDhcp && device.runtime?.client?.[iface.name]) || null;
}

const defaultSnoop = () => ({ enabled: false, vlans: [], option82: true });
const defaultDai = () => ({ vlans: [], validate: [] });
const defaultStp = () => ({ mode: 'pvst', priority: {}, portfastDefault: false, bpduguardDefault: false });

// Provozní stav portu (není součástí konfigurace, restart ho smaže).
export function portRuntime(device, name) {
  device.runtime ||= { ports: {} };
  return (device.runtime.ports[name] ||= {
    errDisabled: null, learned: null, secure: [], violations: 0, lastViolation: null, lastSource: null,
  });
}

export const peerMac = (iface) => iface.peerMac
  || `0050.7966.${(0x6800 + parseInt(iface.mac.slice(-4), 16)).toString(16)}`;
export const accessVlanOf = (iface) => (iface.swMode === 'trunk' ? iface.nativeVlan : iface.accessVlan);

export const portfastOn = (device, i) => i.portfast ?? (device.stp.portfastDefault && i.swMode !== 'trunk');
export const bpduGuardOn = (device, i) => i.bpduguard ?? (device.stp.bpduguardDefault && portfastOn(device, i));
export const stpCost = (i) => i.stpCost ?? (isPortChannel(i.name) ? 12 : i.name.startsWith('Fast') ? 19 : 4);

export function secureMacs(device, iface) {
  const rows = (macs, kind) => macs.map((mac) => ({ mac, kind }));
  return [...rows(iface.psec.static, 'static'), ...rows(iface.psec.stickyMacs, 'sticky'),
    ...rows(portRuntime(device, iface.name).secure, 'dynamic')];
}

export const protocolOf = (mode) => (['active', 'passive'].includes(mode) ? 'lacp' : mode === 'on' ? 'on' : 'pagp');
export const channelMembers = (device, id) => sortedInterfaces(device).filter((i) => i.channelGroup?.id === id);

// P = ve svazku, D = linka dole, s = neshodné nastavení, I = soused nevyjednává.
// Předpokládá se, že sousední switch má svou stranu EtherChannelu nastavenou správně.
export function memberFlag(device, iface) {
  if (!linkState(device, iface).up) return 'D';
  const po = device.interfaces[`Port-channel${iface.channelGroup.id}`];
  if (po && SWITCHPORT_FIELDS.some((f) => JSON.stringify(po[f]) !== JSON.stringify(iface[f]))) return 's';
  if (iface.channelGroup.mode !== 'on' && iface.peer !== 'switch') return 'I';
  return 'P';
}

// Vybraná rozhraní; u Port-channelu i jeho členské porty.
export function withMembers(device, names) {
  const list = names.flatMap((name) => {
    const own = device.interfaces[name];
    if (!own) return [];
    return isPortChannel(name) ? [own, ...channelMembers(device, Number(name.replace('Port-channel', '')))] : [own];
  });
  return [...new Set(list)];
}

// Porty z pohledu L2: členy svazku zastupuje jejich Port-channel.
export const logicalPorts = (device) => sortedInterfaces(device).filter((i) => isSwitchport(device, i.name)
  && !(i.channelGroup && ['P', 'D', 's'].includes(memberFlag(device, i))));

// Operační režim portu. Bez souseda se dynamické režimy DTP chovají jako access.
export const isTrunk = (iface) => iface.swMode === 'trunk';

export function carriesVlan(iface, id) {
  if (iface.routed) return false;
  if (isTrunk(iface)) return !iface.allowedVlans || iface.allowedVlans.includes(id);
  return iface.accessVlan === id || iface.voiceVlan === id;
}

// Doplní pole, která ve starší uložené verzi chyběla.
export function normalize(device) {
  if (!device) return device;
  device.vlans ||= { 1: 'default' };
  device.stp ||= defaultStp();
  device.ipRouting ||= false;
  device.routes ||= [];
  device.dhcp6 ||= { pools: {} };
  device.snoop ||= defaultSnoop();
  device.dai ||= defaultDai();
  device.routes6 ||= [];
  device.dhcp ||= defaultDhcp();
  device.runtime ||= { ports: {} };
  device.runtime.leases ||= {};
  device.runtime.client ||= {};
  for (const [name, iface] of Object.entries(device.interfaces)) {
    if (!isSwitchport(device, name)) continue;
    for (const [k, v] of Object.entries(switchportDefaults())) if (iface[k] === undefined) iface[k] = v;
  }
  if (device.startupConfig) normalize(device.startupConfig);
  return device;
}

export function shortName(name) {
  return name.replace(/^FastEthernet/, 'Fa').replace(/^GigabitEthernet/, 'Gi')
    .replace(/^Serial/, 'Se').replace(/^Loopback/, 'Lo').replace(/^Port-channel/, 'Po');
}

export function createInterface(device, name) {
  const index = Object.keys(device.interfaces).length + 1;
  const routed = device.type === 'router' && !isSubinterface(name);
  const iface = {
    name, mac: mac(index), description: '',
    shutdown: (routed && !name.startsWith('Loopback')) || name === 'Vlan1' ? true : false,
    cable: false, speed: 'auto', duplex: 'auto',
    ip: null, mask: null, ipDhcp: false,
    ipv6: [], linkLocal: null, ipv6Enabled: false,
  };
  if (isSwitchport(device, name)) Object.assign(iface, switchportDefaults());
  if (isSubinterface(name)) Object.assign(iface, { encapsulation: null, mac: device.interfaces[parentName(name)].mac });
  device.interfaces[name] = iface;
  return iface;
}

const emptyLine = () => ({
  password: null, login: false, loginLocal: false, execTimeout: null,
  transport: null, loggingSync: false,
});

export function createDevice(type) {
  const info = MODELS[type];
  const device = {
    type, hostname: info.hostname,
    enableSecret: null, enablePassword: null,
    passwordEncryption: false, minPasswordLength: null,
    banner: null, domainName: null, domainLookup: true,
    users: {}, rsaBits: null, sshVersion: null, sshTimeout: null, sshRetries: null,
    loginBlock: null, defaultGateway: null, ipv6Routing: false,
    lines: { console: emptyLine(), vtyLow: emptyLine(), vtyHigh: emptyLine() },
    interfaces: {}, startupConfig: null, vlans: { 1: 'default' }, stp: defaultStp(), runtime: { ports: {}, leases: {}, client: {} },
    ipRouting: false, routes: [], routes6: [], dhcp: defaultDhcp(),
    dhcp6: { pools: {} }, snoop: defaultSnoop(), dai: defaultDai(),
  };
  const l3Names = [...Array.from({ length: 24 }, (_, i) => `GigabitEthernet1/0/${i + 1}`),
    ...Array.from({ length: 4 }, (_, i) => `GigabitEthernet1/1/${i + 1}`), 'Vlan1'];
  const names = type === 'l3switch' ? l3Names : type === 'switch'
    ? [...Array.from({ length: 24 }, (_, i) => `FastEthernet0/${i + 1}`),
      'GigabitEthernet0/1', 'GigabitEthernet0/2', 'Vlan1']
    : ['GigabitEthernet0/0/0', 'GigabitEthernet0/0/1', 'Serial0/1/0', 'Serial0/1/1'];
  names.forEach((n) => createInterface(device, n));
  return device;
}

// Stav linky: status (L1) a protocol (L2), stejně jako v "show ip interface brief".
export function linkState(device, iface) {
  if (iface.shutdown) return { status: 'administratively down', protocol: 'down', up: false };
  if (device.runtime?.ports[iface.name]?.errDisabled) return { status: 'down', protocol: 'down', up: false };
  let up = iface.cable;
  if (isPortChannel(iface.name)) {
    const id = Number(iface.name.replace('Port-channel', ''));
    up = channelMembers(device, id).some((m) => memberFlag(device, m) === 'P');
  }
  if (iface.name.startsWith('Loopback')) up = true;
  if (iface.name.startsWith('Vlan')) {
    const id = Number(iface.name.slice(4));
    up = Boolean(device.vlans[id]) && Object.values(device.interfaces)
      .some((i) => isPhysical(i.name) && i.cable && !i.shutdown && carriesVlan(i, id));
  }
  if (isSubinterface(iface.name)) {
    up = Boolean(iface.encapsulation) && linkState(device, device.interfaces[parentName(iface.name)]).up;
  }
  return { status: up ? 'up' : 'down', protocol: up ? 'up' : 'down', up };
}

export function effectiveLinkLocal(iface) {
  const enabled = iface.ipv6Enabled || iface.ipv6.length > 0 || iface.linkLocal;
  return enabled ? iface.linkLocal || linkLocalFromMac(iface.mac) : null;
}

export function operSpeed(iface) {
  if (iface.speed !== 'auto') return `${iface.speed}Mb/s`;
  if (iface.name.startsWith('Serial')) return '1544Kb/s';
  return iface.name.startsWith('FastEthernet') ? '100Mb/s' : '1000Mb/s';
}
