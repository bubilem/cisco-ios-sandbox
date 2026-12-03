// Simulace DHCP: počítače za LAN rozhraními a klient směrem k "poskytovateli".
import { linkState, sortedInterfaces, isSubinterface, parentName } from './device.js';
import { ipToInt, intToIp, maskToPrefix, networkOf, sameSubnet } from './net.js';

// Pool, do jehož sítě patří adresa rozhraní.
export const poolFor = (device, iface) => Object.entries(device.dhcp.pools)
  .find(([, p]) => p.network && iface.ip && networkOf(iface.ip, p.mask) === p.network);

const excluded = (device, ip) => device.dhcp.excluded
  .some(([lo, hi]) => ipToInt(ip) >= ipToInt(lo) && ipToInt(ip) <= ipToInt(hi));

export function poolCounts(device, name) {
  const pool = device.dhcp.pools[name];
  const total = pool.network ? Math.max(0, 2 ** (32 - maskToPrefix(pool.mask)) - 2) : 0;
  const leased = Object.values(device.runtime.leases).filter((l) => l.pool === name).length;
  return { total, leased };
}

function freeAddress(device, pool, taken) {
  const first = ipToInt(pool.network) + 1;
  const size = 2 ** (32 - maskToPrefix(pool.mask)) - 2;
  for (let n = first; n < first + Math.min(size, 70000); n++) {
    const ip = intToIp(n >>> 0);
    if (!excluded(device, ip) && !taken.has(ip)) return ip;
  }
  return null;
}

// Za každým aktivním LAN rozhraním (i podrozhraním) je jeden počítač.
const clientMac = (iface) => `0060.2f${(isSubinterface(iface.name) ? Number(iface.name.split('.')[1]) % 256 : 0)
  .toString(16).padStart(2, '0')}.${iface.mac.slice(-4)}`;

export function evaluateDhcp(device) {
  const log = [];
  device.runtime.leases ||= {};
  device.runtime.client ||= {};
  const ifaces = sortedInterfaces(device).filter((i) => !/^(Serial|Loopback)/.test(i.name));
  const own = new Set(ifaces.map((i) => i.ip).filter(Boolean));

  for (const i of ifaces) {
    const up = linkState(device, i).up;

    // Router jako klient.
    if (i.ipDhcp && up && !isSubinterface(i.name)) {
      if (!device.runtime.client[i.name]) {
        const net = `203.0.${113 + Object.keys(device.runtime.client).length}`;
        const lease = { ip: `${net}.10`, mask: '255.255.255.0', gateway: `${net}.1` };
        device.runtime.client[i.name] = lease;
        log.push(`%DHCP-6-ADDRESS_ASSIGN: Interface ${i.name} assigned DHCP address ${lease.ip}, mask ${lease.mask}, hostname ${device.hostname}`);
      }
    } else {
      delete device.runtime.client[i.name];
    }

    // Router jako server.
    const match = up && device.dhcp.enabled && !i.shutdown && poolFor(device, i);
    // Fyzické rozhraní s podrozhraními samo počítač nemá.
    const trunkParent = !isSubinterface(i.name) && ifaces.some((o) => isSubinterface(o.name) && parentName(o.name) === i.name && o.ip);
    if (!match || trunkParent) {
      delete device.runtime.leases[i.name];
      continue;
    }
    const [name, pool] = match;
    const current = device.runtime.leases[i.name];
    if (current && current.pool === name && sameSubnet(current.ip, i.ip, pool.mask)
      && !excluded(device, current.ip) && !own.has(current.ip)) continue;
    delete device.runtime.leases[i.name];
    const taken = new Set([...own, ...Object.values(device.runtime.leases).map((l) => l.ip), pool.gateway]);
    const ip = freeAddress(device, pool, taken);
    if (ip) device.runtime.leases[i.name] = { ip, mac: clientMac(i), pool: name };
  }
  for (const name of Object.keys(device.runtime.leases)) {
    if (!device.interfaces[name]) delete device.runtime.leases[name];
  }
  return log;
}
