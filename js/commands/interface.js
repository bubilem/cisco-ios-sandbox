// Konfigurace rozhraní (i rozsahu rozhraní).
import { linkState, isPhysical, isSubinterface, parentName, portRuntime, withMembers, switchportDefaults } from '../core/device.js';
import { hostAddressError, networkOf, maskToPrefix, ipToInt, expandIpv6, compressIpv6 } from '../core/net.js';

const MODES = ['if', 'ifrange'];
const selected = (s) => s.context.map((n) => s.device.interfaces[n]).filter(Boolean);
const each = (fn) => (s, args) => selected(s).forEach((i) => fn(i, s, args));

// Na switchi 2960 mohou mít IP adresu jen virtuální (SVI) rozhraní.
const canAddress = (s, i) => s.device.type === 'router' || i.name.startsWith('Vlan') || i.routed;
const addressed = (fn) => each((i, s, args) => {
  if (!canAddress(s, i)) s.print('% IP addresses may not be configured on L2 links.');
  else if (isSubinterface(i.name) && !i.encapsulation) {
    s.print('% Configuring IP routing on a LAN subinterface is only allowed if that\nsubinterface is already configured as part of an IEEE 802.10, IEEE 802.1Q,\nor ISL vlan.');
  } else fn(i, s, args);
});

function encapsulate(native) {
  return each((i, s, { vlan }) => {
    if (!isSubinterface(i.name)) return s.print("% Invalid input detected at '^' marker.");
    const used = Object.values(s.device.interfaces).find((o) => o !== i && isSubinterface(o.name)
      && parentName(o.name) === parentName(i.name) && o.encapsulation?.vlan === vlan);
    if (used) return s.print(`%Configuration of multiple subinterfaces of the same main\ninterface with the same VID (${vlan}) is not permitted.`);
    i.encapsulation = { vlan, native };
    return undefined;
  });
}

function logLink(s, i, wasShutdown) {
  if (wasShutdown === i.shutdown) return;
  const st = linkState(s.device, i);
  s.print(`%LINK-5-CHANGED: Interface ${i.name}, changed state to ${i.shutdown ? 'administratively down' : st.status}`);
  if (st.up) s.print(`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${i.name}, changed state to up`);
}

function setShutdown(value) {
  return (s) => withMembers(s.device, s.context).forEach((i) => {
    const before = i.shutdown;
    i.shutdown = value;
    // Vypnutím portu se ruší stav err-disabled.
    if (value) portRuntime(s.device, i.name).errDisabled = null;
    logLink(s, i, before);
  });
}

function setIp(i, s, { ip, mask }) {
  const error = hostAddressError(ip, mask);
  if (error) return s.print(error);
  const prefix = maskToPrefix(mask);
  const overlap = s.device.type !== 'switch' && Object.values(s.device.interfaces).find((o) => {
    if (o === i || !o.ip) return false;
    const m = Math.min(prefix, maskToPrefix(o.mask));
    return (ipToInt(ip) >>> (32 - m)) === (ipToInt(o.ip) >>> (32 - m));
  });
  if (overlap) return s.print(`% ${networkOf(ip, mask)} overlaps with ${overlap.name}`);
  Object.assign(i, { ip, mask, ipDhcp: false });
  return undefined;
}

const sameV6 = (a, b) => compressIpv6(expandIpv6(a)) === compressIpv6(expandIpv6(b));

export default function register(t) {
  const add = (pattern, help, run, device) => t.add(MODES, pattern, help, run, device);

  add('exit', 'Exit from interface configuration mode', (s) => s.setMode('config'));
  add('description <text:line>', 'Interface specific description|Up to 240 characters describing this interface', each((i, s, { text }) => { i.description = text.slice(0, 240); }));
  add('no description', 'Negate a command or set its defaults|', each((i) => { i.description = ''; }));
  add('shutdown', 'Shutdown the selected interface', setShutdown(true));
  add('no shutdown', '|', setShutdown(false));

  add('encapsulation dot1q <vlan:1-4094>', 'Set encapsulation type for an interface|IEEE 802.1Q Virtual LAN|VLAN ID', encapsulate(false), 'router');
  add('encapsulation dot1q <vlan:1-4094> native', '|||Make this the native vlan', encapsulate(true), 'router');

  // Přepnutí portu L3 switche mezi L2 a směrovaným režimem.
  const setRouted = (routed) => (s) => {
    if (s.device.type !== 'l3switch') return s.print(routed ? "% Invalid input detected at '^' marker." : '% Incomplete command.');
    if (s.context.some((n) => !isPhysical(n))) return s.print("% Invalid input detected at '^' marker.");
    return s.context.forEach((n) => {
      const i = s.device.interfaces[n];
      if (Boolean(i.routed) === routed) return;
      Object.assign(i, switchportDefaults(), {
        routed, ip: null, mask: null, ipDhcp: false, ipv6: [], linkLocal: null, ipv6Enabled: false, helpers: [], standby: {},
      });
    });
  };
  add('no switchport', '|Include or exclude this port from switching', setRouted(true), 'l3');
  add('switchport', 'Set switching mode characteristics', setRouted(false), 'l3');

  add('ip address <ip:ip> <mask:ip>', 'Interface Internet Protocol config commands|Set the IP address of an interface|IP address|IP subnet mask', addressed(setIp));
  add('ip address dhcp', '||IP Address negotiated via DHCP', addressed((i) => Object.assign(i, { ip: null, mask: null, ipDhcp: true })));
  add('no ip address', '||', addressed((i) => Object.assign(i, { ip: null, mask: null, ipDhcp: false })));

  add('ipv6 address <addr:ipv6prefix>', 'IPv6 interface subcommands|Configure IPv6 address on interface|IPv6 prefix', addressed((i, s, { addr }) => {
    if (!i.ipv6.some((a) => sameV6(a.address, addr.address))) i.ipv6.push({ ...addr });
  }));
  add('ipv6 address <addr:ipv6> link-local', '||IPv6 link-local address|Use link-local address', addressed((i, s, { addr }) => {
    if (!/^fe[89ab]/i.test(addr)) return s.print('% Invalid link-local address');
    i.linkLocal = addr;
    return undefined;
  }));
  add('ipv6 enable', '|Enable IPv6 on interface', addressed((i) => { i.ipv6Enabled = true; }));
  add('no ipv6 enable', '||', addressed((i) => { i.ipv6Enabled = false; }));
  add('no ipv6 address', '||', addressed((i) => Object.assign(i, { ipv6: [], linkLocal: null })));
  add('no ipv6 address <addr:ipv6prefix>', '|||IPv6 prefix', addressed((i, s, { addr }) => {
    i.ipv6 = i.ipv6.filter((a) => !sameV6(a.address, addr.address));
  }));

  const ethernet = (fn) => each((i, s, args) => {
    if (!isPhysical(i.name) || i.name.startsWith('Serial')) s.print("% Invalid input detected at '^' marker.");
    else fn(i, s, args);
  });
  const setSpeed = (value) => ethernet((i, s) => {
    if (i.name.startsWith('FastEthernet') && value === '1000') s.print("% Invalid input detected at '^' marker.");
    else i.speed = value;
  });
  for (const v of ['10', '100', '1000', 'auto']) {
    add(`speed ${v}`, `Configure speed operation|${v === 'auto' ? 'Enable AUTO speed configuration' : `Force ${v} Mbps operation`}`, setSpeed(v));
  }
  add('no speed', '|', setSpeed('auto'));
  for (const v of ['full', 'half', 'auto']) {
    add(`duplex ${v}`, `Configure duplex operation|${v === 'auto' ? 'Enable AUTO duplex configuration' : `Force ${v} duplex operation`}`, ethernet((i) => { i.duplex = v; }));
  }
  add('no duplex', '|', ethernet((i) => { i.duplex = 'auto'; }));
}
