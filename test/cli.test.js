import test from 'node:test';
import assert from 'node:assert/strict';
import { createDevice, linkState, normalize } from '../js/core/device.js';
import { Session } from '../js/core/cli.js';
import { runningConfig } from '../js/core/runconfig.js';
import { capture, describeChanges, groupChanges, summarize } from '../js/core/changes.js';
import { CAMPAIGNS } from '../js/campaigns/data.js';
import { createMissionState, checkSteps, restoreMissionState } from '../js/campaigns/engine.js';
import { MODES, filterGuide } from '../js/guide/data.js';
import { buildCommands } from '../js/commands/index.js';
import { tagsOf } from '../js/core/device.js';
import { distance } from '../js/core/explain.js';
import { type7, linkLocalFromMac, hostAddressError } from '../js/core/net.js';

function start(type) {
  const device = createDevice(type);
  const session = new Session(device);
  const run = (...lines) => lines.flatMap((l) => session.execute(l)).join('\n');
  return { device, session, run };
}

test('zkratky a přechody mezi režimy', () => {
  const { session, run } = start('router');
  run('en', 'conf t');
  assert.equal(session.prompt, 'Router(config)#');
  run('ho R1', 'int g0/0/0');
  assert.equal(session.prompt, 'R1(config-if)#');
  run('line con 0');
  assert.equal(session.prompt, 'R1(config-line)#');
  run('end');
  assert.equal(session.prompt, 'R1#');
});

test('chybové hlášky', () => {
  const { run } = start('router');
  run('enable');
  assert.match(run('co'), /Ambiguous command/);
  assert.match(run('configure'), /Incomplete command/);
  assert.match(run('show ip nonsense'), /\^\n% Invalid input/);
  assert.match(run('blabla'), /Unknown command/);
});

test('Tab a nápověda', () => {
  const { session, run } = start('switch');
  assert.equal(session.complete('en'), 'enable ');
  run('en');
  assert.equal(session.complete('conf'), 'configure ');
  assert.equal(session.complete('co'), null);
  assert.ok(session.helpFor('show ').some((l) => l.includes('running-config')));
  assert.ok(!session.helpFor('show ip ').some((l) => /\broute\b/.test(l)), 'switch nemá ip route');
  assert.equal(session.helpFor('co')[0], 'configure  copy');
});

test('router: adresa, zapnutí rozhraní a stav linky', () => {
  const { device, run } = start('router');
  run('en', 'conf t', 'interface gigabitEthernet 0/0/0', 'description LAN', 'ip address 192.168.1.1 255.255.255.0');
  const i = device.interfaces['GigabitEthernet0/0/0'];
  assert.equal(linkState(device, i).status, 'administratively down');
  run('no shut');
  assert.equal(linkState(device, i).status, 'down');
  i.cable = true;
  assert.equal(linkState(device, i).status, 'up');
  assert.match(run('do sh ip route'), /C\s+192\.168\.1\.0\/24/);
  assert.match(run('do ping 192.168.1.1'), /100 percent/);
  assert.match(run('int g0/0/1', 'ip address 192.168.1.2 255.255.255.0'), /overlaps/);
});

test('neplatné adresy', () => {
  assert.ok(hostAddressError('192.168.1.0', '255.255.255.0'));
  assert.ok(hostAddressError('192.168.1.255', '255.255.255.0'));
  assert.ok(hostAddressError('10.0.0.1', '255.0.255.0'));
  assert.equal(hostAddressError('10.0.0.1', '255.255.255.252'), null);
});

test('switch: IP jen na SVI, rozsah portů, brána', () => {
  const { device, run } = start('switch');
  run('en', 'conf t');
  assert.match(run('int f0/1', 'ip address 10.0.0.1 255.0.0.0'), /L2 links/);
  run('interface range fa0/1 - 4', 'shutdown');
  assert.equal(Object.values(device.interfaces).filter((i) => i.name.startsWith('Fast') && i.shutdown).length, 4);
  run('int vlan 1', 'ip address 10.0.0.2 255.255.255.0', 'no shutdown', 'exit', 'ip default-gateway 10.0.0.1');
  assert.equal(device.interfaces.Vlan1.ip, '10.0.0.2');
  assert.equal(device.defaultGateway, '10.0.0.1');
});

test('hesla, šifrování a enable', () => {
  const { session, run } = start('switch');
  run('en', 'conf t', 'enable secret class', 'line con 0', 'password cisco', 'login', 'exit', 'service password-encryption', 'end');
  const config = run('show run');
  assert.ok(!config.includes('class'));
  assert.ok(config.includes(`password 7 ${type7('cisco')}`));
  run('disable', 'enable');
  assert.equal(session.hidden, true);
  run('class');
  assert.equal(session.prompt, 'Switch#');
});

test('type 7 odpovídá známé hodnotě', () => {
  assert.equal(type7('cisco'), '02050D480809');
});

test('SSH vyžaduje hostname a doménu', () => {
  const { device, run } = start('router');
  run('en', 'conf t');
  assert.match(run('crypto key generate rsa'), /domain-name first/);
  run('hostname R1', 'ip domain-name lab.local', 'crypto key generate rsa', '1024');
  assert.equal(device.rsaBits, 1024);
});

test('IPv6 a link-local', () => {
  const { device, run } = start('router');
  run('en', 'conf t', 'ipv6 unicast-routing', 'int g0/0/0', 'ipv6 address 2001:db8:acad:1::1/64', 'ipv6 address fe80::1 link-local');
  const i = device.interfaces['GigabitEthernet0/0/0'];
  assert.equal(i.ipv6.length, 1);
  assert.equal(i.linkLocal, 'fe80::1');
  assert.equal(linkLocalFromMac('00d0.bc4a.0001'), 'FE80::2D0:BCFF:FE4A:1');
});

test('uložení a reload', () => {
  const { device, session, run } = start('router');
  run('en', 'conf t', 'hostname Saved', 'end', 'copy run start', '', 'conf t', 'hostname Lost', 'end');
  run('reload', 'no', '');
  assert.equal(device.hostname, 'Saved');
  assert.equal(session.prompt, 'Saved>');
});

test('víceřádkový banner, filtry a přihlášení na konzoli', () => {
  const { device, session, run } = start('router');
  run('en', 'conf t', 'banner motd #', 'Pozor!', '#');
  assert.equal(device.banner, 'Pozor!');
  run('line con 0', 'password abc', 'login', 'end');
  assert.equal(run('sh run | include hostname'), 'hostname Router');
  run('exit');
  assert.match(run(''), /Pozor!/);
  assert.equal(session.prompt, 'Password: ');
  run('abc');
  assert.equal(session.prompt, 'Router>');
});

test('každý příkaz running-config jde znovu zadat', () => {
  const a = start('router');
  a.run('en', 'conf t', 'hostname R1', 'int g0/0/0', 'ip address 10.1.1.1 255.255.255.0', 'no shut', 'exit',
    'line vty 0 4', 'transport input ssh', 'login local', 'end');
  const b = start('router');
  b.run('en', 'conf t');
  const lines = runningConfig(a.device).split('\n')
    .filter((l) => l && !/^(!|version|end)/.test(l));
  // Jako ve skutečném IOS se "no shutdown" do výpisu neukládá.
  const output = b.run(...lines, 'int g0/0/0', 'no shutdown');
  assert.ok(!output.includes('% Invalid'), output);
  assert.equal(runningConfig(b.device), runningConfig(a.device));
});

test('VLAN: vytvoření, přiřazení portů a výpis', () => {
  const { device, session, run } = start('switch');
  run('en', 'conf t', 'vlan 10', 'name Studenti');
  assert.equal(session.prompt, 'Switch(config-vlan)#');
  run('int range f0/1 - 3', 'switchport mode access', 'switchport access vlan 10');
  assert.match(run('int f0/4', 'sw acc vlan 20'), /Creating vlan 20/);
  assert.match(run('do sh vlan br'), /10\s+Studenti\s+active\s+Fa0\/1, Fa0\/2, Fa0\/3/);
  run('no vlan 20');
  assert.doesNotMatch(run('do sh vlan br'), /Fa0\/4\b/);
  assert.match(run('vlan 1', 'name x'), /may not have its name changed/);
  assert.equal(device.vlans[10], 'Studenti');
});

test('trunk, povolené VLAN, DTP', () => {
  const { device, run } = start('switch');
  run('en', 'conf t', 'int g0/1', 'switchport mode trunk', 'switchport trunk native vlan 99',
    'switchport trunk allowed vlan 10,20,30-32', 'switchport trunk allowed vlan remove 31', 'switchport trunk allowed vlan add 99');
  assert.equal(run('do sh int trunk'), '');
  device.interfaces['GigabitEthernet0/1'].cable = true;
  assert.match(run('do sh int trunk'), /Gi0\/1\s+10,20,30,32,99/);
  assert.match(run('do sh int g0/1 switchport'), /Trunking Native Mode VLAN: 99/);
  assert.match(run('do sh run'), /switchport trunk allowed vlan 10,20,30,32,99/);
  assert.match(run('switchport mode dynamic auto', 'switchport nonegotiate'), /Command rejected/);
  assert.match(run('int vlan 1', 'switchport mode access'), /Invalid/);
});

test('SVI správy je up jen s aktivním portem ve VLAN', () => {
  const { device, run } = start('switch');
  run('en', 'conf t', 'int vlan 99', 'ip address 10.0.99.2 255.255.255.0');
  const svi = device.interfaces.Vlan99;
  const f1 = device.interfaces['FastEthernet0/1'];
  f1.cable = true;
  assert.equal(linkState(device, svi).up, false);
  run('int f0/1', 'switchport access vlan 99');
  assert.equal(linkState(device, svi).up, true);
});

test('router-on-a-stick', () => {
  const { device, run } = start('router');
  run('en', 'conf t', 'int g0/0/1.10');
  assert.match(run('ip address 192.168.10.1 255.255.255.0'), /only allowed/);
  run('encapsulation dot1Q 10', 'ip address 192.168.10.1 255.255.255.0');
  assert.match(run('int g0/0/1.20', 'encapsulation dot1q 10'), /not permitted/);
  run('encapsulation dot1q 20', 'ip address 192.168.20.1 255.255.255.0');
  const sub = device.interfaces['GigabitEthernet0/0/1.10'];
  assert.equal(linkState(device, sub).up, false);
  run('int g0/0/1', 'no shut');
  device.interfaces['GigabitEthernet0/0/1'].cable = true;
  assert.equal(linkState(device, sub).up, true);
  assert.match(run('do sh ip route'), /192\.168\.20\.0\/24 is directly connected, GigabitEthernet0\/0\/1\.20/);
  assert.match(run('do sh run'), /interface GigabitEthernet0\/0\/1\.10\n encapsulation dot1Q 10\n ip address/);
});

test('vlan.dat přežije reload, po smazání zmizí', () => {
  const { device, run } = start('switch');
  run('en', 'conf t', 'vlan 10', 'end', 'erase startup-config', '', 'reload', '');
  assert.ok(device.vlans[10]);
  run('', 'en', 'delete vlan.dat', '', '', 'reload', '');
  assert.equal(device.vlans[10], undefined);
});

test('starší uložené zařízení se doplní', () => {
  const old = createDevice('switch');
  delete old.vlans;
  delete old.interfaces['FastEthernet0/1'].accessVlan;
  normalize(old);
  assert.equal(old.vlans[1], 'default');
  assert.equal(old.interfaces['FastEthernet0/1'].accessVlan, 1);
});

function secureSwitch(...extra) {
  const lab = start('switch');
  lab.run('en', 'conf t', 'int f0/1', ...extra);
  lab.port = lab.device.interfaces['FastEthernet0/1'];
  lab.port.cable = true;
  lab.run('');
  lab.run('do show clock');
  return lab;
}

test('port security: sticky, porušení, err-disabled a obnova', () => {
  const lab = secureSwitch();
  assert.match(lab.run('switchport port-security'), /is a dynamic port/);
  lab.run('switchport mode access', 'switchport port-security', 'switchport port-security mac-address sticky');
  assert.equal(lab.port.psec.stickyMacs.length, 1);
  assert.match(lab.run('do sh run'), /mac-address sticky 0050\.7966/);
  lab.port.peerMac = '0090.0c11.2222';
  assert.match(lab.run('do show clock'), /PSECURE_VIOLATION/);
  assert.equal(linkState(lab.device, lab.port).up, false);
  assert.match(lab.run('do sh int status'), /err-disabled/);
  assert.match(lab.run('do sh port-security int f0/1'), /Secure-shutdown/);
  delete lab.port.peerMac;
  lab.run('no shutdown');
  assert.equal(linkState(lab.device, lab.port).up, false, 'samotné no shutdown nestačí');
  lab.run('shutdown', 'no shutdown');
  assert.equal(linkState(lab.device, lab.port).up, true);
});

test('port security: restrict port nevypne', () => {
  const lab = secureSwitch('switchport mode access', 'switchport port-security violation restrict', 'switchport port-security');
  lab.port.peerMac = '0090.0c11.2222';
  lab.run('do show clock');
  assert.equal(linkState(lab.device, lab.port).up, true);
  assert.match(lab.run('do sh port-security'), /Fa0\/1\s+1\s+1\s+1\s+Restrict/);
});

test('BPDU Guard vypne port se switchem', () => {
  const lab = secureSwitch('spanning-tree portfast', 'spanning-tree bpduguard enable');
  lab.port.peer = 'switch';
  assert.match(lab.run('do show clock'), /BLOCK_BPDUGUARD/);
  assert.match(lab.run('do sh int f0/1'), /err-disabled/);
});

test('STP priorita a výpis', () => {
  const lab = secureSwitch();
  assert.match(lab.run('exit', 'spanning-tree vlan 1 priority 100'), /increments of 4096/);
  lab.run('spanning-tree mode rapid-pvst', 'spanning-tree vlan 1 root primary');
  const out = lab.run('do sh spanning-tree');
  assert.match(out, /protocol rstp/);
  assert.match(out, /Priority\s+24577/);
  assert.match(out, /Fa0\/1\s+Desg FWD 19/);
});

test('EtherChannel: svazek, propagace nastavení a neshoda', () => {
  const { device, run } = start('switch');
  run('en', 'conf t', 'int range f0/1 - 2', 'channel-group 1 mode active');
  for (const n of [1, 2]) Object.assign(device.interfaces[`FastEthernet0/${n}`], { cable: true, peer: 'switch' });
  assert.match(run('int f0/3', 'channel-group 1 mode desirable'), /protocol is different/);
  run('int port-channel 1', 'switchport mode trunk');
  assert.equal(device.interfaces['FastEthernet0/2'].swMode, 'trunk');
  assert.match(run('do sh etherchannel summary'), /Po1\(SU\)\s+LACP\s+Fa0\/1\(P\) Fa0\/2\(P\)/);
  assert.match(run('do sh int trunk'), /^Po1/m);
  run('int f0/2', 'switchport mode access');
  assert.match(run('do sh etherchannel summary'), /Fa0\/2\(s\)/);
});

test('konfigurace switche z výpisu jde znovu zadat', () => {
  const a = start('switch');
  a.run('en', 'conf t', 'spanning-tree portfast default', 'spanning-tree vlan 1 priority 4096',
    'int range f0/1 - 2', 'switchport mode trunk', 'channel-group 2 mode on',
    'int f0/5', 'switchport mode access', 'switchport port-security maximum 3',
    'switchport port-security mac-address 0000.1111.2222', 'switchport port-security');
  const b = start('switch');
  b.run('en', 'conf t');
  const out = b.run(...runningConfig(a.device).split('\n').filter((l) => l && !/^(!|version|end)/.test(l)), 'int vlan 1', 'shutdown');
  assert.ok(!/Invalid|rejected/.test(out), out);
  assert.equal(runningConfig(b.device), runningConfig(a.device));
});

function lan() {
  const lab = start('router');
  lab.run('en', 'conf t', 'int g0/0/0', 'ip address 192.168.1.1 255.255.255.0', 'no shut', 'int g0/0/1',
    'ip address 10.0.0.1 255.255.255.252', 'no shut', 'exit');
  lab.device.interfaces['GigabitEthernet0/0/0'].cable = true;
  lab.device.interfaces['GigabitEthernet0/0/1'].cable = true;
  return lab;
}

test('statické, výchozí a plovoucí cesty', () => {
  const { device, run } = lan();
  run('ip route 172.16.0.0 255.255.0.0 10.0.0.2', 'ip route 0.0.0.0 0.0.0.0 g0/0/1 10.0.0.2',
    'ip route 172.16.0.0 255.255.0.0 192.168.1.2 200', 'ip route 8.8.8.0 255.255.255.0 99.9.9.9');
  let out = run('do sh ip route');
  assert.match(out, /Gateway of last resort is 10\.0\.0\.2/);
  assert.match(out, /172\.16\.0\.0\/16 \[1\/0\] via 10\.0\.0\.2/);
  assert.doesNotMatch(out, /\[200\/0\]|8\.8\.8\.0/);
  run('int g0/0/1', 'shutdown');
  out = run('do sh ip route static');
  assert.match(out, /\[200\/0\] via 192\.168\.1\.2/);
  assert.match(run('exit', 'ip route 10.1.1.1 255.255.255.0 10.0.0.2'), /Inconsistent/);
  run('no ip route 172.16.0.0 255.255.0.0');
  assert.equal(device.routes.filter((r) => r.net === '172.16.0.0').length, 0);
});

test('IPv6 statická cesta', () => {
  const { run } = lan();
  run('int g0/0/0', 'ipv6 address 2001:db8:1::1/64', 'exit');
  assert.match(run('ipv6 route ::/0 fe80::2'), /Interface has to be specified/);
  run('ipv6 route 2001:db8:2::/64 2001:db8:1::2');
  assert.match(run('do sh ipv6 route'), /S\s+2001:DB8:2::\/64 \[1\/0\]\n\s+via 2001:DB8:1::2/);
});

test('DHCP server přidělí první volnou adresu a ping projde', () => {
  const { session, device, run } = lan();
  run('ip dhcp excluded-address 192.168.1.1 192.168.1.9', 'ip dhcp pool LAN');
  assert.equal(session.prompt, 'Router(dhcp-config)#');
  run('network 192.168.1.0 255.255.255.0', 'default-router 192.168.1.1', 'dns-server 8.8.8.8');
  assert.equal(device.runtime.leases['GigabitEthernet0/0/0'].ip, '192.168.1.10');
  assert.match(run('end', 'show ip dhcp binding'), /192\.168\.1\.10/);
  assert.match(run('ping 192.168.1.10'), /100 percent/);
  run('conf t', 'ip dhcp excluded-address 192.168.1.10', 'end');
  assert.equal(device.runtime.leases['GigabitEthernet0/0/0'].ip, '192.168.1.11');
});

test('DHCP klient získá adresu a výchozí cestu', () => {
  const { run } = lan();
  assert.match(run('int g0/0/1', 'ip address dhcp'), /DHCP-6-ADDRESS_ASSIGN/);
  assert.match(run('do sh ip int br'), /203\.0\.113\.10\s+YES DHCP/);
  assert.match(run('do sh ip route'), /S\*\s+0\.0\.0\.0\/0 \[254\/0\] via 203\.0\.113\.1/);
});

test('konfigurace s cestami a DHCP jde znovu zadat', () => {
  const a = lan();
  a.run('ip dhcp excluded-address 192.168.1.1', 'ip dhcp pool LAN', 'network 192.168.1.0 255.255.255.0', 'lease 2 0 0',
    'exit', 'ip route 0.0.0.0 0.0.0.0 10.0.0.2 5', 'ipv6 route ::/0 g0/0/1 fe80::2', 'int g0/0/0', 'ip helper-address 10.0.0.2', 'end');
  const b = start('router');
  b.run('en', 'conf t');
  const out = b.run(...runningConfig(a.device).split('\n').filter((l) => l && !/^(!|version|end)/.test(l)),
    'int g0/0/0', 'no shut', 'int g0/0/1', 'no shut');
  assert.ok(!/Invalid|Incomplete/.test(out), out);
  assert.equal(runningConfig(b.device), runningConfig(a.device));
});

function v6lan(...extra) {
  const lab = lan();
  lab.run('ipv6 unicast-routing', 'int g0/0/0', 'ipv6 address 2001:db8:1::1/64', ...extra);
  return lab;
}
const v6client = (lab) => lab.device.runtime.v6['GigabitEthernet0/0/0'];

test('SLAAC, bezstavové a stavové DHCPv6', () => {
  const lab = v6lan();
  assert.deepEqual(v6client(lab).methods, ['SLAAC']);
  assert.match(lab.run('do ping ' + v6client(lab).addresses[0]), /100 percent/);
  lab.run('exit', 'ipv6 dhcp pool P6', 'dns-server 2001:db8::53', 'address prefix 2001:db8:1::/64',
    'int g0/0/0', 'ipv6 dhcp server P6', 'ipv6 nd other-config-flag');
  assert.deepEqual(v6client(lab).methods, ['SLAAC', 'bezstavové DHCPv6']);
  lab.run('ipv6 nd managed-config-flag', 'ipv6 nd prefix default no-autoconfig');
  assert.deepEqual(v6client(lab).addresses, ['2001:DB8:1::1000']);
  assert.match(lab.run('do sh ipv6 dhcp binding'), /2001:DB8:1::1000/);
});

test('HSRP je aktivní a virtuální adresa odpovídá', () => {
  const lab = lan();
  lab.run('int g0/0/0');
  assert.match(lab.run('standby 1 ip 10.9.9.9'), /not within a subnet/);
  assert.match(lab.run('standby 1 ip 192.168.1.254'), /HSRP-5-STATECHANGE.*Active/);
  lab.run('standby 1 priority 150', 'standby 1 preempt');
  assert.match(lab.run('do sh standby brief'), /Gi0\/0\/0\s+1\s+150 P Active/);
  assert.match(lab.run('do ping 192.168.1.254'), /100 percent/);
});

test('DHCP snooping blokuje falešný server a DAI útočníka', () => {
  const lab = secureSwitch('switchport mode access');
  lab.port.peer = 'rogue';
  assert.doesNotMatch(lab.run('do show clock'), /SNOOPING/);
  assert.match(lab.run('exit', 'ip dhcp snooping', 'ip dhcp snooping vlan 1'), /UNTRUSTED_PORT/);
  lab.port.peer = 'pc';
  assert.match(lab.run('do sh ip dhcp snooping binding'), /Total number of bindings: 1/);
  assert.doesNotMatch(lab.run('ip arp inspection vlan 1'), /SW_DAI/);
  lab.port.peer = 'attacker';
  assert.match(lab.run('do show clock'), /SW_DAI/);
  assert.doesNotMatch(lab.run('do show clock'), /SW_DAI/, 'hlásí se jen jednou');
});

test('konfigurace s HSRP, DHCPv6 a ochranami jde znovu zadat', () => {
  const replay = (type, a, ...after) => {
    const b = start(type);
    b.run('en', 'conf t');
    const out = b.run(...runningConfig(a.device).split('\n').filter((l) => l && !/^(!|version|end)/.test(l)), ...after);
    assert.ok(!/Invalid|Incomplete/.test(out), out);
    assert.equal(runningConfig(b.device), runningConfig(a.device));
  };
  const router = v6lan('standby version 2', 'standby 300 ip 192.168.1.254', 'ipv6 dhcp server P6', 'ipv6 nd other-config-flag');
  router.run('exit', 'ipv6 dhcp pool P6', 'dns-server 2001:db8::53', 'domain-name lab.local');
  replay('router', router, 'int g0/0/0', 'no shut', 'int g0/0/1', 'no shut');
  const sw = start('switch');
  sw.run('en', 'conf t', 'ip dhcp snooping', 'ip dhcp snooping vlan 10,20', 'ip arp inspection vlan 10',
    'ip arp inspection validate ip src-mac', 'int g0/1', 'ip dhcp snooping trust', 'ip arp inspection trust');
  replay('switch', sw, 'int vlan 1', 'shutdown');
});

test('L3 switch: směrování mezi VLAN přes SVI', () => {
  const { session, device, run } = start('l3switch');
  run('en', 'conf t', 'vlan 10', 'vlan 20', 'int g1/0/1', 'switchport mode access', 'switchport access vlan 10',
    'int g1/0/2', 'switchport mode access', 'switchport access vlan 20',
    'int vlan 10', 'ip address 192.168.10.1 255.255.255.0', 'int vlan 20', 'ip address 192.168.20.1 255.255.255.0');
  assert.equal(session.prompt, 'Switch(config-if)#');
  device.interfaces['GigabitEthernet1/0/1'].cable = true;
  device.interfaces['GigabitEthernet1/0/2'].cable = true;
  assert.match(run('do sh ip route'), /ICMP redirect cache is empty/);
  run('exit', 'ip routing');
  assert.match(run('do sh ip route'), /192\.168\.20\.0\/24 is directly connected, Vlan20/);
});

test('L3 switch: směrovaný port, statická cesta a DHCP', () => {
  const { device, run } = start('l3switch');
  run('en', 'conf t', 'ip routing', 'int g1/0/24');
  assert.match(run('ip address 10.0.0.1 255.255.255.252'), /L2 links/);
  run('no switchport', 'ip address 10.0.0.1 255.255.255.252');
  assert.match(run('switchport mode access'), /Invalid/);
  const port = device.interfaces['GigabitEthernet1/0/24'];
  port.cable = true;
  run('exit', 'ip route 0.0.0.0 0.0.0.0 10.0.0.2');
  assert.match(run('do sh ip route'), /S\*\s+0\.0\.0\.0\/0/);
  assert.match(run('do sh int status'), /Gi1\/0\/24\s+connected\s+routed/);
  assert.doesNotMatch(run('do sh vlan br'), /Gi1\/0\/24/);
  run('ip dhcp pool V1', 'network 192.168.1.0 255.255.255.0', 'int vlan 1', 'ip address 192.168.1.1 255.255.255.0', 'no shut');
  device.interfaces['GigabitEthernet1/0/1'].cable = true;
  run('exit');
  assert.ok(device.runtime.leases.Vlan1);
  run('int g1/0/24', 'switchport');
  assert.equal(port.ip, null);
});

test('L3 příkazy nejsou na 2960 ani na routeru', () => {
  const sw = start('switch');
  sw.run('en', 'conf t');
  assert.match(sw.run('ip routing'), /Invalid/);
  assert.match(sw.run('int f0/1', 'no switchport'), /Invalid/);
  assert.match(sw.run('switchport'), /Incomplete/);
  const r = start('router');
  r.run('en', 'conf t');
  assert.match(r.run('vlan 10'), /Invalid/);
});

test('konfigurace L3 switche jde znovu zadat', () => {
  const a = start('l3switch');
  a.run('en', 'conf t', 'ip routing', 'int g1/0/24', 'no switchport', 'ip address 10.0.0.1 255.255.255.252',
    'int vlan 10', 'ip address 192.168.10.1 255.255.255.0', 'standby 10 ip 192.168.10.254', 'exit', 'ip route 0.0.0.0 0.0.0.0 10.0.0.2');
  const b = start('l3switch');
  b.run('en', 'conf t');
  const out = b.run(...runningConfig(a.device).split('\n').filter((l) => l && !/^(!|version|end)/.test(l)), 'int vlan 1', 'shutdown');
  assert.ok(!/Invalid|Incomplete/.test(out), out);
  assert.equal(runningConfig(b.device), runningConfig(a.device));
});

test('česká vysvětlení chyb', () => {
  const { session, run } = start('switch');
  const why = (line) => {
    run(line);
    return session.explain();
  };
  assert.match(why('configure terminal'), /privilegovaný režim.*"enable"/);
  run('enable');
  assert.match(why('hostname S1'), /globální konfigurace.*configure terminal/);
  assert.match(why('shwo version'), /"show"/);
  assert.equal(why('show version'), null);
  run('conf t', 'int f0/1');
  assert.match(why('switchport acces vlna 10'), /"vlan"/);
  assert.match(why('show vlan brief'), /"do"/);
  assert.match(why('switchport mode'), /není celý/);
  assert.match(why('s'), /jednoznačná|celý|neznám/);
  assert.equal(distance('shwo', 'show'), 1);
});

function changed(lab, ...lines) {
  const before = capture(lab.device);
  lab.run(...lines);
  return groupChanges(describeChanges(before, capture(lab.device))).join('\n');
}

test('popis změn: VLAN, rozsah portů, hesla bez prozrazení', () => {
  const lab = start('switch');
  lab.run('en', 'conf t');
  assert.match(changed(lab, 'vlan 10', 'name Studenti'), /Vznikla VLAN 10 \(Studenti\)/);
  assert.match(changed(lab, 'int range f0/1 - 6', 'switchport access vlan 10'), /Fa0\/1 … Fa0\/6 \(6 portů\): access VLAN 10/);
  const secret = changed(lab, 'enable secret tajneheslo', 'line con 0', 'password jineheslo');
  assert.match(secret, /enable secret nastaveno/);
  assert.doesNotMatch(secret, /tajneheslo|jineheslo/);
  assert.equal(changed(lab, 'do show vlan brief'), '');
  assert.match(changed(lab, 'do copy run start', ''), /uložena/);
});

test('popis změn: router a nedosažitelná cesta', () => {
  const lab = lan();
  assert.match(changed(lab, 'ip route 8.8.8.0 255.255.255.0 99.9.9.9'), /zatím není ve směrovací tabulce/);
  assert.match(changed(lab, 'int g0/0/0', 'shutdown'), /Gi0\/0\/0: stav linky: administratively down/);
});

test('shrnutí bez změny', () => {
  const lab = start('switch');
  const state = capture(lab.device);
  const base = { before: state, after: state, command: 'x', failed: false, waiting: false, context: null };
  assert.match(summarize({ ...base, modeBefore: { mode: 'user', context: null }, mode: 'priv' }).lines[0], /privilegovaném/);
  assert.equal(summarize({ ...base, failed: true, modeBefore: { mode: 'user', context: null }, mode: 'user' }).kind, 'error');
});

for (const campaign of CAMPAIGNS) {
  for (const mission of campaign.missions) {
    test(`mise ${campaign.id}/${mission.id} jde splnit`, () => {
      const state = createMissionState(mission);
      const session = new Session(state.device);
      state.executed = session.executed;
      assert.ok(checkSteps(mission, state, session.mode).every((done) => !done), 'na začátku nic splněno');
      for (const line of mission.solution) {
        if (line === '?') session.helpFor('');
        else assert.ok(!session.execute(line).some((l) => /Invalid|Incomplete|Ambiguous/.test(l)), line);
        checkSteps(mission, state, session.mode);
      }
      assert.deepEqual(checkSteps(mission, state, session.mode), mission.steps.map(() => true));
      const restored = restoreMissionState(JSON.parse(JSON.stringify(state)));
      assert.ok(checkSteps(mission, restored, 'user').every(Boolean), 'postup přežije obnovení stránky');
    });
  }
}

test('mise přijme zkratky', () => {
  const mission = CAMPAIGNS[0].missions[1];
  const state = createMissionState(mission);
  const session = new Session(state.device);
  state.executed = session.executed;
  ['en', 'conf t', 'ho S1', 'no ip domain-lo', 'do sh run', 'end', 'wr'].forEach((l) => session.execute(l));
  assert.deepEqual(checkSteps(mission, state, session.mode), [true, true, true, true]);
});

test('každý příklad z příručky simulátor zná', () => {
  const tree = buildCommands();
  const tags = ['switch', 'router', 'l3switch'].map((type) => tagsOf({ type }));
  const broken = [];
  for (const mode of MODES) {
    for (const [, example, , need] of mode.commands) {
      const targets = tags.filter((t) => !need || t.includes(need));
      for (const target of targets) {
        // Jména rozhraní se mezi modely liší, parser je tu jen rozebírá.
        if (tree.parse(mode.id, example, target).error) broken.push(`${mode.id}: ${example} [${target}]`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test('hledání v příručce nerozlišuje diakritiku a respektuje zařízení', () => {
  const found = filterGuide(tagsOf({ type: 'switch' }), 'heslo');
  assert.ok(found.some((m) => m.id === 'line'));
  assert.deepEqual(filterGuide(tagsOf({ type: 'switch' }), 'zaradi'), filterGuide(tagsOf({ type: 'switch' }), 'zařadí'));
  assert.equal(filterGuide(tagsOf({ type: 'router' }), 'vlan brief').length, 0);
});
