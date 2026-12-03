// Založení mise a vyhodnocení jejích kroků.
import { createDevice, normalize } from '../core/device.js';
import { Session } from '../core/cli.js';
import { evaluate } from '../core/simulate.js';
import { snapshot } from '../commands/exec.js';

export function createMissionState(mission) {
  const device = createDevice(mission.device);
  const session = new Session(device);
  for (const line of mission.setup || []) session.execute(line);
  for (const name of mission.cables || []) device.interfaces[name].cable = true;
  evaluate(device);
  return { device, executed: [], latched: [] };
}

export const restoreMissionState = (saved) => ({ ...saved, device: normalize(saved.device) });

// Uložená konfigurace odpovídá běžící.
const isSaved = (device) => Boolean(device.startupConfig)
  && JSON.stringify(snapshot(device)) === JSON.stringify(snapshot(device.startupConfig));

// Vrací pole pravdivostních hodnot podle kroků; kroky s "latch" zůstávají splněné.
export function checkSteps(mission, state, mode) {
  const context = {
    device: state.device,
    mode,
    saved: isSaved(state.device),
    ran: (text) => state.executed.some((c) => c === text || c.startsWith(`${text} `)),
  };
  return mission.steps.map((step, i) => {
    const done = state.latched.includes(i) || Boolean(step.check(context));
    if (done && step.latch && !state.latched.includes(i)) state.latched.push(i);
    return done;
  });
}
