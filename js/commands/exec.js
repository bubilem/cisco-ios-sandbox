// Uživatelský a privilegovaný režim.
import { hsrpGroups } from '../core/lan.js';
import { createDevice, linkState, addressOf } from '../core/device.js';
import { fakeSecretHash, sameSubnet, expandIpv6, compressIpv6 } from '../core/net.js';

const BOTH = ['user', 'priv'];

export const checkEnablePassword = (d, text) => (d.enableSecret
  ? fakeSecretHash(text) === d.enableSecret
  : text === d.enablePassword);

function enable(s) {
  const d = s.device;
  if (s.mode === 'priv') return;
  if (!d.enableSecret && !d.enablePassword) {
    s.setMode('priv');
    return;
  }
  let tries = 0;
  const check = (session, text) => {
    if (checkEnablePassword(d, text)) session.setMode('priv');
    else if (++tries < 3) session.ask('Password: ', check, true);
    else session.print('% Bad secrets');
  };
  s.ask('Password: ', check, true);
}

// Odhlášení z konzole a nové přihlášení (banner, heslo linky nebo lokální uživatel).
export function logout(s) {
  s.setMode('user');
  s.print(`\n${s.device.hostname} con0 is now available\n\nPress RETURN to get started.`);
  s.ask('', (session) => {
    const d = session.device;
    const line = d.lines.console;
    if (d.banner) session.print(`\n${d.banner}`);
    if (line.loginLocal) {
      const askUser = (a) => {
        a.print('\nUser Access Verification\n');
        a.ask('Username: ', (b, user) => b.ask('Password: ', (c, pw) => {
          if (d.users[user]?.secret === fakeSecretHash(pw) || d.users[user]?.password === pw) return;
          c.print('% Login invalid');
          askUser(c);
        }, true));
      };
      askUser(session);
    } else if (line.login && line.password) {
      session.print('\nUser Access Verification\n');
      let tries = 0;
      const check = (c, pw) => {
        if (pw === line.password) return;
        if (++tries < 3) c.ask('Password: ', check, true);
        else {
          c.print('% Bad passwords');
          logout(c);
        }
      };
      session.ask('Password: ', check, true);
    }
  });
}

function save(s) {
  s.device.startupConfig = snapshot(s.device);
  s.print('Building configuration...\n[OK]');
}

export function snapshot(device) {
  const { startupConfig, vlans, vlanDatDeleted, runtime, ...config } = device;
  const copy = structuredClone(config);
  // Zapojení kabelů není součástí konfigurace.
  for (const iface of Object.values(copy.interfaces)) {
    delete iface.cable;
    delete iface.peer;
    delete iface.peerMac;
  }
  return copy;
}

function copyRunStart(s) {
  s.ask('Destination filename [startup-config]? ', (a) => save(a));
}

function erase(s) {
  s.ask('Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]', (a, answer) => {
    if (answer && !/^y/i.test(answer)) return;
    a.device.startupConfig = null;
    a.print('[OK]\nErase of nvram: complete');
  });
}

// Restart: běžící konfigurace se nahradí uloženou (kabely zůstávají zapojené).
export function reboot(device) {
  const saved = device.startupConfig;
  const fresh = saved ? structuredClone(saved) : createDevice(device.type);
  fresh.startupConfig = saved;
  // vlan.dat přežije restart i smazání startup-config.
  fresh.vlans = device.vlanDatDeleted || !device.vlans ? { 1: 'default' } : device.vlans;
  fresh.vlanDatDeleted = false;
  fresh.runtime = { ports: {}, leases: {}, client: {} };
  for (const [name, iface] of Object.entries(fresh.interfaces)) {
    const old = device.interfaces[name];
    Object.assign(iface, { cable: old?.cable ?? false, peer: old?.peer, peerMac: old?.peerMac });
  }
  for (const key of Object.keys(device)) delete device[key];
  Object.assign(device, fresh);
}

function deleteVlanDat(s) {
  s.ask('Delete filename [vlan.dat]? ', (a) => a.ask('Delete flash:/vlan.dat? [confirm]', (b, answer) => {
    if (answer && !/^y/i.test(answer)) return;
    b.device.vlanDatDeleted = true;
  }));
}

function reload(s) {
  const confirm = (a) => a.ask('Proceed with reload? [confirm]', (b, answer) => {
    if (answer && !/^y/i.test(answer)) return;
    b.print('\n%SYS-5-RELOAD: Reload requested\nSystem Bootstrap, restarting...');
    reboot(b.device);
    b.print('\nPress RETURN to get started!');
    b.setMode('user');
  });
  const running = JSON.stringify(snapshot(s.device));
  const stored = JSON.stringify(s.device.startupConfig || snapshot(createDevice(s.device.type)));
  if (running === stored) return confirm(s);
  return s.ask('System configuration has been modified. Save? [yes/no]: ', (a, answer) => {
    if (/^y/i.test(answer)) save(a);
    confirm(a);
  });
}

// Ping v rámci jednoho zařízení: úspěšný jen na vlastní aktivní adresy.
function ping(s, { target }) {
  const ifaces = Object.values(s.device.interfaces).filter((i) => linkState(s.device, i).up);
  const v6 = target.includes(':');
  const norm = (a) => compressIpv6(expandIpv6(a));
  const ok = v6
    ? ifaces.some((i) => i.ipv6.some((a) => norm(a.address) === norm(target)))
      || Object.values(s.device.runtime?.v6 || {}).some((c) => c.addresses.some((a) => norm(a) === norm(target)))
    : ifaces.some((i) => addressOf(s.device, i)?.ip === target)
      || Object.values(s.device.runtime?.leases || {}).some((l) => l.ip === target)
      || hsrpGroups(s.device).some((g) => g.state === 'Active' && g.ip === target);
  s.print('Type escape sequence to abort.');
  s.print(`Sending 5, 100-byte ICMP Echos to ${target}, timeout is 2 seconds:`);
  s.print(ok ? '!!!!!\nSuccess rate is 100 percent (5/5), round-trip min/avg/max = 1/1/2 ms'
    : '.....\nSuccess rate is 0 percent (0/5)');
  if (!ok) {
    const neighbour = !v6 && ifaces.some((i) => i.ip && sameSubnet(i.ip, target, i.mask));
    s.print(neighbour
      ? '(Simulátor: v této verzi na lince není žádné sousední zařízení, které by odpovědělo.)'
      : '(Simulátor: odpoví jen vlastní adresy zařízení a počítače, které od něj dostaly adresu přes DHCP.)');
  }
}

export default function register(t) {
  t.add('user', 'enable', 'Turn on privileged commands', enable);
  t.add('priv', 'enable', 'Turn on privileged commands', () => {});
  t.add('priv', 'disable', 'Turn off privileged commands', (s) => s.setMode('user'));
  t.add(BOTH, 'exit', 'Exit from the EXEC', logout);
  t.add(BOTH, 'logout', 'Exit from the EXEC', logout);
  t.add('priv', 'configure terminal', 'Enter configuration mode|Configure from the terminal', (s) => {
    s.print('Enter configuration commands, one per line.  End with CNTL/Z.');
    s.setMode('config');
  });
  t.add('priv', 'copy running-config startup-config',
    'Copy from one file to another|Copy from current system configuration|Copy to startup configuration', copyRunStart);
  t.add('priv', 'write', 'Write running configuration to memory', save);
  t.add('priv', 'write memory', '|Write to NV memory', save);
  t.add('priv', 'erase startup-config', 'Erase a filesystem|Erase contents of configuration memory', erase);
  t.add('priv', 'delete vlan.dat', 'Delete a file|VLAN database', deleteVlanDat, 'switch');
  t.add('priv', 'delete flash:vlan.dat', '|VLAN database', deleteVlanDat, 'switch');
  t.add('priv', 'reload', 'Halt and perform a cold restart', reload);
  t.add(BOTH, 'ping <target:ip>', 'Send echo messages|Ping destination address', ping);
  t.add(BOTH, 'ping <target:ipv6>', '|Ping destination address', ping);
  t.add(BOTH, 'terminal length <n:0-512>', 'Set terminal line parameters|Set number of lines on a screen|Number of lines', () => {});
}

