// Globální konfigurace.
import { createInterface, isPhysical, parentName, isSwitch, MODELS } from '../core/device.js';
import { fakeSecretHash } from '../core/net.js';

export function tooShort(s, password) {
  const min = s.device.minPasswordLength;
  if (!min || password.length >= min) return false;
  s.print(`% Password too short - must be at least ${min} characters. Password configuration failed.`);
  return true;
}

function setHostname(s, { name }) {
  if (!/^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(name)) {
    s.print('% Hostname contains one or more illegal characters.');
    return;
  }
  s.device.hostname = name;
}

function banner(s, { text }) {
  const delimiter = text[0];
  let body = text.slice(1);
  const finish = (a, all) => {
    a.device.banner = all.slice(0, all.indexOf(delimiter)).replace(/^\n+|\n+$/g, '') || null;
  };
  if (body.includes(delimiter)) return finish(s, body);
  s.print(`Enter TEXT message.  End with the character '${delimiter}'.`);
  const more = (a, line) => {
    body += `\n${line}`;
    if (line.includes(delimiter)) finish(a, body);
    else a.ask('', more);
  };
  return s.ask('', more);
}

function enterInterface(s, { name }) {
  const d = s.device;
  if (!d.interfaces[name]) {
    const parent = parentName(name);
    const creatable = /^Loopback\d+$/.test(name)
      || (isSwitch(d) && /^Port-channel[1-6]$/.test(name))
      || (isSwitch(d) && /^Vlan([1-9]\d{0,3})$/.test(name) && Number(name.slice(4)) <= 4094)
      || (d.type === 'router' && /\.\d+$/.test(name) && parent.startsWith('Gigabit') && isPhysical(parent) && Boolean(d.interfaces[parent]));
    if (!creatable) return s.print("% Invalid interface type or number");
    createInterface(d, name);
  }
  return s.setMode('if', [name]);
}

function enterRange(s, { spec }) {
  const names = [];
  for (const part of spec.split(',')) {
    const m = /^\s*([a-z]+)\s*(\d+(?:\/\d+)*\/)(\d+)(?:\s*-\s*(\d+))?\s*$/i.exec(part);
    const type = m && ['FastEthernet', 'GigabitEthernet'].find((t) => t.toLowerCase().startsWith(m[1].toLowerCase()));
    if (!type) return s.print('% Invalid interface range');
    for (let n = Number(m[3]); n <= Number(m[4] ?? m[3]); n++) {
      const name = `${type}${m[2]}${n}`;
      if (!s.device.interfaces[name]) return s.print('% Invalid interface range');
      names.push(name);
    }
  }
  if (!names.length) return s.print('% Invalid interface range');
  return s.setMode('ifrange', names);
}

function generateRsa(s, { bits }) {
  const d = s.device;
  if (!d.domainName) return s.print('% Please define a domain-name first.');
  if (d.hostname === 'Switch' || d.hostname === 'Router') {
    return s.print(`% Please define a hostname other than ${d.hostname}.`);
  }
  const make = (a, value) => {
    a.print(`The name for the keys will be: ${d.hostname}.${d.domainName}`);
    a.print(`% The key modulus size is ${value} bits`);
    a.print(`% Generating ${value} bit RSA keys, keys will be non-exportable...[OK]`);
    a.print('%SSH-5-ENABLED: SSH 1.99 has been enabled');
    d.rsaBits = value;
  };
  if (bits) return make(s, bits);
  s.print('Choose the size of the key modulus in the range of 360 to 4096 for your\n  General Purpose Keys.');
  return s.ask('How many bits in the modulus [512]: ', (a, answer) => {
    const value = answer.trim() ? Number(answer) : 512;
    if (!Number.isInteger(value) || value < 360 || value > 4096) return a.print('% Invalid modulus size');
    return make(a, value);
  });
}

export default function register(t) {
  const c = 'config';
  const add = (pattern, help, run, device) => t.add(c, pattern, help, run, device);

  add('exit', 'Exit from configure mode', (s) => s.setMode('priv'));
  t.add([c, 'if', 'ifrange', 'line', 'vlan', 'dhcp', 'dhcp6'], 'end', 'Exit to privileged EXEC mode', (s) => s.setMode('priv'));

  add('hostname <name:word>', "Set system's network name|This system's network name", setHostname);
  add('no hostname', 'Negate a command or set its defaults|', (s) => { s.device.hostname = MODELS[s.device.type].hostname; });
  add('banner motd <text:line>', 'Define a login banner|Set Message of the Day banner|c banner-text c', banner);
  add('no banner motd', '||', (s) => { s.device.banner = null; });

  add('enable secret <pw:word>', 'Modify enable password parameters|Assign the privileged level secret|The UNENCRYPTED secret', (s, { pw }) => {
    if (!tooShort(s, pw)) s.device.enableSecret = fakeSecretHash(pw);
  });
  add('enable password <pw:word>', '|Assign the privileged level password|The UNENCRYPTED password', (s, { pw }) => {
    if (!tooShort(s, pw)) s.device.enablePassword = pw;
  });
  add('no enable secret', '||', (s) => { s.device.enableSecret = null; });
  add('no enable password', '||', (s) => { s.device.enablePassword = null; });
  add('service password-encryption', 'Modify use of network based services|Encrypt system passwords', (s) => { s.device.passwordEncryption = true; });
  add('no service password-encryption', '||', (s) => { s.device.passwordEncryption = false; });
  add('security passwords min-length <n:0-16>', 'Infra Security CLIs|Password enforcement|Minimum length of passwords|Length', (s, { n }) => { s.device.minPasswordLength = n || null; });
  add('login block-for <seconds:1-65535> attempts <attempts:1-65535> within <within:1-65535>',
    'Enable secure login checking|Set quiet-mode active time period|Seconds|Set max number of fail attempts|Number|Watch period|Seconds',
    (s, a) => { s.device.loginBlock = { ...a }; });
  add('no login block-for', '||', (s) => { s.device.loginBlock = null; });

  const user = (s, name, data) => {
    s.device.users[name] = data;
  };
  for (const [prefix, withPriv] of [['username <name:word>', false], ['username <name:word> privilege <priv:0-15>', true]]) {
    const helpHead = withPriv ? 'Establish User Name Authentication|User name|Set user privilege level|Level' : 'Establish User Name Authentication|User name';
    add(`${prefix} secret <pw:word>`, `${helpHead}|Specify the secret for the user|Secret`, (s, { name, priv, pw }) => {
      if (!tooShort(s, pw)) user(s, name, { privilege: priv, secret: fakeSecretHash(pw) });
    });
    add(`${prefix} password <pw:word>`, `${helpHead}|Specify the password for the user|Password`, (s, { name, priv, pw }) => {
      if (!tooShort(s, pw)) user(s, name, { privilege: priv, password: pw });
    });
  }
  add('no username <name:word>', '||', (s, { name }) => { delete s.device.users[name]; });

  add('ip domain-name <name:word>', 'Global IP configuration subcommands|Define the default domain name|Default domain name', (s, { name }) => { s.device.domainName = name; });
  add('ip domain name <name:word>', '|IP DNS Resolver|Define the default domain name|Default domain name', (s, { name }) => { s.device.domainName = name; });
  add('no ip domain-name', '||', (s) => { s.device.domainName = null; });
  add('ip domain-lookup', '|Enable IP Domain Name System hostname translation', (s) => { s.device.domainLookup = true; });
  add('no ip domain-lookup', '||', (s) => { s.device.domainLookup = false; });
  add('no ip domain lookup', '|||', (s) => { s.device.domainLookup = false; });
  add('ip ssh version <v:1-2>', '|Configure SSH options|Specify protocol version|Version', (s, { v }) => { s.device.sshVersion = v; });
  add('ip ssh time-out <n:1-120>', '||Specify SSH time-out interval|Seconds', (s, { n }) => { s.device.sshTimeout = n; });
  add('ip ssh authentication-retries <n:0-5>', '||Specify number of authentication retries|Retries', (s, { n }) => { s.device.sshRetries = n; });
  add('crypto key generate rsa', 'Encryption module|Long term key operations|Generate new keys|Generate RSA keys', generateRsa);
  add('crypto key generate rsa general-keys modulus <bits:360-4096>', '||||Generate a general purpose RSA key pair|Size of the key modulus|Bits', generateRsa);
  add('crypto key generate rsa modulus <bits:360-4096>', '||||Size of the key modulus|Bits', generateRsa);
  add('crypto key zeroize rsa', '||Remove keys|Remove RSA keys', (s) => { s.device.rsaBits = null; });

  add('ip default-gateway <ip:ip>', '|Specify default gateway (if not routing IP)|IP address of default gateway', (s, { ip }) => { s.device.defaultGateway = ip; }, 'switch');
  add('no ip default-gateway', '||', (s) => { s.device.defaultGateway = null; }, 'switch');
  add('ipv6 unicast-routing', 'Global IPv6 configuration commands|Enable unicast routing', (s) => { s.device.ipv6Routing = true; }, 'routing');
  add('no ipv6 unicast-routing', '||', (s) => { s.device.ipv6Routing = false; }, 'routing');
  add('ip routing', '|Enable IP routing', (s) => { s.device.ipRouting = true; }, 'l3');
  add('no ip routing', '', (s) => { s.device.ipRouting = false; }, 'l3');

  for (const mode of [c, 'if', 'ifrange', 'line', 'vlan', 'dhcp', 'dhcp6']) {
    t.add(mode, 'interface <name:iface>', 'Select an interface to configure|Interface name', enterInterface);
  }
  add('interface range <spec:line>', '|Interface range command|Range, e.g. fa0/1 - 5', enterRange, 'switch');
  add('no interface <name:iface>', '||Interface name', (s, { name }) => {
    if (/^(Loopback|Port-channel|Vlan(?!1$))|\./.test(name)) {
      delete s.device.interfaces[name];
      for (const i of Object.values(s.device.interfaces)) {
        if (`Port-channel${i.channelGroup?.id}` === name) i.channelGroup = null;
      }
    }
    else s.print('% Removal of physical interfaces is not permitted');
  });

  add('line console <n:0-0>', 'Configure a terminal line|Primary terminal line|Line number', (s) => s.setMode('line', ['console']));
  add('line vty <first:0-15>', '|Virtual terminal|First Line number', (s, a) => enterVty(s, a));
  add('line vty <first:0-15> <last:0-15>', '|||Last Line number', (s, a) => enterVty(s, a));
}

function enterVty(s, { first, last = first }) {
  const max = isSwitch(s.device) ? 15 : 4;
  if (first > max || last > max || last < first) return s.print("% Invalid line range");
  const names = [];
  if (first <= 4) names.push('vtyLow');
  if (last >= 5) names.push('vtyHigh');
  return s.setMode('line', names);
}
