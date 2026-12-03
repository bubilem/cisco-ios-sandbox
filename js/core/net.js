// Pomocné funkce pro adresy a šifrování hesel.

export function ipToInt(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  if (o.some((x) => x > 255)) return null;
  return ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0;
}

export const intToIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');

export function maskToPrefix(mask) {
  const n = ipToInt(mask);
  if (n === null) return null;
  const bits = n.toString(2).padStart(32, '0');
  return /^1*0*$/.test(bits) ? bits.replace(/0/g, '').length : null;
}

export const prefixToMask = (p) => intToIp(p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0);

export const networkOf = (ip, mask) => intToIp((ipToInt(ip) & ipToInt(mask)) >>> 0);

export const sameSubnet = (a, b, mask) => networkOf(a, mask) === networkOf(b, mask);

// Vrací null, pokud adresu lze přiřadit rozhraní, jinak text chyby jako IOS.
export function hostAddressError(ip, mask) {
  const prefix = maskToPrefix(mask);
  if (prefix === null || prefix === 0) return `Bad mask 0x${(ipToInt(mask) >>> 0).toString(16).toUpperCase()} for address ${ip}`;
  const n = ipToInt(ip);
  const first = n >>> 24;
  if (first === 0 || first === 127 || first >= 224) return `Not a valid host address - ${ip}`;
  if (prefix <= 30) {
    const m = ipToInt(mask);
    const host = (n & ~m) >>> 0;
    if (host === 0 || host === (~m >>> 0)) return `Bad mask /${prefix} for address ${ip}`;
  }
  return null;
}

export function expandIpv6(addr) {
  if (!/^[0-9a-f:]+$/i.test(addr) || addr.includes(':::')) return null;
  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const all = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (all.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}

export function compressIpv6(groups) {
  let best = { start: -1, len: 1 };
  for (let i = 0; i < 8; i++) {
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > best.len) best = { start: i, len: j - i };
  }
  const hex = groups.map((g) => g.toString(16).toUpperCase());
  if (best.start < 0) return hex.join(':');
  return `${hex.slice(0, best.start).join(':')}::${hex.slice(best.start + best.len).join(':')}`;
}

export function ipv6Network(addr, prefix) {
  const groups = expandIpv6(addr).map((g, i) => {
    const bits = Math.min(16, Math.max(0, prefix - i * 16));
    return bits === 0 ? 0 : g & ((0xffff << (16 - bits)) & 0xffff);
  });
  return compressIpv6(groups);
}

// EUI-64 link-local adresa odvozená z MAC ve tvaru aaaa.bbbb.cccc.
export function linkLocalFromMac(mac) {
  const h = mac.replace(/\./g, '');
  const first = (parseInt(h.slice(0, 2), 16) ^ 2).toString(16).padStart(2, '0');
  const eui = `${first}${h.slice(2, 6)}fffe${h.slice(6)}`;
  const groups = [0xfe80, 0, 0, 0, ...eui.match(/.{4}/g).map((g) => parseInt(g, 16))];
  return compressIpv6(groups);
}

// Veřejně známé "slabé" šifrování Cisco type 7.
const XLAT = 'dsfd;kfoA,.iyewrkldJKDHSUBsgvca69834ncxv9873254k;fg87';
export function type7(text, seed = 2) {
  let out = String(seed).padStart(2, '0');
  for (let i = 0; i < text.length; i++) {
    const x = text.charCodeAt(i) ^ XLAT.charCodeAt((seed + i) % XLAT.length);
    out += x.toString(16).padStart(2, '0').toUpperCase();
  }
  return out;
}

// Pouze ukázkový otisk, aby secret nebyl v konfiguraci čitelný. Není kryptograficky bezpečný.
export function fakeSecretHash(text) {
  const abc = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  let h = 2166136261;
  let out = '';
  for (let i = 0; i < 26; i++) {
    for (const c of text + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    out += abc[h % 64];
  }
  return `$1$${out.slice(0, 4)}$${out.slice(4)}`;
}
