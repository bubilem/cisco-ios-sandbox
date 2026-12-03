// VLAN databáze, switchport a související výpisy.
import {
  linkState, isSwitchport, isTrunk, carriesVlan, shortName, logicalPorts, withMembers,
} from '../core/device.js';
import { formatVlanList } from '../core/parser.js';

const RESERVED = [1002, 1003, 1004, 1005];
const INVALID = "% Invalid input detected at '^' marker.";

export const defaultVlanName = (id) => `VLAN${String(id).padStart(4, '0')}`;
export const vlanIds = (device) => Object.keys(device.vlans).map(Number).sort((a, b) => a - b);
const switchports = logicalPorts;
export const accessPorts = (device, id) => switchports(device)
  .filter((i) => !isTrunk(i) && (i.accessVlan === id || i.voiceVlan === id));
export const activeTrunks = (device) => switchports(device).filter((i) => isTrunk(i) && linkState(device, i).up);

function createVlan(device, id) {
  device.vlans[id] ||= defaultVlanName(id);
  device.vlanDatDeleted = false;
}

function enterVlan(s, { ids }) {
  if (ids.some((id) => RESERVED.includes(id))) return s.print('% Default VLANs 1002-1005 may not be modified.');
  if (Object.keys(s.device.vlans).length + ids.length > 255) return s.print('% Too many VLANs for this platform.');
  ids.forEach((id) => createVlan(s.device, id));
  return s.setMode('vlan', ids);
}

function removeVlan(s, { ids }) {
  for (const id of ids) {
    if (id === 1 || RESERVED.includes(id)) s.print(`%Default VLAN ${id} may not be deleted.`);
    else delete s.device.vlans[id];
  }
  s.device.vlanDatDeleted = false;
}

function setName(s, { name }) {
  const [id, more] = s.context;
  if (id === 1) return s.print('%Default VLAN 1 may not have its name changed.');
  if (more) return s.print('% A name can be set only for a single VLAN.');
  const value = name.slice(0, 32);
  if (vlanIds(s.device).some((o) => o !== id && s.device.vlans[o] === value)) {
    return s.print(`%VLAN name ${value} already in use`);
  }
  s.device.vlans[id] = value;
  return undefined;
}

// Spustí akci nad všemi vybranými porty, které umí přepínat (ne SVI).
const port = (fn) => (s, args) => {
  if (s.context.some((name) => !isSwitchport(s.device, name))) return s.print(INVALID);
  // Nastavení Port-channelu se přenáší i na členské porty.
  withMembers(s.device, s.context).forEach((i) => fn(i, s, args));
  return undefined;
};

function assign(field, label) {
  return (s, args) => {
    if (!s.device.vlans[args.id] && s.context.every((n) => isSwitchport(s.device, n))) {
      s.print(`% ${label} VLAN does not exist. Creating vlan ${args.id}`);
      createVlan(s.device, args.id);
    }
    port((i) => { i[field] = args.id; })(s, args);
  };
}

function setMode(value) {
  return port((i, s) => {
    if (value?.startsWith('dynamic') && i.nonegotiate) {
      return s.print("Command rejected: Conflict between 'nonegotiate' and 'dynamic' status.");
    }
    i.swMode = value;
    return undefined;
  });
}

const ALL = Array.from({ length: 4094 }, (_, n) => n + 1);
const allowed = (change) => port((i, s, { ids }) => {
  const next = change(i.allowedVlans || ALL, ids);
  i.allowedVlans = next.length === ALL.length ? null : next;
});

function showVlanBrief(s) {
  const d = s.device;
  s.print('\nVLAN Name                             Status    Ports');
  s.print('---- -------------------------------- --------- -------------------------------');
  for (const id of vlanIds(d)) {
    const ports = accessPorts(d, id).map((i) => shortName(i.name));
    const rows = [];
    for (let n = 0; n < Math.max(1, ports.length); n += 4) rows.push(ports.slice(n, n + 4).join(', '));
    s.print(`${String(id).padEnd(5)}${d.vlans[id].padEnd(33)}${'active'.padEnd(10)}${rows[0]}`);
    rows.slice(1).forEach((r) => s.print(`${' '.repeat(48)}${r}`));
  }
  for (const [id, name] of [[1002, 'fddi-default'], [1003, 'token-ring-default'], [1004, 'fddinet-default'], [1005, 'trnet-default']]) {
    s.print(`${String(id).padEnd(5)}${name.padEnd(33)}act/unsup`);
  }
}

const allowedText = (i) => (i.allowedVlans ? formatVlanList(i.allowedVlans) || 'none' : '1-4094');

function showTrunk(s) {
  const trunks = activeTrunks(s.device);
  if (!trunks.length) return;
  const table = (title, value) => {
    s.print(`\nPort        ${title}`);
    trunks.forEach((i) => s.print(`${shortName(i.name).padEnd(12)}${value(i)}`));
  };
  s.print('Port        Mode             Encapsulation  Status        Native vlan');
  trunks.forEach((i) => s.print(`${shortName(i.name).padEnd(12)}${'on'.padEnd(17)}${'802.1q'.padEnd(15)}${'trunking'.padEnd(14)}${i.nativeVlan}`));
  table('Vlans allowed on trunk', allowedText);
  const active = (i) => formatVlanList(vlanIds(s.device).filter((id) => carriesVlan(i, id))) || 'none';
  table('Vlans allowed and active in management domain', active);
  table('Vlans in spanning tree forwarding state and not pruned', active);
}

function showSwitchport(s, { name }) {
  const list = name ? [s.device.interfaces[name]].filter((i) => i && isSwitchport(s.device, i.name))
    : Object.values(s.device.interfaces).filter((i) => isSwitchport(s.device, i.name));
  if (!list.length) return s.print(INVALID);
  const vlanText = (id) => `${id} (${id === 1 ? 'default' : s.device.vlans[id] || 'Inactive'})`;
  for (const i of list) {
    const up = linkState(s.device, i).up;
    s.print(`Name: ${shortName(i.name)}`);
    s.print('Switchport: Enabled');
    s.print(`Administrative Mode: ${{ access: 'static access', trunk: 'trunk' }[i.swMode] || i.swMode || 'dynamic auto'}`);
    s.print(`Operational Mode: ${!up ? 'down' : isTrunk(i) ? 'trunk' : 'static access'}`);
    s.print('Administrative Trunking Encapsulation: dot1q');
    s.print(`Negotiation of Trunking: ${i.nonegotiate || i.swMode === 'access' ? 'Off' : 'On'}`);
    s.print(`Access Mode VLAN: ${vlanText(i.accessVlan)}`);
    s.print(`Trunking Native Mode VLAN: ${vlanText(i.nativeVlan)}`);
    s.print(`Voice VLAN: ${i.voiceVlan ? vlanText(i.voiceVlan) : 'none'}`);
    s.print(`Trunking VLANs Enabled: ${i.allowedVlans ? allowedText(i) : 'ALL'}\n`);
  }
  return undefined;
}

export default function register(t) {
  const sw = 'switch';
  t.add(['config', 'vlan'], 'vlan <ids:vlanlist>', 'VLAN commands|ISL VLAN IDs 1-4094', enterVlan, sw);
  t.add(['config', 'vlan'], 'no vlan <ids:vlanlist>', '||VLAN IDs', removeVlan, sw);
  t.add('vlan', 'name <name:word>', 'Ascii name of the VLAN|The ascii name for the VLAN', setName);
  t.add('vlan', 'no name', 'Negate a command|', (s) => s.context.forEach((id) => {
    if (id !== 1) s.device.vlans[id] = defaultVlanName(id);
  }));
  t.add('vlan', 'exit', 'Apply changes and exit', (s) => s.setMode('config'));

  const add = (pattern, help, run) => t.add(['if', 'ifrange'], pattern, help, run, sw);
  const head = 'Set switching mode characteristics';
  add('switchport mode access', `${head}|Set trunking mode of the interface|Set trunking mode to ACCESS unconditionally`, setMode('access'));
  add('switchport mode trunk', '||Set trunking mode to TRUNK unconditionally', setMode('trunk'));
  add('switchport mode dynamic auto', '||Set trunking mode to dynamically negotiate|Negotiate AUTO', setMode('dynamic auto'));
  add('switchport mode dynamic desirable', '|||Negotiate DESIRABLE', setMode('dynamic desirable'));
  add('no switchport mode', '|||', setMode(null));
  add('switchport nonegotiate', '|Disable DTP negotiation', port((i, s) => {
    if (i.swMode !== 'access' && i.swMode !== 'trunk') {
      return s.print("Command rejected: Conflict between 'nonegotiate' and 'dynamic' status.");
    }
    i.nonegotiate = true;
    return undefined;
  }));
  add('no switchport nonegotiate', '||', port((i) => { i.nonegotiate = false; }));
  add('switchport access vlan <id:1-4094>', '|Set access mode characteristics|Set VLAN when interface is in access mode|VLAN ID', assign('accessVlan', 'Access'));
  add('no switchport access vlan', '|||', port((i) => { i.accessVlan = 1; }));
  add('switchport voice vlan <id:1-4094>', '|Voice appliance attributes|Vlan for voice traffic|VLAN ID', assign('voiceVlan', 'Voice'));
  add('no switchport voice vlan', '|||', port((i) => { i.voiceVlan = null; }));
  add('switchport trunk native vlan <id:1-4094>', '|Set trunking characteristics|Set trunking native characteristics|Set native VLAN|VLAN ID', port((i, s, { id }) => { i.nativeVlan = id; }));
  add('no switchport trunk native vlan', '||||', port((i) => { i.nativeVlan = 1; }));
  const trunkAllowed = 'switchport trunk allowed vlan';
  add(`${trunkAllowed} <ids:vlanlist>`, '||Set allowed VLAN characteristics|Set allowed VLANs|VLAN IDs', allowed((_, ids) => ids));
  add(`${trunkAllowed} add <ids:vlanlist>`, '||||Add VLANs to the current list|VLAN IDs', allowed((now, ids) => [...new Set([...now, ...ids])].sort((a, b) => a - b)));
  add(`${trunkAllowed} remove <ids:vlanlist>`, '||||Remove VLANs from the current list|VLAN IDs', allowed((now, ids) => now.filter((v) => !ids.includes(v))));
  add(`${trunkAllowed} all`, '||||All VLANs', port((i) => { i.allowedVlans = null; }));
  add(`${trunkAllowed} none`, '||||No VLANs', port((i) => { i.allowedVlans = []; }));
  add(`no ${trunkAllowed}`, '||||', port((i) => { i.allowedVlans = null; }));

  const show = (pattern, help, run) => t.add(['user', 'priv'], `show ${pattern}`, `|${help}`, run, sw);
  show('vlan', 'VTP VLAN status', showVlanBrief);
  show('vlan brief', '|VTP all VLAN status in brief', showVlanBrief);
  show('interfaces trunk', '|Show interface trunk information', showTrunk);
  show('interfaces switchport', '|Show interface switchport information', showSwitchport);
  show('interfaces <name:iface> switchport', '||Show interface switchport information', showSwitchport);
}
