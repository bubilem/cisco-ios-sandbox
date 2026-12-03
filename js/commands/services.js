// Statické směrování a DHCPv4 na routeru.
import { ipToInt, networkOf, maskToPrefix, expandIpv6, ipv6Network, compressIpv6 } from '../core/net.js';
import { routingTable, routingTable6, describeRoute, routingDisabled } from '../core/routing.js';
import { poolCounts } from '../core/dhcp.js';

const R = 'routing';
const EXEC = ['user', 'priv'];
const norm6 = (a) => compressIpv6(expandIpv6(a));

// ---- statické cesty ----

function parseRoute(s, { net, mask, via, out, ad = 1 }) {
  if (maskToPrefix(mask) === null) return s.print('% Invalid input: bad subnet mask');
  if (networkOf(net, mask) !== net) return s.print('%Inconsistent address and mask');
  if (via && Object.values(s.device.interfaces).some((i) => i.ip === via)) {
    return s.print("%Invalid next hop address (it's this router)");
  }
  if (out && !s.device.interfaces[out]) return s.print('% Invalid interface');
  return { net, mask, via: via || null, iface: out || null, ad };
}

function parseRoute6(s, { dest, via, out, ad = 1 }) {
  if (via && /^fe[89ab]/i.test(via) && !out) return s.print('% Interface has to be specified for a link-local nexthop');
  if (out && !s.device.interfaces[out]) return s.print('% Invalid interface');
  return {
    net: ipv6Network(dest.address, dest.prefix), prefix: dest.prefix,
    via: via ? norm6(via) : null, iface: out || null, ad,
  };
}

const sameTarget = (a, b) => a.net === b.net && a.mask === b.mask && a.prefix === b.prefix
  && a.via === b.via && a.iface === b.iface;

const addRoute = (list, parse) => (s, args) => {
  const route = parse(s, args);
  if (!route) return;
  s.device[list] = [...s.device[list].filter((r) => !sameTarget(r, route)), route];
};

// "no ip route" smí vynechat next hop i vzdálenost.
const removeRoute = (list, matches) => (s, args) => {
  const kept = s.device[list].filter((r) => !(matches(r, args)
    && (!args.via || r.via?.toLowerCase() === (list === 'routes6' ? norm6(args.via) : args.via).toLowerCase())
    && (!args.out || r.iface === args.out)));
  if (kept.length === s.device[list].length) s.print('%No matching route to delete');
  s.device[list] = kept;
};

function registerRoutes(t) {
  const targets = [
    ['<via:ip>', 'Forwarding router\'s address'],
    ['<out:iface>', 'Exit interface'],
    ['<out:iface> <via:ip>', 'Exit interface|Forwarding router\'s address'],
  ];
  const head = 'ip route <net:ip> <mask:ip>';
  const help = 'Global IP configuration subcommands|Establish static routes|Destination prefix|Destination prefix mask';
  for (const [tail, text] of targets) {
    t.add('config', `${head} ${tail}`, `${help}|${text}`, addRoute('routes', parseRoute), R);
    t.add('config', `${head} ${tail} <ad:1-255>`, '', addRoute('routes', parseRoute), R);
    t.add('config', `no ${head} ${tail}`, '', removeRoute('routes', (r, a) => r.net === a.net && r.mask === a.mask), R);
  }
  t.add('config', `no ${head}`, '', removeRoute('routes', (r, a) => r.net === a.net && r.mask === a.mask), R);

  const match6 = (r, a) => r.net === ipv6Network(a.dest.address, a.dest.prefix) && r.prefix === a.dest.prefix;
  const head6 = 'ipv6 route <dest:ipv6prefix>';
  for (const tail of ['<via:ipv6>', '<out:iface>', '<out:iface> <via:ipv6>']) {
    t.add('config', `${head6} ${tail}`, '|Configure static routes|IPv6 prefix|Next hop', addRoute('routes6', parseRoute6), R);
    t.add('config', `${head6} ${tail} <ad:1-255>`, '||||Administrative distance', addRoute('routes6', parseRoute6), R);
    t.add('config', `no ${head6} ${tail}`, '', removeRoute('routes6', match6), R);
  }
  t.add('config', `no ${head6}`, '', removeRoute('routes6', match6), R);
}

// ---- výpisy směrování ----

function ipRoute(s, only) {
  if (routingDisabled(s.device)) {
    s.print(`Default gateway is ${s.device.defaultGateway || 'not set'}\n`);
    s.print('Host               Gateway           Last Use    Total Uses  Interface\nICMP redirect cache is empty');
    return;
  }
  const table = routingTable(s.device).filter((r) => !only || r.code === only);
  const def = table.find((r) => r.prefix === 0);
  s.print('Codes: L - local, C - connected, S - static, * - candidate default');
  s.print(def ? `\nGateway of last resort is ${def.via || '0.0.0.0'} to network 0.0.0.0\n` : '\nGateway of last resort is not set\n');
  for (const r of table) {
    const code = r.prefix === 0 ? `${r.code}*` : r.code;
    s.print(`${code.padEnd(9)}${r.network}/${r.prefix} ${describeRoute(r)}`);
  }
}

function ipv6Route(s, only) {
  s.print('IPv6 Routing Table - default');
  s.print('Codes: C - Connected, L - Local, S - Static');
  for (const r of routingTable6(s.device).filter((x) => !only || x.code === only)) {
    const how = r.code === 'C' ? `via ${r.iface}, directly connected`
      : r.code === 'L' ? `via ${r.iface}, receive`
        : r.via ? `via ${r.via}${r.iface ? `, ${r.iface}` : ''}` : `via ${r.iface}, directly connected`;
    s.print(`${r.code}   ${r.network}/${r.prefix} [${r.code === 'S' ? r.ad : 0}/0]\n     ${how}`);
  }
}

// ---- DHCP ----

function enterPool(s, { name }) {
  s.device.dhcp.pools[name] ||= { network: null, mask: null, gateway: null, dns: [], domain: null, lease: null };
  s.setMode('dhcp', [name]);
}

const pool = (fn) => (s, args) => fn(s.device.dhcp.pools[s.context[0]], s, args);

function exclude(s, { low, high = low }) {
  if (ipToInt(high) < ipToInt(low)) return s.print('% Bad excluded address range');
  const list = s.device.dhcp.excluded;
  if (!list.some(([a, b]) => a === low && b === high)) list.push([low, high]);
  return undefined;
}

function showBinding(s) {
  s.print('IP address       Client-ID/              Lease expiration        Type');
  s.print('                 Hardware address');
  for (const l of Object.values(s.device.runtime.leases)) {
    s.print(`${l.ip.padEnd(17)}${l.mac.padEnd(24)}${'--'.padEnd(24)}Automatic`);
  }
}

function showPool(s) {
  for (const [name, p] of Object.entries(s.device.dhcp.pools)) {
    const { total, leased } = poolCounts(s.device, name);
    s.print(`\nPool ${name} :`);
    s.print(` Total addresses                : ${total}`);
    s.print(` Leased addresses               : ${leased}`);
    s.print(` Network                        : ${p.network ? `${p.network}/${maskToPrefix(p.mask)}` : 'not set'}`);
  }
}

function registerDhcp(t) {
  const cfg = (pattern, help, run) => t.add(['config', 'dhcp'], pattern, help, run, R);
  cfg('ip dhcp excluded-address <low:ip>', '|Configure DHCP server and relay parameters|Prevent DHCP from assigning certain addresses|Low IP address', exclude);
  cfg('ip dhcp excluded-address <low:ip> <high:ip>', '||||High IP address', exclude);
  cfg('no ip dhcp excluded-address <low:ip>', '', (s, { low }) => { s.device.dhcp.excluded = s.device.dhcp.excluded.filter(([a]) => a !== low); });
  cfg('no ip dhcp excluded-address <low:ip> <high:ip>', '', (s, { low }) => { s.device.dhcp.excluded = s.device.dhcp.excluded.filter(([a]) => a !== low); });
  cfg('ip dhcp pool <name:word>', '||Configure DHCP address pools|Pool name', enterPool);
  cfg('no ip dhcp pool <name:word>', '', (s, { name }) => { delete s.device.dhcp.pools[name]; });
  cfg('service dhcp', 'Modify use of network based services|Enable DHCP server and relay agent', (s) => { s.device.dhcp.enabled = true; });
  cfg('no service dhcp', '', (s) => { s.device.dhcp.enabled = false; });

  const sub = (pattern, help, run) => t.add('dhcp', pattern, help, run, R);
  sub('network <net:ip> <mask:ip>', 'Network number and mask|Network number|Network mask', pool((p, s, { net, mask }) => {
    if (!maskToPrefix(mask)) return s.print('% Invalid network mask');
    Object.assign(p, { network: networkOf(net, mask), mask });
    return undefined;
  }));
  sub('default-router <ip:ip>', 'Default routers|Router\'s IP address', pool((p, s, { ip }) => { p.gateway = ip; }));
  sub('dns-server <a:ip>', 'DNS servers|Server\'s IP address', pool((p, s, { a }) => { p.dns = [a]; }));
  sub('dns-server <a:ip> <b:ip>', '||Server\'s IP address', pool((p, s, { a, b }) => { p.dns = [a, b]; }));
  sub('domain-name <name:word>', 'Domain name|Domain name', pool((p, s, { name }) => { p.domain = name; }));
  sub('lease <days:0-365>', 'Address lease time|Days', pool((p, s, { days }) => { p.lease = [days, 0, 0]; }));
  sub('lease <days:0-365> <hours:0-23> <minutes:0-59>', '||Hours|Minutes', pool((p, s, a) => { p.lease = [a.days, a.hours, a.minutes]; }));
  sub('no network', 'Negate a command|', pool((p) => Object.assign(p, { network: null, mask: null })));
  sub('no default-router', '|', pool((p) => { p.gateway = null; }));
  sub('no dns-server', '|', pool((p) => { p.dns = []; }));
  sub('exit', 'Exit from DHCP pool configuration mode', (s) => s.setMode('config'));

  const helper = (fn) => (s, args) => s.context.forEach((n) => fn(s.device.interfaces[n], args));
  t.add(['if', 'ifrange'], 'ip helper-address <ip:ip>', '|Specify a destination address for UDP broadcasts|IP destination address', helper((i, { ip }) => {
    if (!i.helpers?.includes(ip)) i.helpers = [...(i.helpers || []), ip];
  }), R);
  t.add(['if', 'ifrange'], 'no ip helper-address <ip:ip>', '', helper((i, { ip }) => { i.helpers = (i.helpers || []).filter((h) => h !== ip); }), R);
}

export default function register(t) {
  registerRoutes(t);
  registerDhcp(t);
  const show = (pattern, help, run) => t.add(EXEC, `show ${pattern}`, `|${help}`, run, R);
  show('ip route', 'IP information|IP routing table', (s) => ipRoute(s));
  show('ip route static', '||Static routes', (s) => ipRoute(s, 'S'));
  show('ipv6 route', 'IPv6 information|IPv6 routing table', (s) => ipv6Route(s));
  show('ipv6 route static', '||Static routes', (s) => ipv6Route(s, 'S'));
  t.add('priv', 'show ip dhcp binding', '||DHCP information|DHCP address bindings', showBinding, R);
  t.add('priv', 'show ip dhcp pool', '|||DHCP pools information', showPool, R);
}
