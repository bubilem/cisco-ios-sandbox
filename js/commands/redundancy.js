// DHCPv6, HSRP, DHCP snooping a Dynamic ARP Inspection.
import { shortName, sortedInterfaces, isSwitchport, withMembers, portRuntime } from '../core/device.js';
import { formatVlanList } from '../core/parser.js';
import { ipv6Network, sameSubnet, linkLocalFromMac } from '../core/net.js';
import { hsrpGroups, snoopingBindings } from '../core/lan.js';

const EXEC = ['user', 'priv'];
const IF = ['if', 'ifrange'];
const INVALID = "% Invalid input detected at '^' marker.";

// ---- DHCPv6 ----

const onRouterIfaces = (fn) => (s, args) => s.context.forEach((n) => fn(s.device.interfaces[n], s, args));

function registerDhcp6(t) {
  const R = 'routing';
  t.add(['config', 'dhcp6'], 'ipv6 dhcp pool <name:word>', '|DHCPv6 commands|Configure DHCPv6 pool|Pool name', (s, { name }) => {
    s.device.dhcp6.pools[name] ||= { prefix: null, dns: [], domain: null };
    s.setMode('dhcp6', [name]);
  }, R);
  t.add('config', 'no ipv6 dhcp pool <name:word>', '', (s, { name }) => { delete s.device.dhcp6.pools[name]; }, R);

  const sub = (pattern, help, run) => t.add('dhcp6', pattern, help, run, R);
  const pool = (fn) => (s, args) => fn(s.device.dhcp6.pools[s.context[0]], args);
  sub('address prefix <p:ipv6prefix>', 'IPv6 address allocation|IPv6 address prefix|Prefix', pool((p, a) => { p.prefix = { ...a.p }; }));
  sub('dns-server <a:ipv6>', 'DNS servers|Server address', pool((p, { a }) => { p.dns = [a]; }));
  sub('domain-name <name:word>', 'Domain name|Domain name', pool((p, { name }) => { p.domain = name; }));
  sub('exit', 'Exit from DHCPv6 configuration mode', (s) => s.setMode('config'));

  const int = (pattern, help, run) => t.add(IF, pattern, help, run, R);
  int('ipv6 dhcp server <name:word>', '|DHCPv6 interface commands|Act as DHCPv6 server|Pool name', onRouterIfaces((i, s, { name }) => { i.dhcp6Server = name; }));
  int('no ipv6 dhcp server', '', onRouterIfaces((i) => { i.dhcp6Server = null; }));
  int('ipv6 dhcp relay destination <addr:ipv6>', '||Act as a DHCPv6 relay agent|Relay destination|Address', onRouterIfaces((i, s, { addr }) => { i.dhcp6Relay = addr; }));
  for (const [words, field, help] of [
    ['managed-config-flag', 'ndManaged', 'Hosts should use DHCP for address config'],
    ['other-config-flag', 'ndOther', 'Hosts should use DHCP for non-address config'],
    ['prefix default no-autoconfig', 'ndNoAutoconfig', 'Do not use prefix for autoconfiguration'],
  ]) {
    int(`ipv6 nd ${words}`, `|IPv6 Neighbor Discovery|${help}`, onRouterIfaces((i) => { i[field] = true; }));
    int(`no ipv6 nd ${words}`, '', onRouterIfaces((i) => { i[field] = false; }));
  }

  t.add('priv', 'show ipv6 dhcp pool', '|IPv6 information|DHCPv6 information|Pools', (s) => {
    for (const [name, p] of Object.entries(s.device.dhcp6.pools)) {
      s.print(`DHCPv6 pool: ${name}`);
      if (p.prefix) s.print(`  Address allocation prefix: ${ipv6Network(p.prefix.address, p.prefix.prefix)}/${p.prefix.prefix}`);
      p.dns.forEach((d) => s.print(`  DNS server: ${d}`));
      if (p.domain) s.print(`  Domain name: ${p.domain}`);
    }
  }, R);
  t.add('priv', 'show ipv6 dhcp binding', '|||Bindings', (s) => {
    for (const [name, c] of Object.entries(s.device.runtime.v6 || {})) {
      if (!c.methods.includes('stavové DHCPv6')) continue;
      const i = s.device.interfaces[name];
      s.print(`Client: ${linkLocalFromMac(i.mac)} (${shortName(name)})`);
      s.print(`  IA NA\n    Address: ${c.addresses.at(-1)}`);
    }
  }, R);
}

// ---- HSRP ----

const group = (fn) => (s, args) => {
  for (const name of s.context) {
    const i = s.device.interfaces[name];
    if (args.g > (i.standbyVersion === 2 ? 4095 : 255)) return s.print('% Group number is out of range for this HSRP version');
    i.standby ||= {};
    const g = (i.standby[args.g] ||= { ip: null, priority: 100, preempt: false });
    fn(g, i, s, args);
  }
  return undefined;
};

function showStandby(s) {
  for (const g of hsrpGroups(s.device)) {
    s.print(`${g.iface} - Group ${g.group}`);
    s.print(`  State is ${g.state}`);
    s.print(`  Virtual IP address is ${g.ip || 'unknown'}`);
    s.print(`  Active virtual MAC address is ${g.state === 'Active' ? g.mac : 'unknown'}`);
    s.print(`  Preemption ${g.preempt ? 'enabled' : 'disabled'}`);
    s.print(`  Active router is ${g.state === 'Active' ? 'local' : 'unknown'}`);
    s.print('  Standby router is unknown');
    s.print(`  Priority ${g.priority}${g.priority === 100 ? ' (default 100)' : ` (configured ${g.priority})`}`);
  }
}

function showStandbyBrief(s) {
  s.print('                     P indicates configured to preempt.');
  s.print('Interface   Grp  Pri P State    Active          Standby         Virtual IP');
  for (const g of hsrpGroups(s.device)) {
    s.print(`${shortName(g.iface).padEnd(12)}${String(g.group).padEnd(5)}${String(g.priority).padEnd(4)}${(g.preempt ? 'P' : ' ').padEnd(2)}${g.state.padEnd(9)}${(g.state === 'Active' ? 'local' : 'unknown').padEnd(16)}${'unknown'.padEnd(16)}${g.ip || 'unknown'}`);
  }
}

function registerHsrp(t) {
  const int = (pattern, help, run) => t.add(IF, pattern, help, run, 'routing');
  int('standby version <v:1-2>', 'HSRP interface configuration commands|HSRP version|Version number', onRouterIfaces((i, s, { v }) => { i.standbyVersion = v; }));
  int('standby <g:0-4095> ip <ip:ip>', '|Enable HSRP and set the virtual IP address|Virtual IP address', group((g, i, s, { ip }) => {
    if (!i.ip || !sameSubnet(i.ip, ip, i.mask)) return s.print(`% Warning: address ${ip} is not within a subnet on this interface`);
    if (i.ip === ip) return s.print('% Address cannot equal the interface IP address');
    g.ip = ip;
    return undefined;
  }));
  int('standby <g:0-4095> priority <p:0-255>', '||Priority level|Priority value', group((g, i, s, { p }) => { g.priority = p; }));
  int('standby <g:0-4095> preempt', '||Overthrow lower priority Active routers', group((g) => { g.preempt = true; }));
  int('no standby <g:0-4095> preempt', '', group((g) => { g.preempt = false; }));
  int('no standby <g:0-4095> priority', '', group((g) => { g.priority = 100; }));
  int('no standby <g:0-4095>', '', onRouterIfaces((i, s, { g }) => { delete i.standby?.[g]; }));
  t.add(EXEC, 'show standby', '|HSRP information', showStandby, 'routing');
  t.add(EXEC, 'show standby brief', '||Brief output', showStandbyBrief, 'routing');
}

// ---- DHCP snooping a DAI ----

const l2 = (fn) => (s, args) => {
  if (s.context.some((n) => !isSwitchport(s.device, n))) return s.print(INVALID);
  withMembers(s.device, s.context).forEach((i) => fn(i, args));
  return undefined;
};

const union = (a, b) => [...new Set([...a, ...b])].sort((x, y) => x - y);
const minus = (a, b) => a.filter((x) => !b.includes(x));

function showSnooping(s) {
  const d = s.device;
  s.print(`Switch DHCP snooping is ${d.snoop.enabled ? 'enabled' : 'disabled'}`);
  s.print(`DHCP snooping is configured on following VLANs:\n${formatVlanList(d.snoop.vlans) || 'none'}`);
  s.print(`Insertion of option 82 is ${d.snoop.option82 ? 'enabled' : 'disabled'}`);
  s.print('\nInterface           Trusted    Rate limit (pps)');
  for (const i of sortedInterfaces(d).filter((x) => x.snoopTrust || x.snoopRate)) {
    s.print(`${i.name.padEnd(20)}${(i.snoopTrust ? 'yes' : 'no').padEnd(11)}${i.snoopRate || 'unlimited'}`);
  }
}

function showBindings(s) {
  s.print('MacAddress         IpAddress        Type           VLAN  Interface');
  const rows = snoopingBindings(s.device);
  rows.forEach((b) => s.print(`${b.mac.padEnd(19)}${b.ip.padEnd(17)}${'dhcp-snooping'.padEnd(15)}${String(b.vlan).padEnd(6)}${b.iface}`));
  s.print(`Total number of bindings: ${rows.length}`);
}

function showDai(s) {
  const d = s.device;
  s.print(`Vlans with ARP inspection: ${formatVlanList(d.dai.vlans) || 'none'}`);
  s.print(`Additional validation: ${d.dai.validate.join(' ') || 'none'}`);
  s.print('\nInterface           Trust State    ARP drops');
  for (const i of sortedInterfaces(d).filter((x) => x.arpTrust || portRuntime(d, x.name).arpDrops)) {
    s.print(`${i.name.padEnd(20)}${(i.arpTrust ? 'Trusted' : 'Untrusted').padEnd(15)}${portRuntime(d, i.name).arpDrops || 0}`);
  }
}

function registerProtection(t) {
  const SW = 'switch';
  const cfg = (pattern, help, run) => t.add('config', pattern, help, run, SW);
  const int = (pattern, help, run) => t.add(IF, pattern, help, run, SW);

  cfg('ip dhcp snooping', '|Configure DHCP|DHCP Snooping', (s) => { s.device.snoop.enabled = true; });
  cfg('no ip dhcp snooping', '', (s) => { s.device.snoop.enabled = false; });
  cfg('ip dhcp snooping vlan <ids:vlanlist>', '|||DHCP Snooping vlan|VLAN IDs', (s, { ids }) => { s.device.snoop.vlans = union(s.device.snoop.vlans, ids); });
  cfg('no ip dhcp snooping vlan <ids:vlanlist>', '', (s, { ids }) => { s.device.snoop.vlans = minus(s.device.snoop.vlans, ids); });
  cfg('ip dhcp snooping information option', '|||DHCP Snooping information|Option 82', (s) => { s.device.snoop.option82 = true; });
  cfg('no ip dhcp snooping information option', '', (s) => { s.device.snoop.option82 = false; });
  int('ip dhcp snooping trust', '|||DHCP Snooping trust config', l2((i) => { i.snoopTrust = true; }));
  int('no ip dhcp snooping trust', '', l2((i) => { i.snoopTrust = false; }));
  int('ip dhcp snooping limit rate <n:1-2048>', '|||DHCP Snooping limit|Rate limit|Packets per second', l2((i, { n }) => { i.snoopRate = n; }));
  int('no ip dhcp snooping limit rate', '', l2((i) => { i.snoopRate = null; }));

  cfg('ip arp inspection vlan <ids:vlanlist>', '|ARP|ARP inspection|Enable on VLANs|VLAN IDs', (s, { ids }) => { s.device.dai.vlans = union(s.device.dai.vlans, ids); });
  cfg('no ip arp inspection vlan <ids:vlanlist>', '', (s, { ids }) => { s.device.dai.vlans = minus(s.device.dai.vlans, ids); });
  // Nový příkaz validate nahrazuje předchozí, stejně jako v IOS.
  const checks = ['src-mac', 'dst-mac', 'ip'];
  const combos = checks.flatMap((a) => [[a], ...checks.filter((b) => b !== a).flatMap((b) => [[a, b],
    ...checks.filter((c) => c !== a && c !== b).map((c) => [a, b, c])])]);
  for (const combo of combos) {
    cfg(`ip arp inspection validate ${combo.join(' ')}`, '|||Validate addresses', (s) => {
      s.device.dai.validate = checks.filter((c) => combo.includes(c));
    });
  }
  cfg('no ip arp inspection validate', '', (s) => { s.device.dai.validate = []; });
  int('ip arp inspection trust', '|||Configure trust state', l2((i) => { i.arpTrust = true; }));
  int('no ip arp inspection trust', '', l2((i) => { i.arpTrust = false; }));

  t.add('priv', 'show ip dhcp snooping', '||DHCP information|DHCP snooping', showSnooping, SW);
  t.add('priv', 'show ip dhcp snooping binding', '||||Bindings', showBindings, SW);
  t.add('priv', 'show ip arp inspection', '||ARP information|ARP inspection', showDai, SW);
}

export default function register(t) {
  registerDhcp6(t);
  registerHsrp(t);
  registerProtection(t);
}
