// Konfigurace linek console a vty.
import { tooShort } from './config.js';

const each = (fn) => (s, args) => s.context.forEach((n) => fn(s.device.lines[n], s, args));

export default function register(t) {
  const add = (pattern, help, run) => t.add('line', pattern, help, run);

  add('exit', 'Exit from line configuration mode', (s) => s.setMode('config'));
  add('password <pw:word>', 'Set a password|The UNENCRYPTED line password', (s, args) => {
    if (!tooShort(s, args.pw)) each((l) => { l.password = args.pw; })(s, args);
  });
  add('no password', 'Negate a command or set its defaults|', each((l) => { l.password = null; }));
  add('login', 'Enable password checking', each((l, s) => {
    Object.assign(l, { login: true, loginLocal: false });
    if (!l.password) s.print('% Login disabled on line, until \'password\' is set');
  }));
  add('login local', '|Local password checking', each((l) => Object.assign(l, { login: false, loginLocal: true })));
  add('no login', '|', each((l) => Object.assign(l, { login: false, loginLocal: false })));
  add('exec-timeout <min:0-35791>', 'Set the EXEC timeout|Timeout in minutes', each((l, s, { min }) => { l.execTimeout = [min, 0]; }));
  add('exec-timeout <min:0-35791> <sec:0-2147483>', '||Timeout in seconds', each((l, s, { min, sec }) => { l.execTimeout = [min, sec]; }));
  add('no exec-timeout', '|', each((l) => { l.execTimeout = null; }));
  add('logging synchronous', 'Modify message logging facilities|Synchronized message output', each((l) => { l.loggingSync = true; }));
  add('no logging synchronous', '||', each((l) => { l.loggingSync = false; }));
  for (const [words, label] of [['ssh', 'TCP/IP SSH protocol'], ['telnet', 'TCP/IP Telnet protocol'], ['all', 'All protocols'], ['none', 'No protocols'], ['ssh telnet', ''], ['telnet ssh', '']]) {
    add(`transport input ${words}`, `Define transport protocols for line|Define which protocols to use when connecting|${label}`, each((l) => { l.transport = words; }));
  }
}
