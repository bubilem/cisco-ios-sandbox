// STP, EtherChannel, port security a tabulka MAC adres.
import {
  linkState, isPhysical, isSwitchport, isTrunk, shortName, sortedInterfaces, createInterface,
  portRuntime, portfastOn, secureMacs, channelMembers, memberFlag, logicalPorts,
  carriesVlan, stpCost, protocolOf, SWITCHPORT_FIELDS,
} from '../core/device.js';
import { vlanIds } from './vlan.js';

const SW = 'switch';
const EXEC = ['user', 'priv'];
const INVALID = "% Invalid input detected at '^' marker.";

// ---- obsluha vybraných portů ----

const ports = (fn, { physicalOnly = false } = {}) => (s, args) => {
  for (const name of s.context) {
    if (!isSwitchport(s.device, name) || (physicalOnly && !isPhysical(name))) return s.print(INVALID);
    fn(s.device.interfaces[name], s, args);
  }
  return undefined;
};

// ---- EtherChannel ----

function channelGroup(mode) {
  return ports((i, s, { id }) => {
    const members = channelMembers(s.device, id).filter((m) => m !== i);
    if (members.some((m) => protocolOf(m.channelGroup.mode) !== protocolOf(mode))) {
      return s.print(`Command rejected (Port-channel${id}): the channel protocol is different from the other ports in the group.`);
    }
    if (members.length >= 8) return s.print(`% Port-channel${id}: maximum number of ports reached`);
    const name = `Port-channel${id}`;
    if (!s.device.interfaces[name]) {
      s.print(`Creating a port-channel interface Port-channel ${id}`);
      const po = createInterface(s.device, name);
      for (const f of SWITCHPORT_FIELDS) po[f] = structuredClone(i[f]);
    }
    i.channelGroup = { id, mode };
    return undefined;
  }, { physicalOnly: true });
}

function showEtherchannel(s) {
  const d = s.device;
  const groups = sortedInterfaces(d).filter((i) => i.name.startsWith('Port-channel'));
  s.print('Flags:  D - down        P - bundled in port-channel\n        I - stand-alone s - suspended\n        S - Layer2      U - in use\n');
  s.print(`Number of channel-groups in use: ${groups.length}`);
  s.print(`Number of aggregators:           ${groups.length}\n`);
  s.print('Group  Port-channel  Protocol    Ports');
  s.print('------+-------------+-----------+-----------------------------------------------');
  for (const po of groups) {
    const id = Number(po.name.replace('Port-channel', ''));
    const members = channelMembers(d, id);
    const state = linkState(d, po).up ? 'SU' : 'SD';
    const protocol = members.length ? protocolOf(members[0].channelGroup.mode) : null;
    const list = members.map((m) => `${shortName(m.name)}(${memberFlag(d, m)})`).join(' ');
    s.print(`${String(id).padEnd(7)}${`Po${id}(${state})`.padEnd(14)}${({ lacp: 'LACP', pagp: 'PAgP' }[protocol] || '-').padEnd(12)}${list}`);
  }
}

// ---- STP ----

const bridgeMac = (d) => Object.values(d.interfaces)[0].mac.replace(/.$/, '0');
const priorityOf = (d, vlan) => d.stp.priority[vlan] ?? 32768;

function setPriority(s, ids, priority) {
  ids.forEach((id) => { s.device.stp.priority[id] = priority; });
}

function showStp(s, { vlan }) {
  const d = s.device;
  const active = vlanIds(d).filter((id) => logicalPorts(d).some((p) => linkState(d, p).up && carriesVlan(p, id)));
  const list = vlan === undefined ? active : active.filter((id) => id === vlan);
  if (!list.length) return s.print(vlan === undefined ? 'No spanning tree instance exists.' : `Spanning tree instance(s) for vlan ${vlan} does not exist.`);
  for (const id of list) {
    const priority = priorityOf(d, id) + id;
    s.print(`\nVLAN${String(id).padStart(4, '0')}`);
    s.print(`  Spanning tree enabled protocol ${d.stp.mode === 'rapid-pvst' ? 'rstp' : 'ieee'}`);
    s.print(`  Root ID    Priority    ${priority}\n             Address     ${bridgeMac(d)}\n             This bridge is the root`);
    s.print(`\n  Bridge ID  Priority    ${priority}  (priority ${priorityOf(d, id)} sys-id-ext ${id})\n             Address     ${bridgeMac(d)}\n`);
    s.print('Interface        Role Sts Cost      Prio.Nbr Type');
    s.print('---------------- ---- --- --------- -------- --------------------------------');
    logicalPorts(d).forEach((p, index) => {
      if (!linkState(d, p).up || !carriesVlan(p, id)) return;
      const type = portfastOn(d, p) && p.peer !== 'switch' ? 'P2p Edge' : 'P2p';
      s.print(`${shortName(p.name).padEnd(17)}Desg FWD ${String(stpCost(p)).padEnd(10)}${`${p.stpPriority ?? 128}.${index + 1}`.padEnd(9)}${type}`);
    });
  }
  return undefined;
}

function showStpSummary(s) {
  const { stp } = s.device;
  const onOff = (v) => (v ? 'is enabled' : 'is disabled');
  s.print(`Switch is in ${stp.mode} mode`);
  s.print(`Portfast Default            ${onOff(stp.portfastDefault)}`);
  s.print(`PortFast BPDU Guard Default ${onOff(stp.bpduguardDefault)}`);
}

// ---- port security ----

function enableSecurity(i, s) {
  if (i.swMode !== 'access' && i.swMode !== 'trunk') {
    return s.print(`Command rejected: ${i.name} is a dynamic port.`);
  }
  i.psec.enabled = true;
  return undefined;
}

function addMac(i, s, { mac }, kind) {
  const value = mac.toLowerCase();
  const total = i.psec.static.length + i.psec.stickyMacs.length;
  if (i.psec[kind].includes(value)) return undefined;
  if (total >= i.psec.max) return s.print('Total secure mac-addresses on interface has reached maximum');
  i.psec[kind].push(value);
  return undefined;
}

const securePorts = (d) => sortedInterfaces(d).filter((i) => i.psec?.enabled);
const ACTION = { shutdown: 'Shutdown', restrict: 'Restrict', protect: 'Protect' };

function showPortSecurity(s) {
  s.print('Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action');
  s.print('                (Count)       (Count)          (Count)');
  s.print('---------------------------------------------------------------------------');
  for (const i of securePorts(s.device)) {
    s.print(`${shortName(i.name).padStart(11)}${String(i.psec.max).padStart(15)}${String(secureMacs(s.device, i).length).padStart(13)}${String(portRuntime(s.device, i.name).violations).padStart(19)}  ${ACTION[i.psec.violation].padStart(15)}`);
  }
}

function showPortSecurityInterface(s, { name }) {
  const i = s.device.interfaces[name];
  if (!i?.psec) return s.print(INVALID);
  const rt = portRuntime(s.device, name);
  const status = !i.psec.enabled ? 'Secure-down' : rt.errDisabled === 'psecure-violation' ? 'Secure-shutdown'
    : linkState(s.device, i).up ? 'Secure-up' : 'Secure-down';
  const rows = [
    ['Port Security', i.psec.enabled ? 'Enabled' : 'Disabled'],
    ['Port Status', status],
    ['Violation Mode', ACTION[i.psec.violation]],
    ['Maximum MAC Addresses', i.psec.max],
    ['Total MAC Addresses', secureMacs(s.device, i).length],
    ['Configured MAC Addresses', i.psec.static.length],
    ['Sticky MAC Addresses', i.psec.stickyMacs.length],
    ['Last Source Address:Vlan', rt.lastSource || '0000.0000.0000:0'],
    ['Security Violation Count', rt.violations],
  ];
  rows.forEach(([k, v]) => s.print(`${k.padEnd(27)}: ${v}`));
  return undefined;
}

const TYPE_LABEL = { static: 'SecureConfigured', sticky: 'SecureSticky', dynamic: 'SecureDynamic' };

function showSecureAddresses(s) {
  s.print('Vlan    Mac Address       Type                          Ports');
  for (const i of securePorts(s.device)) {
    for (const m of secureMacs(s.device, i)) {
      s.print(`${String(i.accessVlan).padStart(4)}    ${m.mac}    ${TYPE_LABEL[m.kind].padEnd(30)}${shortName(i.name)}`);
    }
  }
}

function showMacTable(s) {
  const d = s.device;
  s.print('          Mac Address Table\n-------------------------------------------\n');
  s.print('Vlan    Mac Address       Type        Ports\n----    -----------       --------    -----');
  let total = 0;
  for (const i of sortedInterfaces(d).filter((p) => isPhysical(p.name))) {
    if (!linkState(d, i).up) continue;
    const secure = i.psec.enabled ? secureMacs(d, i).map((m) => m.mac) : [];
    const learned = portRuntime(d, i.name).learned;
    const macs = secure.length ? secure : [learned].filter(Boolean);
    const out = i.channelGroup && memberFlag(d, i) === 'P' ? `Po${i.channelGroup.id}` : shortName(i.name);
    for (const mac of macs) {
      s.print(`${String(isTrunk(i) ? i.nativeVlan : i.accessVlan).padStart(4)}    ${mac}    ${(secure.length ? 'STATIC' : 'DYNAMIC').padEnd(12)}${out}`);
      total++;
    }
  }
  s.print(`Total Mac Addresses for this criterion: ${total}`);
}

export default function register(t) {
  const cfg = (pattern, help, run) => t.add('config', pattern, help, run, SW);
  const int = (pattern, help, run) => t.add(['if', 'ifrange'], pattern, help, run, SW);
  const show = (pattern, help, run) => t.add(EXEC, `show ${pattern}`, `|${help}`, run, SW);

  // STP – globálně
  const stp = 'Spanning Tree Subsystem';
  for (const mode of ['pvst', 'rapid-pvst']) {
    cfg(`spanning-tree mode ${mode}`, `${stp}|Spanning tree operating mode|${mode === 'pvst' ? 'Per-Vlan spanning tree mode' : 'Per-Vlan rapid spanning tree mode'}`, (s) => { s.device.stp.mode = mode; });
  }
  cfg('spanning-tree vlan <ids:vlanlist> priority <p:0-61440>', '|VLAN Switch Spanning Tree|VLAN IDs|Set the bridge priority|Priority in increments of 4096', (s, { ids, p }) => {
    if (p % 4096) return s.print('% Bridge Priority must be in increments of 4096.\n% Allowed values are:\n  0     4096  8192  12288 16384 20480 24576 28672\n  32768 36864 40960 45056 49152 53248 57344 61440');
    return setPriority(s, ids, p);
  });
  cfg('spanning-tree vlan <ids:vlanlist> root primary', '|||Configure switch as root|Configure this switch as primary root', (s, { ids }) => setPriority(s, ids, 24576));
  cfg('spanning-tree vlan <ids:vlanlist> root secondary', '||||Configure switch as secondary root', (s, { ids }) => setPriority(s, ids, 28672));
  cfg('no spanning-tree vlan <ids:vlanlist> priority', '||||', (s, { ids }) => ids.forEach((id) => delete s.device.stp.priority[id]));
  cfg('spanning-tree portfast default', '|Spanning tree portfast options|Enable portfast by default on all access ports', (s) => { s.device.stp.portfastDefault = true; });
  cfg('no spanning-tree portfast default', '|||', (s) => { s.device.stp.portfastDefault = false; });
  cfg('spanning-tree portfast bpduguard default', '||Enable bpdu guard by default on all portfast ports|', (s) => { s.device.stp.bpduguardDefault = true; });
  cfg('no spanning-tree portfast bpduguard default', '||||', (s) => { s.device.stp.bpduguardDefault = false; });

  // STP – na rozhraní
  int('spanning-tree portfast', 'Spanning Tree Subsystem|Enable an interface to move directly to forwarding', ports((i, s) => {
    i.portfast = true;
    s.print(`%Warning: portfast should only be enabled on ports connected to a single\n host. Portfast has been configured on ${i.name}.`);
  }));
  int('spanning-tree portfast disable', '||Disable portfast for this interface', ports((i) => { i.portfast = false; }));
  int('no spanning-tree portfast', '||', ports((i) => { i.portfast = null; }));
  int('spanning-tree bpduguard enable', '|Don\'t accept BPDUs on this interface|Enable BPDU guard', ports((i) => { i.bpduguard = true; }));
  int('spanning-tree bpduguard disable', '||Disable BPDU guard', ports((i) => { i.bpduguard = false; }));
  int('no spanning-tree bpduguard', '||', ports((i) => { i.bpduguard = null; }));
  int('spanning-tree cost <n:1-200000000>', '|Change an interface\'s spanning tree path cost|Cost', ports((i, s, { n }) => { i.stpCost = n; }));
  int('no spanning-tree cost', '||', ports((i) => { i.stpCost = null; }));
  int('spanning-tree port-priority <n:0-240>', '|Change an interface\'s spanning tree priority|Priority in increments of 16', ports((i, s, { n }) => {
    if (n % 16) return s.print('% Port Priority in increments of 16 is required');
    i.stpPriority = n;
    return undefined;
  }));

  // EtherChannel
  for (const [mode, help] of [['on', 'Enable Etherchannel only'], ['active', 'Enable LACP unconditionally'], ['passive', 'Enable LACP only if a LACP device is detected'], ['desirable', 'Enable PAgP unconditionally'], ['auto', 'Enable PAgP only if a PAgP device is detected']]) {
    int(`channel-group <id:1-6> mode ${mode}`, `Etherchannel/port bundling configuration|Channel group number|Etherchannel Mode of the interface|${help}`, channelGroup(mode));
  }
  int('no channel-group', '|', ports((i) => { i.channelGroup = null; }, { physicalOnly: true }));
  show('etherchannel summary', 'EtherChannel information|One-line summary per channel-group', showEtherchannel);

  // Port security
  const head = '|Security related command';
  const sec = 'switchport port-security';
  int(sec, '|Security related command', ports(enableSecurity));
  int(`no ${sec}`, '||', ports((i) => { i.psec.enabled = false; }));
  int(`${sec} maximum <n:1-132>`, `${head}|Max secure addresses|Maximum addresses`, ports((i, s, { n }) => {
    if (n < i.psec.static.length + i.psec.stickyMacs.length) return s.print('Maximum is less than number of secure mac-addresses currently configured');
    i.psec.max = n;
    return undefined;
  }));
  int(`no ${sec} maximum`, '|||', ports((i) => { i.psec.max = 1; }));
  for (const mode of ['protect', 'restrict', 'shutdown']) {
    int(`${sec} violation ${mode}`, `${head}|Security violation mode|Security violation ${mode} mode`, ports((i) => { i.psec.violation = mode; }));
  }
  int(`no ${sec} violation`, '|||', ports((i) => { i.psec.violation = 'shutdown'; }));
  int(`${sec} mac-address <mac:mac>`, `${head}|Secure mac address|48 bit mac address`, ports((i, s, a) => addMac(i, s, a, 'static')));
  int(`${sec} mac-address sticky`, `${head}|Secure mac address|Configure dynamic secure addresses as sticky`, ports((i, s) => {
    i.psec.sticky = true;
    const rt = portRuntime(s.device, i.name);
    i.psec.stickyMacs.push(...rt.secure.splice(0));
  }));
  int(`${sec} mac-address sticky <mac:mac>`, '||||48 bit mac address', ports((i, s, a) => {
    if (!i.psec.sticky) return s.print('Command rejected: Sticky learning is not enabled.');
    return addMac(i, s, a, 'stickyMacs');
  }));
  int(`no ${sec} mac-address sticky`, '||||', ports((i) => { Object.assign(i.psec, { sticky: false, stickyMacs: [] }); }));
  int(`no ${sec} mac-address <mac:mac>`, '||||', ports((i, s, { mac }) => {
    i.psec.static = i.psec.static.filter((m) => m !== mac.toLowerCase());
  }));

  show('spanning-tree', 'Spanning tree topology', showStp);
  show('spanning-tree vlan <vlan:1-4094>', '|VLAN Switch Spanning Trees|VLAN ID', showStp);
  show('spanning-tree summary', '|Summary of port states', showStpSummary);
  show('port-security', 'Show secure port information', showPortSecurity);
  show('port-security address', '|Show secure address', showSecureAddresses);
  show('port-security interface <name:iface>', '|Show secure interface|Interface name', showPortSecurityInterface);
  show('mac address-table', 'MAC configuration|MAC forwarding table', showMacTable);
}
