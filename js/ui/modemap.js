// Mapa režimů nad konzolí: kde právě jsem a kudy jsem se tam dostal.
const SUB = {
  if: ['(config-if)#', 'rozhraní'], ifrange: ['(config-if-range)#', 'více rozhraní'], line: ['(config-line)#', 'linka'],
  vlan: ['(config-vlan)#', 'VLAN'], dhcp: ['(dhcp-config)#', 'DHCP pool'], dhcp6: ['(config-dhcpv6)#', 'DHCPv6 pool'],
};

export function createModeMap(root) {
  return {
    show(session) {
      const steps = [
        ['user', '>', 'uživatel'], ['priv', '#', 'privilegovaný'], ['config', '(config)#', 'konfigurace'],
        [session.mode, ...(SUB[session.mode] || ['(config-…)#', 'podrežim'])],
      ].slice(0, SUB[session.mode] ? 4 : 3);
      root.replaceChildren(...steps.map(([mode, sign, name]) => {
        const item = document.createElement('li');
        const box = document.createElement('span');
        const code = document.createElement('code');
        code.textContent = sign;
        box.append(code, ` ${name}`);
        if (mode === session.mode) box.setAttribute('aria-current', 'step');
        item.append(box);
        return item;
      }));
    },
  };
}
