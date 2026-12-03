// Generování textu konfigurace ze stavu zařízení.
import { type7 } from './net.js';
import { MODELS, sortedInterfaces, isSwitch } from './device.js';
import { formatVlanList } from './parser.js';

function lineBlock(device, header, line) {
  const out = [header];
  const enc = (p) => (device.passwordEncryption ? `7 ${type7(p)}` : p);
  if (line.execTimeout) out.push(` exec-timeout ${line.execTimeout[0]} ${line.execTimeout[1]}`);
  if (line.password) out.push(` password ${enc(line.password)}`);
  if (line.loggingSync) out.push(' logging synchronous');
  if (line.loginLocal) out.push(' login local');
  else if (line.login) out.push(' login');
  if (line.transport) out.push(` transport input ${line.transport}`);
  return out;
}

function interfaceBlock(device, i) {
  const out = [`interface ${i.name}`];
  if (i.description) out.push(` description ${i.description}`);
  if (i.routed) out.push(' no switchport');
  if (i.encapsulation) out.push(` encapsulation dot1Q ${i.encapsulation.vlan}${i.encapsulation.native ? ' native' : ''}`);
  if (i.swMode !== undefined && !i.routed) {
    if (i.accessVlan !== 1) out.push(` switchport access vlan ${i.accessVlan}`);
    if (i.nativeVlan !== 1) out.push(` switchport trunk native vlan ${i.nativeVlan}`);
    if (i.allowedVlans) out.push(` switchport trunk allowed vlan ${formatVlanList(i.allowedVlans) || 'none'}`);
    if (i.swMode) out.push(` switchport mode ${i.swMode}`);
    if (i.nonegotiate) out.push(' switchport nonegotiate');
    if (i.voiceVlan) out.push(` switchport voice vlan ${i.voiceVlan}`);
  }
  if (i.psec && !i.routed) {
    const p = i.psec;
    const cmd = ' switchport port-security';
    if (p.max !== 1) out.push(`${cmd} maximum ${p.max}`);
    if (p.violation !== 'shutdown') out.push(`${cmd} violation ${p.violation}`);
    for (const mac of p.static) out.push(`${cmd} mac-address ${mac}`);
    if (p.sticky) out.push(`${cmd} mac-address sticky`);
    for (const mac of p.stickyMacs) out.push(`${cmd} mac-address sticky ${mac}`);
    if (p.enabled) out.push(cmd);
    if (i.channelGroup) out.push(` channel-group ${i.channelGroup.id} mode ${i.channelGroup.mode}`);
    if (i.portfast !== null) out.push(` spanning-tree portfast${i.portfast ? '' : ' disable'}`);
    if (i.bpduguard !== null) out.push(` spanning-tree bpduguard ${i.bpduguard ? 'enable' : 'disable'}`);
    if (i.stpCost !== null) out.push(` spanning-tree cost ${i.stpCost}`);
    if (i.stpPriority !== null) out.push(` spanning-tree port-priority ${i.stpPriority}`);
  }
  if (i.ip) out.push(` ip address ${i.ip} ${i.mask}`);
  else if (i.ipDhcp) out.push(' ip address dhcp');
  else if (device.type === 'router' || i.name.startsWith('Vlan') || i.routed) out.push(' no ip address');
  if (i.standbyVersion === 2) out.push(' standby version 2');
  for (const [g, h] of Object.entries(i.standby || {})) {
    if (h.ip) out.push(` standby ${g} ip ${h.ip}`);
    if (h.priority !== 100) out.push(` standby ${g} priority ${h.priority}`);
    if (h.preempt) out.push(` standby ${g} preempt`);
  }
  if (i.ndNoAutoconfig) out.push(' ipv6 nd prefix default no-autoconfig');
  if (i.ndManaged) out.push(' ipv6 nd managed-config-flag');
  if (i.ndOther) out.push(' ipv6 nd other-config-flag');
  if (i.dhcp6Server) out.push(` ipv6 dhcp server ${i.dhcp6Server}`);
  if (i.dhcp6Relay) out.push(` ipv6 dhcp relay destination ${i.dhcp6Relay}`);
  if (i.snoopTrust) out.push(' ip dhcp snooping trust');
  if (i.snoopRate) out.push(` ip dhcp snooping limit rate ${i.snoopRate}`);
  if (i.arpTrust) out.push(' ip arp inspection trust');
  for (const h of i.helpers || []) out.push(` ip helper-address ${h}`);
  if (i.shutdown) out.push(' shutdown');
  if (i.duplex !== 'auto') out.push(` duplex ${i.duplex}`);
  if (i.speed !== 'auto') out.push(` speed ${i.speed}`);
  if (i.linkLocal) out.push(` ipv6 address ${i.linkLocal} link-local`);
  for (const a of i.ipv6) out.push(` ipv6 address ${a.address}/${a.prefix}`);
  if (i.ipv6Enabled) out.push(' ipv6 enable');
  out.push('!');
  return out;
}

// VLANy jsou ve skutečnosti v souboru vlan.dat; do exportu je přidáváme jako příkazy.
export function vlanCommands(device) {
  return Object.entries(device.vlans || {}).filter(([id]) => id !== '1')
    .flatMap(([id, name]) => [`vlan ${id}`, ` name ${name}`, '!']).join('\n');
}

export function runningConfig(device) {
  const enc = (p) => (device.passwordEncryption ? `7 ${type7(p)}` : p);
  const out = [
    '!', `version ${MODELS[device.type].version.slice(0, 4)}`,
    device.passwordEncryption ? 'service password-encryption' : 'no service password-encryption',
    '!', `hostname ${device.hostname}`, '!',
  ];
  if (device.minPasswordLength) out.push(`security passwords min-length ${device.minPasswordLength}`);
  if (device.loginBlock) {
    const b = device.loginBlock;
    out.push(`login block-for ${b.seconds} attempts ${b.attempts} within ${b.within}`);
  }
  if (device.enableSecret) out.push(`enable secret 5 ${device.enableSecret}`);
  if (device.enablePassword) out.push(`enable password ${enc(device.enablePassword)}`);
  if (!device.domainLookup) out.push('no ip domain-lookup');
  if (device.domainName) out.push(`ip domain-name ${device.domainName}`);
  if (device.ipv6Routing) out.push('ipv6 unicast-routing');
  for (const [name, u] of Object.entries(device.users)) {
    const priv = u.privilege ? ` privilege ${u.privilege}` : '';
    out.push(u.secret ? `username ${name}${priv} secret 5 ${u.secret}` : `username ${name}${priv} password ${enc(u.password)}`);
  }
  if (device.sshVersion) out.push(`ip ssh version ${device.sshVersion}`);
  if (device.sshTimeout) out.push(`ip ssh time-out ${device.sshTimeout}`);
  if (device.sshRetries !== null) out.push(`ip ssh authentication-retries ${device.sshRetries}`);
  out.push('!');
  if (device.ipRouting) out.push('ip routing', '!');
  if (isSwitch(device) && device.stp) {
    const { stp } = device;
    out.push(`spanning-tree mode ${stp.mode}`);
    if (stp.portfastDefault) out.push('spanning-tree portfast default');
    if (stp.bpduguardDefault) out.push('spanning-tree portfast bpduguard default');
    for (const [id, p] of Object.entries(stp.priority)) out.push(`spanning-tree vlan ${id} priority ${p}`);
    out.push('!');
  }
  if (device.dhcp) {
    if (!device.dhcp.enabled) out.push('no service dhcp');
    for (const [lo, hi] of device.dhcp.excluded) out.push(`ip dhcp excluded-address ${lo}${hi === lo ? '' : ` ${hi}`}`);
    for (const [name, p] of Object.entries(device.dhcp.pools)) {
      out.push(`ip dhcp pool ${name}`);
      if (p.network) out.push(` network ${p.network} ${p.mask}`);
      if (p.gateway) out.push(` default-router ${p.gateway}`);
      if (p.dns.length) out.push(` dns-server ${p.dns.join(' ')}`);
      if (p.domain) out.push(` domain-name ${p.domain}`);
      if (p.lease) out.push(` lease ${p.lease.join(' ')}`);
      out.push('!');
    }
  }
  for (const [name, p] of Object.entries(device.dhcp6?.pools || {})) {
    out.push(`ipv6 dhcp pool ${name}`);
    if (p.prefix) out.push(` address prefix ${p.prefix.address}/${p.prefix.prefix}`);
    for (const d of p.dns) out.push(` dns-server ${d}`);
    if (p.domain) out.push(` domain-name ${p.domain}`);
    out.push('!');
  }
  if (isSwitch(device) && device.snoop) {
    const { snoop, dai } = device;
    if (snoop.vlans.length) out.push(`ip dhcp snooping vlan ${formatVlanList(snoop.vlans)}`);
    if (!snoop.option82) out.push('no ip dhcp snooping information option');
    if (snoop.enabled) out.push('ip dhcp snooping');
    if (dai.vlans.length) out.push(`ip arp inspection vlan ${formatVlanList(dai.vlans)}`);
    if (dai.validate.length) out.push(`ip arp inspection validate ${dai.validate.join(' ')}`);
  }
  for (const i of sortedInterfaces(device)) out.push(...interfaceBlock(device, i));
  const target = (r) => [r.iface, r.via, r.ad !== 1 && r.ad].filter(Boolean).join(' ');
  for (const r of device.routes || []) out.push(`ip route ${r.net} ${r.mask} ${target(r)}`);
  for (const r of device.routes6 || []) out.push(`ipv6 route ${r.net}/${r.prefix} ${target(r)}`);
  if (device.defaultGateway) out.push(`ip default-gateway ${device.defaultGateway}`, '!');
  if (device.banner) out.push(`banner motd ^C${device.banner}^C`, '!');
  const { console: con, vtyLow, vtyHigh } = device.lines;
  out.push(...lineBlock(device, 'line con 0', con));
  if (isSwitch(device)) {
    out.push(...lineBlock(device, 'line vty 0 4', vtyLow), ...lineBlock(device, 'line vty 5 15', vtyHigh));
  } else {
    out.push(...lineBlock(device, 'line vty 0 4', vtyLow));
  }
  out.push('!', 'end');
  return out.join('\n');
}
