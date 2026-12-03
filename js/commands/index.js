import { CommandTree } from '../core/parser.js';
import registerExec from './exec.js';
import registerConfig from './config.js';
import registerInterface from './interface.js';
import registerLine from './line.js';
import registerShow from './show.js';
import registerVlan from './vlan.js';
import registerSwitching from './switching.js';
import registerServices from './services.js';
import registerRedundancy from './redundancy.js';

export function buildCommands() {
  const tree = new CommandTree();
  [registerExec, registerShow, registerConfig, registerInterface, registerLine, registerVlan, registerSwitching, registerServices, registerRedundancy].forEach((r) => r(tree));
  return tree;
}
