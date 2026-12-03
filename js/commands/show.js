// Příkazy show.
import { MODELS, linkState, isPhysical, isTrunk, shortName, operSpeed, effectiveLinkLocal, sortedInterfaces, isSwitchport, portRuntime, addressOf } from '../core/device.js';
import { maskToPrefix, expandIpv6, compressIpv6 } from '../core/net.js';
import { runningConfig } from '../core/runconfig.js';

const BOTH = ['user', 'priv'];
const all = (s) => sortedInterfaces(s.device);
const v6 = (a) => compressIpv6(expandIpv6(a));

function ipBrief(s) {
  s.print('Interface              IP-Address      OK? Method Status                Protocol');
  for (const i of all(s)) {
    const st = linkState(s.device, i);
    const ip = addressOf(s.device, i)?.ip;
    const method = i.ip ? 'manual' : i.ipDhcp ? 'DHCP' : 'unset';
    s.print(`${i.name.padEnd(23)}${(ip || 'unassigned').padEnd(16)}YES ${method.padEnd(7)}${st.status.padEnd(22)}${st.protocol}`);
  }
}

function ipv6Brief(s) {
  for (const i of all(s)) {
    const st = linkState(s.device, i);
    s.print(`${i.name.padEnd(27)}[${st.status}/${st.protocol}]`);
    const ll = effectiveLinkLocal(i);
    if (!ll) s.print('    unassigned');
    else [ll, ...i.ipv6.map((a) => a.address)].forEach((a) => s.print(`    ${v6(a)}`));
  }
}

function describe(s, i) {
  const st = linkState(s.device, i);
  const err = s.device.runtime?.ports[i.name]?.errDisabled ? ' (err-disabled)' : '';
  s.print(`${i.name} is ${st.status}, line protocol is ${st.protocol}${err}`);
  s.print(`  Hardware is ${i.name.startsWith('Serial') ? 'WIC MBRD Serial' : 'Ethernet'}, address is ${i.mac} (bia ${i.mac})`);
  if (i.description) s.print(`  Description: ${i.description}`);
  if (i.encapsulation) s.print(`  Encapsulation 802.1Q Virtual LAN, Vlan ID ${i.encapsulation.vlan}.`);
  if (i.ip) s.print(`  Internet address is ${i.ip}/${maskToPrefix(i.mask)}`);
  const bw = i.name.startsWith('Serial') ? 1544 : parseInt(operSpeed(i), 10) * 1000;
  s.print(`  MTU 1500 bytes, BW ${bw} Kbit/sec, DLY 100 usec,`);
  if (isPhysical(i.name) && !i.name.startsWith('Serial')) {
    const duplex = i.duplex === 'auto' ? 'Auto-duplex' : `${i.duplex === 'full' ? 'Full' : 'Half'}-duplex`;
    s.print(`  ${st.up && i.duplex === 'auto' ? 'Full-duplex' : duplex}, ${st.up || i.speed !== 'auto' ? operSpeed(i) : 'Auto-speed'}`);
  }
  s.print('     0 packets input, 0 bytes, 0 no buffer');
  s.print('     0 input errors, 0 CRC, 0 frame, 0 overrun, 0 ignored');
}

function showInterfaces(s, { name }) {
  if (!name) return all(s).forEach((i) => describe(s, i));
  const i = s.device.interfaces[name];
  return i ? describe(s, i) : s.print("% Invalid input detected at '^' marker.");
}

function interfacesStatus(s) {
  s.print('Port      Name               Status       Vlan       Duplex  Speed Type');
  for (const i of all(s).filter((x) => isSwitchport(s.device, x.name) || x.routed)) {
    const st = linkState(s.device, i);
    const status = portRuntime(s.device, i.name).errDisabled ? 'err-disabled' : i.shutdown ? 'disabled' : st.up ? 'connected' : 'notconnect';
    const duplex = i.duplex === 'auto' ? (st.up ? 'a-full' : 'auto') : i.duplex;
    const speed = i.speed === 'auto' ? (st.up ? `a-${parseInt(operSpeed(i), 10)}` : 'auto') : i.speed;
    const type = i.name.startsWith('Fast') ? '10/100BaseTX' : '10/100/1000BaseTX';
    s.print(`${shortName(i.name).padEnd(10)}${i.description.slice(0, 18).padEnd(19)}${status.padEnd(13)}${String(i.routed ? 'routed' : isTrunk(i) ? 'trunk' : i.accessVlan).padEnd(11)}${duplex.padStart(6)}${String(speed).padStart(7)} ${type}`);
  }
}

function version(s) {
  const info = MODELS[s.device.type];
  const minutes = Math.floor((Date.now() - s.startedAt) / 60000);
  s.print(`Cisco IOS Software, Version ${info.version} (simulace)`);
  s.print(`\n${s.device.hostname} uptime is ${minutes} minutes`);
  s.print(`System image file is "flash:${info.image}"`);
  s.print(`\ncisco ${info.model} processor with 65536K bytes of memory.`);
  const count = (k) => all(s).filter((i) => isPhysical(i.name) && i.name.startsWith(k)).length;
  for (const [k, label] of [['FastEthernet', 'FastEthernet'], ['GigabitEthernet', 'Gigabit Ethernet'], ['Serial', 'Serial']]) {
    if (count(k)) s.print(`${count(k)} ${label} interfaces`);
  }
  s.print('\nConfiguration register is 0x2102');
}

function running(s) {
  const text = runningConfig(s.device);
  s.print(`Building configuration...\n\nCurrent configuration : ${text.length} bytes\n${text}`);
}

function startup(s) {
  if (!s.device.startupConfig) return s.print('startup-config is not present');
  return s.print(runningConfig(s.device.startupConfig));
}

function ssh(s) {
  const d = s.device;
  if (!d.rsaBits) {
    s.print('SSH Disabled - version 1.99');
    s.print('%Please create RSA keys to enable SSH (and of atleast 768 bits for SSH v2).');
    return;
  }
  s.print(`SSH Enabled - version ${d.sshVersion === 2 ? '2.0' : '1.99'}`);
  s.print(`Authentication timeout: ${d.sshTimeout || 120} secs; Authentication retries: ${d.sshRetries ?? 3}`);
}

export default function register(t) {
  const sh = 'Show running system information';
  const add = (modes, pattern, help, run, device) => t.add(modes, `show ${pattern}`, `${sh}|${help}`, run, device);
  add('priv', 'running-config', 'Current operating configuration', running);
  add('priv', 'startup-config', 'Contents of startup configuration', startup);
  add(BOTH, 'version', 'System hardware and software status', version);
  add(BOTH, 'ip interface brief', 'IP information|IP interface status and configuration|Brief summary', ipBrief);
  add(BOTH, 'ipv6 interface brief', 'IPv6 information|IPv6 interface status and configuration|Brief summary', ipv6Brief);
  add(BOTH, 'interfaces', 'Interface status and configuration', showInterfaces);
  add(BOTH, 'interfaces status', '|Show interface line status', interfacesStatus, 'switch');
  add(BOTH, 'interfaces <name:iface>', '|Interface name', showInterfaces);
  add(BOTH, 'ip ssh', '|Information on SSH', ssh);
  add(BOTH, 'history', 'Display the session command history', (s) => s.history.slice(-10).forEach((h) => s.print(`  ${h}`)));
  add(BOTH, 'clock', 'Display the system clock', (s) => s.print(`*${new Date().toUTCString()}`));
}
