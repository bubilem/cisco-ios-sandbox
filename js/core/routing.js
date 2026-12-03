// Směrovací tabulky IPv4 a IPv6.
import { linkState, sortedInterfaces, addressOf } from './device.js';
import {
  maskToPrefix, networkOf, ipv6Network, expandIpv6, compressIpv6,
} from './net.js';

const norm6 = (a) => compressIpv6(expandIpv6(a));
const active = (device) => sortedInterfaces(device).filter((i) => linkState(device, i).up);

// Vybere statické cesty, které lze použít, a pro každý prefix tu s nejnižší administrativní vzdáleností.
function install(connected, statics, covers) {
  const table = [...connected];
  const taken = new Set(connected.map((r) => `${r.network}/${r.prefix}`));
  let usable = [];
  let pending = [...statics];
  // Rekurzivní dohledání: next hop může ležet za jinou statickou cestou (ne za výchozí).
  for (let found = true; found;) {
    found = false;
    pending = pending.filter((r) => {
      const known = [...connected, ...usable].filter((k) => k.prefix > 0 && k !== r);
      if (!r.reachable && !(r.via && known.some((k) => covers(k, r.via)))) return true;
      usable.push(r);
      found = true;
      return false;
    });
  }
  const best = new Map();
  for (const r of usable) {
    const key = `${r.network}/${r.prefix}`;
    best.set(key, Math.min(best.get(key) ?? 256, r.ad));
  }
  usable = usable.filter((r) => {
    const key = `${r.network}/${r.prefix}`;
    return !taken.has(key) && r.ad === best.get(key);
  });
  return [...table, ...usable];
}

export const routingDisabled = (device) => device.type === 'l3switch' && !device.ipRouting;

export function routingTable(device) {
  if (routingDisabled(device)) return [];
  const up = active(device);
  const connected = up.flatMap((i) => {
    const a = addressOf(device, i);
    if (!a) return [];
    const prefix = maskToPrefix(a.mask);
    return [
      { code: 'C', network: networkOf(a.ip, a.mask), prefix, iface: i.name },
      { code: 'L', network: a.ip, prefix: 32, iface: i.name },
    ];
  });
  const isUp = (name) => up.some((i) => i.name === name);
  const entry = (r) => ({
    code: 'S', network: r.net, prefix: maskToPrefix(r.mask), via: r.via, iface: r.iface, ad: r.ad,
    reachable: Boolean(r.iface) && isUp(r.iface),
  });
  // Rozhraní, které je dole, cestu vyřadí, i když je zadaný i next hop.
  const statics = device.routes.filter((r) => !r.iface || isUp(r.iface)).map(entry);
  // Výchozí cesta získaná klientem DHCP má vzdálenost 254.
  for (const [name, lease] of Object.entries(device.runtime?.client || {})) {
    if (isUp(name)) statics.push({ code: 'S', network: '0.0.0.0', prefix: 0, via: lease.gateway, ad: 254, reachable: true });
  }
  const covers = (route, ip) => {
    const mask = (route.prefix === 0 ? 0 : (0xffffffff << (32 - route.prefix)) >>> 0);
    const toInt = (a) => a.split('.').reduce((n, o) => ((n << 8) | Number(o)) >>> 0, 0);
    return ((toInt(ip) & mask) >>> 0) === ((toInt(route.network) & mask) >>> 0);
  };
  return install(connected, statics, covers);
}

export function routingTable6(device) {
  const up = active(device);
  const connected = up.flatMap((i) => i.ipv6.flatMap((a) => [
    { code: 'C', network: ipv6Network(a.address, a.prefix), prefix: a.prefix, iface: i.name },
    { code: 'L', network: norm6(a.address), prefix: 128, iface: i.name },
  ]));
  const isUp = (name) => up.some((i) => i.name === name);
  const statics = device.routes6.filter((r) => !r.iface || isUp(r.iface)).map((r) => ({
    code: 'S', network: r.net, prefix: r.prefix, via: r.via, iface: r.iface, ad: r.ad, reachable: Boolean(r.iface),
  }));
  const covers = (route, ip) => ipv6Network(ip, route.prefix) === ipv6Network(route.network, route.prefix);
  return install(connected, statics, covers);
}

export function describeRoute(r) {
  if (r.code !== 'S') return `is directly connected, ${r.iface}`;
  if (!r.via) return `is directly connected, ${r.iface}`;
  return `[${r.ad}/0] via ${r.via}${r.iface ? `, ${r.iface}` : ''}`;
}
