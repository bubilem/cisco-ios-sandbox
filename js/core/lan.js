// Chování LAN za routerem (IPv6 adresace klientů, HSRP) a ochrany na switchi.
import {
  linkState, sortedInterfaces, isPhysical, isSwitchport, isSubinterface, peerMac, accessVlanOf, portRuntime,
} from './device.js';
import { ipv6Network, linkLocalFromMac, expandIpv6, compressIpv6 } from './net.js';

const lanInterfaces = (device) => sortedInterfaces(device).filter((i) => /^(Gigabit|Vlan)/.test(i.name));
const clientMac = (i) => `0060.3e${(isSubinterface(i.name) ? Number(i.name.split('.')[1]) % 256 : 0)
  .toString(16).padStart(2, '0')}.${i.mac.slice(-4)}`;

// Jak počítač za rozhraním získá IPv6 adresu, podle příznaků A, M a O v Router Advertisement.
export function evaluateIpv6Clients(device) {
  const clients = {};
  for (const i of lanInterfaces(device)) {
    if (!device.ipv6Routing || !i.ipv6.length || !linkState(device, i).up) continue;
    const pool = i.dhcp6Server ? device.dhcp6.pools[i.dhcp6Server] : null;
    const client = { addresses: [], methods: [], dns: [] };
    const first = i.ipv6[0];
    if (!i.ndNoAutoconfig && first.prefix === 64) {
      const network = expandIpv6(ipv6Network(first.address, 64)).slice(0, 4);
      const host = expandIpv6(linkLocalFromMac(clientMac(i))).slice(4);
      client.addresses.push(compressIpv6([...network, ...host]));
      client.methods.push('SLAAC');
    }
    if (i.ndManaged && pool?.prefix) {
      const groups = expandIpv6(ipv6Network(pool.prefix.address, pool.prefix.prefix));
      groups[7] = 0x1000;
      client.addresses.push(compressIpv6(groups));
      client.methods.push('stavové DHCPv6');
    } else if (i.ndOther && pool) {
      client.methods.push('bezstavové DHCPv6');
    }
    if (pool && (i.ndManaged || i.ndOther)) client.dns = pool.dns;
    if (client.addresses.length) clients[i.name] = client;
  }
  return clients;
}

export function hsrpGroups(device) {
  return sortedInterfaces(device).flatMap((i) => Object.entries(i.standby || {}).map(([group, g]) => {
    const id = Number(group);
    const mac = i.standbyVersion === 2 ? `0000.0c9f.f${id.toString(16).padStart(3, '0')}` : `0000.0c07.ac${id.toString(16).padStart(2, '0')}`;
    return {
      iface: i.name, group: id, ip: g.ip, priority: g.priority, preempt: g.preempt, mac,
      // Na jediném routeru není s kým soupeřit, takže aktivní skupina je vždy Active.
      state: g.ip && i.ip && linkState(device, i).up ? 'Active' : 'Init',
    };
  }));
}

export function evaluateHsrp(device) {
  const log = [];
  const previous = device.runtime.hsrp || {};
  device.runtime.hsrp = {};
  for (const g of hsrpGroups(device)) {
    const key = `${g.iface}:${g.group}`;
    device.runtime.hsrp[key] = g.state;
    const before = previous[key] || 'Init';
    if (before !== g.state) {
      log.push(`%HSRP-5-STATECHANGE: ${g.iface} Grp ${g.group} state ${before === 'Init' ? 'Standby' : before} -> ${g.state}`);
    }
  }
  return log;
}

export const snoopingOn = (device, vlan) => device.snoop.enabled && device.snoop.vlans.includes(vlan);
export const daiOn = (device, vlan) => device.dai.vlans.includes(vlan);

const hostPorts = (device) => sortedInterfaces(device)
  .filter((i) => isPhysical(i.name) && isSwitchport(device, i.name) && linkState(device, i).up);

// Tabulka vazeb: počítače na nedůvěryhodných portech sledovaných VLAN, které dostaly adresu z DHCP.
export function snoopingBindings(device) {
  return hostPorts(device)
    .filter((i) => (i.peer || 'pc') === 'pc' && !i.snoopTrust && snoopingOn(device, accessVlanOf(i)))
    .map((i) => ({
      mac: peerMac(i), vlan: accessVlanOf(i), iface: i.name,
      ip: `192.168.${accessVlanOf(i) % 256}.${100 + (parseInt(i.mac.slice(-4), 16) % 100)}`,
    }));
}

// Útoky a jejich zachycení. Každé zjištění se ohlásí jen jednou.
export function evaluateProtection(device) {
  const log = [];
  const bound = new Set(snoopingBindings(device).map((b) => b.iface));
  for (const port of hostPorts(device)) {
    const rt = portRuntime(device, port.name);
    const vlan = accessVlanOf(port);
    let alert = null;
    if (port.peer === 'rogue' && !port.snoopTrust && snoopingOn(device, vlan)) {
      alert = `%DHCP_SNOOPING-5-DHCP_SNOOPING_UNTRUSTED_PORT: DHCP_SNOOPING drop message on untrusted port, message type: DHCPOFFER, MAC sa: ${peerMac(port)}, port ${port.name}`;
    } else if (daiOn(device, vlan) && !port.arpTrust && port.peer !== 'switch'
      && (port.peer === 'attacker' || !bound.has(port.name))) {
      alert = `%SW_DAI-4-DHCP_SNOOPING_DENY: 1 Invalid ARPs (Req) on ${port.name}, vlan ${vlan}.([${peerMac(port)}])`;
    }
    if (alert && rt.alert !== alert) {
      log.push(alert);
      if (alert.startsWith('%SW_DAI')) rt.arpDrops = (rt.arpDrops || 0) + 1;
    }
    rt.alert = alert;
  }
  return log;
}

// Srozumitelné vysvětlení pro vizualizaci.
export function threatStatus(device, port) {
  if (!linkState(device, port).up) return null;
  const vlan = accessVlanOf(port);
  if (port.peer === 'rogue') {
    return !port.snoopTrust && snoopingOn(device, vlan)
      ? 'Falešný DHCP server je zablokován (DHCP snooping).'
      : 'Pozor: falešný DHCP server rozdává adresy!';
  }
  if (port.peer === 'attacker') {
    return !port.arpTrust && daiOn(device, vlan)
      ? 'ARP spoofing je zablokován (Dynamic ARP Inspection).'
      : 'Pozor: útočník podvrhuje ARP odpovědi!';
  }
  return portRuntime(device, port.name).alert ? 'DAI zahazuje ARP: k portu není vazba v DHCP snooping.' : null;
}
