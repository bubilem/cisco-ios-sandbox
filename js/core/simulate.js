// Chování připojených zařízení: učení MAC adres, port security a BPDU Guard.
import {
  linkState, isPhysical, isSwitchport, portRuntime, bpduGuardOn, peerMac, secureMacs, accessVlanOf, isSwitch,
} from './device.js';
import { evaluateDhcp } from './dhcp.js';
import { evaluateIpv6Clients, evaluateHsrp, evaluateProtection } from './lan.js';

function errDisable(rt, port, cause, log) {
  rt.errDisabled = cause;
  rt.secure = [];
  rt.learned = null;
  log.push(`%PM-4-ERR_DISABLE: ${cause} error detected on ${port.name}, putting ${port.name} in err-disable state`);
  log.push(`%LINK-3-UPDOWN: Interface ${port.name}, changed state to down`);
}

// Vyhodnotí aktuální zapojení a vrátí nová systémová hlášení. Opakované volání nic nehlásí znovu.
export function evaluate(device) {
  const messages = isSwitch(device) ? evaluateSwitching(device) : [];
  if (device.type !== 'switch') {
    messages.push(...evaluateDhcp(device), ...evaluateHsrp(device));
    device.runtime.v6 = evaluateIpv6Clients(device);
  }
  return messages;
}

function evaluateSwitching(device) {
  const log = [];
  for (const port of Object.values(device.interfaces)) {
    if (!isPhysical(port.name) || !isSwitchport(device, port.name)) continue;
    const rt = portRuntime(device, port.name);
    if (!linkState(device, port).up) {
      rt.learned = null;
      rt.secure = [];
      rt.lastViolation = null;
      continue;
    }
    if (port.peer === 'switch' && bpduGuardOn(device, port)) {
      log.push(`%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port ${port.name} with BPDU Guard enabled. Disabling port.`);
      errDisable(rt, port, 'bpduguard', log);
      continue;
    }
    const mac = peerMac(port);
    const sec = port.psec;
    if (sec.enabled && !secureMacs(device, port).some((m) => m.mac === mac)) {
      if (secureMacs(device, port).length < sec.max) {
        if (sec.sticky) sec.stickyMacs.push(mac);
        else rt.secure.push(mac);
      } else {
        if (rt.lastViolation === mac) continue;
        rt.lastViolation = mac;
        rt.lastSource = `${mac}:${accessVlanOf(port)}`;
        if (sec.violation === 'protect') continue;
        rt.violations += 1;
        log.push(`%PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address ${mac} on port ${port.name}.`);
        if (sec.violation === 'shutdown') errDisable(rt, port, 'psecure-violation', log);
        continue;
      }
    }
    rt.learned = mac;
    rt.lastSource = `${mac}:${accessVlanOf(port)}`;
  }
  return [...log, ...evaluateProtection(device)];
}
