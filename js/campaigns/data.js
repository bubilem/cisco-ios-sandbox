// Kampaně a mise. Kroky kontrolují výsledný stav zařízení, ne přesný zápis příkazu.
// check({ device, ran, saved }) – ran(text) říká, zda byl proveden příkaz s tímto celým začátkem.
// hints: 1. směr, 2. příkaz, 3. celé řešení. solution slouží testům.
import { fakeSecretHash } from '../core/net.js';

const g000 = (d) => d.interfaces['GigabitEthernet0/0/0'];
const fa = (d, n) => d.interfaces[`FastEthernet0/${n}`];
const uplink = (d) => d.interfaces['GigabitEthernet0/1'];
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const inVlan = (d, ports, id) => ports.every((n) => fa(d, n).swMode === 'access' && fa(d, n).accessVlan === id);
const subint = (d, vlan, ip) => {
  const i = d.interfaces[`GigabitEthernet0/0/0.${vlan}`];
  return i?.encapsulation?.vlan === vlan && i.ip === ip && i.mask === '255.255.255.0';
};
const pool = (d) => Object.values(d.dhcp.pools);

export const CAMPAIGNS = [
  {
    id: 'start',
    title: 'Začínáme',
    description: 'Režimy konzole, nápověda, jméno zařízení a uložení konfigurace.',
    missions: [
      {
        id: 'modes',
        title: 'Režimy a nápověda',
        device: 'switch',
        intro: 'IOS má několik režimů. Podle výzvy poznáš, kde jsi a co smíš dělat. Sleduj mapu režimů nad konzolí.',
        steps: [
          {
            text: 'Vypiš nápovědu: napiš otazník ?',
            check: ({ ran }) => ran('?'),
            hints: ['Nápověda se vyvolá jedním znakem.', 'Stiskni klávesu ?', 'V konzoli napiš ? a podívej se na seznam příkazů.'],
          },
          {
            text: 'Přejdi do privilegovaného režimu (#)',
            check: ({ ran }) => ran('enable'),
            hints: ['Z režimu > se potřebuješ „povýšit“.', 'Příkaz začíná „en“.', 'enable'],
          },
          {
            text: 'Zobraz verzi systému',
            check: ({ ran }) => ran('show version'),
            hints: ['Informace se vypisují příkazy show.', 'show …  (zkus show ?)', 'show version'],
          },
          {
            text: 'Vstup do globální konfigurace',
            check: ({ ran }) => ran('configure terminal'),
            hints: ['Nastavovat se dá až v konfiguračním režimu.', 'configure …', 'configure terminal'],
          },
          {
            text: 'Vrať se zpět do privilegovaného režimu',
            latch: true,
            check: ({ ran, mode }) => ran('configure terminal') && mode === 'priv',
            hints: ['Z konfigurace se dá vyskočit jedním příkazem.', 'end nebo Ctrl+Z', 'end'],
          },
        ],
        solution: ['?', 'enable', 'show version', 'configure terminal', 'end'],
      },
      {
        id: 'name',
        title: 'Jméno a uložení',
        device: 'switch',
        intro: 'Dej switchi jméno a postarej se, aby nastavení přežilo restart.',
        steps: [
          {
            text: 'Pojmenuj switch S1',
            check: ({ device }) => device.hostname === 'S1',
            hints: ['Jméno se nastavuje v globální konfiguraci.', 'hostname <jméno>', 'enable → configure terminal → hostname S1'],
          },
          {
            text: 'Vypni překlad jmen přes DNS',
            check: ({ device }) => !device.domainLookup,
            hints: ['Díky tomu překlep nezdrží konzoli hledáním DNS serveru.', 'no ip …', 'no ip domain-lookup'],
          },
          {
            text: 'Zobraz běžící konfiguraci',
            check: ({ ran }) => ran('show running-config'),
            hints: ['Běžící konfigurace se vypisuje příkazem show v režimu #.', 'show running-config (z konfigurace s „do“)', 'do show running-config'],
          },
          {
            text: 'Ulož konfiguraci',
            check: ({ saved }) => saved,
            hints: ['Běžící konfiguraci je potřeba zkopírovat do startovací.', 'copy running-config … (v režimu #)', 'end → copy running-config startup-config → Enter'],
          },
        ],
        solution: ['enable', 'configure terminal', 'hostname S1', 'no ip domain-lookup', 'end', 'show running-config', 'copy running-config startup-config', ''],
      },
    ],
  },
  {
    id: 'security',
    title: 'Zabezpečení',
    description: 'Hesla, šifrování, vzdálený přístup přes SSH a hledání chyb.',
    missions: [
      {
        id: 'passwords',
        title: 'Hesla na switchi',
        device: 'switch',
        intro: 'Zamkni switch. Použij heslo „class“ pro privilegovaný režim a „cisco“ pro linky.',
        steps: [
          {
            text: 'Nastav šifrované heslo privilegovaného režimu: class',
            check: ({ device }) => device.enableSecret === fakeSecretHash('class'),
            hints: ['Bezpečnější varianta hesla se jmenuje secret.', 'enable secret <heslo>', 'enable secret class'],
          },
          {
            text: 'Na konzoli nastav heslo cisco a vyžaduj ho',
            check: ({ device }) => device.lines.console.password === 'cisco' && device.lines.console.login,
            hints: ['Konzole je „linka“. Samotné heslo nestačí.', 'line console 0, password …, login', 'line console 0 → password cisco → login'],
          },
          {
            text: 'Totéž pro vzdálený přístup (VTY 0–15)',
            check: ({ device }) => ['vtyLow', 'vtyHigh'].every((l) => device.lines[l].password === 'cisco' && device.lines[l].login),
            hints: ['Virtuální linky switche mají čísla 0 až 15.', 'line vty 0 15', 'line vty 0 15 → password cisco → login'],
          },
          {
            text: 'Zašifruj všechna hesla v konfiguraci',
            check: ({ device }) => device.passwordEncryption,
            hints: ['Jde o službu zapínanou v globální konfiguraci.', 'service …', 'service password-encryption'],
          },
        ],
        solution: ['enable', 'configure terminal', 'enable secret class', 'line console 0', 'password cisco', 'login',
          'line vty 0 15', 'password cisco', 'login', 'exit', 'service password-encryption'],
      },
      {
        id: 'ssh',
        title: 'SSH na routeru',
        device: 'router',
        intro: 'Telnet posílá hesla nešifrovaně. Připrav router na přístup přes SSH.',
        steps: [
          {
            text: 'Pojmenuj router R1',
            check: ({ device }) => device.hostname === 'R1',
            hints: ['Bez vlastního jména nejdou vytvořit klíče.', 'hostname <jméno>', 'hostname R1'],
          },
          {
            text: 'Nastav doménu lab.local',
            check: ({ device }) => device.domainName === 'lab.local',
            hints: ['Jméno klíče se skládá z názvu zařízení a domény.', 'ip domain-name <doména>', 'ip domain-name lab.local'],
          },
          {
            text: 'Vytvoř uživatele admin s tajným heslem Cisco123',
            check: ({ device }) => device.users.admin?.secret === fakeSecretHash('Cisco123'),
            hints: ['Uživatel se uloží přímo v routeru.', 'username <jméno> secret <heslo>', 'username admin secret Cisco123'],
          },
          {
            text: 'Vygeneruj RSA klíče alespoň 1024 bitů',
            check: ({ device }) => device.rsaBits >= 1024,
            hints: ['Šifrování potřebuje dvojici klíčů.', 'crypto key generate rsa', 'crypto key generate rsa → 1024'],
          },
          {
            text: 'Na VTY povol jen SSH a přihlášení lokálním uživatelem',
            check: ({ device }) => device.lines.vtyLow.transport === 'ssh' && device.lines.vtyLow.loginLocal,
            hints: ['Nastavuje se na virtuálních linkách.', 'transport input …, login local', 'line vty 0 4 → transport input ssh → login local'],
          },
        ],
        solution: ['enable', 'configure terminal', 'hostname R1', 'ip domain-name lab.local', 'username admin secret Cisco123',
          'crypto key generate rsa', '1024', 'line vty 0 4', 'transport input ssh', 'login local'],
      },
      {
        id: 'repair',
        title: 'Najdi a oprav chybu',
        device: 'router',
        intro: 'Kolega nastavil router R1 a nic nefunguje. LAN na Gi0/0/0 má mít adresu 192.168.10.1/24 a vzdálený přístup smí být jen přes SSH. Kabel je zapojený.',
        setup: ['enable', 'configure terminal', 'hostname R1', 'interface g0/0/0', 'description LAN',
          'ip address 192.168.100.1 255.255.255.0', 'line vty 0 4', 'transport input telnet', 'login local'],
        cables: ['GigabitEthernet0/0/0'],
        steps: [
          {
            text: 'Zjisti stav rozhraní',
            check: ({ ran }) => ran('show ip interface brief') || ran('show interfaces') || ran('show running-config'),
            hints: ['Nejdřív se rozhlédni, nic neměň.', 'show ip …', 'enable → show ip interface brief'],
          },
          {
            text: 'Oprav IP adresu LAN rozhraní',
            check: ({ device }) => g000(device).ip === '192.168.10.1' && g000(device).mask === '255.255.255.0',
            hints: ['Porovnej adresu se zadáním.', 'interface g0/0/0, ip address …', 'interface g0/0/0 → ip address 192.168.10.1 255.255.255.0'],
          },
          {
            text: 'Uveď rozhraní do provozu',
            check: ({ device }) => !g000(device).shutdown,
            hints: ['Co znamená „administratively down“?', 'no …', 'interface g0/0/0 → no shutdown'],
          },
          {
            text: 'Zakaž telnet, ponech SSH',
            check: ({ device }) => device.lines.vtyLow.transport === 'ssh',
            hints: ['Podívej se na nastavení linek vty.', 'transport input …', 'line vty 0 4 → transport input ssh'],
          },
        ],
        solution: ['enable', 'show ip interface brief', 'configure terminal', 'interface g0/0/0',
          'ip address 192.168.10.1 255.255.255.0', 'no shutdown', 'line vty 0 4', 'transport input ssh'],
      },
    ],
  },
  {
    id: 'vlan',
    title: 'VLAN a trunk',
    description: 'Rozdělení switche na VLAN a jejich přenos mezi switchi.',
    missions: [
      {
        id: 'access',
        title: 'VLAN pro učebnu',
        device: 'switch',
        intro: 'Odděl studenty od učitelů. Studenti sedí na portech Fa0/1–5, učitel na Fa0/6.',
        steps: [
          {
            text: 'Vytvoř VLAN 10 s názvem Studenti',
            check: ({ device }) => device.vlans[10] === 'Studenti',
            hints: ['VLAN se vytváří v globální konfiguraci.', 'vlan <číslo>, name <název>', 'vlan 10 → name Studenti'],
          },
          {
            text: 'Vytvoř VLAN 20 s názvem Ucitele',
            check: ({ device }) => device.vlans[20] === 'Ucitele',
            hints: ['Stejný postup jako u první VLAN.', 'vlan 20, name …', 'vlan 20 → name Ucitele'],
          },
          {
            text: 'Porty Fa0/1–5 nastav jako access ve VLAN 10',
            check: ({ device }) => inVlan(device, range(1, 5), 10),
            hints: ['Více portů se dá nastavit najednou.', 'interface range …, switchport mode access, switchport access vlan …',
              'interface range f0/1 - 5 → switchport mode access → switchport access vlan 10'],
          },
          {
            text: 'Port Fa0/6 nastav jako access ve VLAN 20',
            check: ({ device }) => inVlan(device, [6], 20),
            hints: ['Jeden port, stejné příkazy.', 'interface f0/6', 'interface f0/6 → switchport mode access → switchport access vlan 20'],
          },
          {
            text: 'Zkontroluj zařazení portů',
            latch: true,
            check: ({ ran, device }) => ran('show vlan brief') && inVlan(device, [6], 20),
            hints: ['Existuje přehled VLAN a jejich portů.', 'show vlan …', 'do show vlan brief'],
          },
        ],
        solution: ['enable', 'configure terminal', 'vlan 10', 'name Studenti', 'vlan 20', 'name Ucitele',
          'interface range f0/1 - 5', 'switchport mode access', 'switchport access vlan 10', 'interface f0/6',
          'switchport mode access', 'switchport access vlan 20', 'do show vlan brief'],
      },
      {
        id: 'trunk',
        title: 'Trunk k druhému switchi',
        device: 'switch',
        intro: 'Port Gi0/1 vede k dalšímu switchi. Přenes po něm VLAN 10, 20 a správcovskou nativní VLAN 99.',
        setup: ['enable', 'configure terminal', 'vlan 10', 'name Studenti', 'vlan 20', 'name Ucitele'],
        cables: ['GigabitEthernet0/1'],
        steps: [
          {
            text: 'Vytvoř VLAN 99',
            check: ({ device }) => Boolean(device.vlans[99]),
            hints: ['Nativní VLAN musí existovat.', 'vlan <číslo>', 'vlan 99'],
          },
          {
            text: 'Přepni Gi0/1 do režimu trunk',
            check: ({ device }) => uplink(device).swMode === 'trunk',
            hints: ['Režim portu určuje switchport mode.', 'interface g0/1, switchport mode …', 'interface g0/1 → switchport mode trunk'],
          },
          {
            text: 'Nastav nativní VLAN 99',
            check: ({ device }) => uplink(device).nativeVlan === 99,
            hints: ['Vlastnost trunku.', 'switchport trunk native vlan …', 'switchport trunk native vlan 99'],
          },
          {
            text: 'Povol na trunku jen VLAN 10, 20 a 99',
            check: ({ device }) => String(uplink(device).allowedVlans) === '10,20,99',
            hints: ['Ve výchozím stavu trunk přenáší všechny VLAN.', 'switchport trunk allowed vlan <seznam>', 'switchport trunk allowed vlan 10,20,99'],
          },
          {
            text: 'Vypni vyjednávání DTP',
            check: ({ device }) => uplink(device).nonegotiate,
            hints: ['Trunk je nastaven ručně, vyjednávat netřeba.', 'switchport …', 'switchport nonegotiate'],
          },
        ],
        solution: ['enable', 'configure terminal', 'vlan 99', 'interface g0/1', 'switchport mode trunk',
          'switchport trunk native vlan 99', 'switchport trunk allowed vlan 10,20,99', 'switchport nonegotiate'],
      },
    ],
  },
  {
    id: 'routing',
    title: 'Směrování a služby',
    description: 'Router-on-a-stick, výchozí cesta a DHCP server.',
    missions: [
      {
        id: 'stick',
        title: 'Router-on-a-stick',
        device: 'router',
        intro: 'Gi0/0/0 vede trunkem ke switchi. Router má být bránou pro VLAN 10 (192.168.10.1/24) a VLAN 20 (192.168.20.1/24).',
        cables: ['GigabitEthernet0/0/0'],
        steps: [
          {
            text: 'Zapni fyzické rozhraní Gi0/0/0',
            check: ({ device }) => !g000(device).shutdown,
            hints: ['Rozhraní routeru jsou ve výchozím stavu vypnutá.', 'interface g0/0/0, no …', 'interface g0/0/0 → no shutdown'],
          },
          {
            text: 'Vytvoř podrozhraní pro VLAN 10 s adresou 192.168.10.1/24',
            check: ({ device }) => subint(device, 10, '192.168.10.1'),
            hints: ['Podrozhraní má za číslem tečku. Nejdřív zapouzdření, potom adresa.', 'interface g0/0/0.10, encapsulation dot1q …',
              'interface g0/0/0.10 → encapsulation dot1q 10 → ip address 192.168.10.1 255.255.255.0'],
          },
          {
            text: 'Totéž pro VLAN 20 s adresou 192.168.20.1/24',
            check: ({ device }) => subint(device, 20, '192.168.20.1'),
            hints: ['Druhé podrozhraní.', 'interface g0/0/0.20', 'interface g0/0/0.20 → encapsulation dot1q 20 → ip address 192.168.20.1 255.255.255.0'],
          },
          {
            text: 'Zkontroluj směrovací tabulku',
            latch: true,
            check: ({ ran, device }) => ran('show ip route') && subint(device, 20, '192.168.20.1'),
            hints: ['Obě sítě mají být přímo připojené.', 'show ip …', 'do show ip route'],
          },
        ],
        solution: ['enable', 'configure terminal', 'interface g0/0/0', 'no shutdown', 'interface g0/0/0.10',
          'encapsulation dot1q 10', 'ip address 192.168.10.1 255.255.255.0', 'interface g0/0/0.20',
          'encapsulation dot1q 20', 'ip address 192.168.20.1 255.255.255.0', 'do show ip route'],
      },
      {
        id: 'dhcp',
        title: 'Cesta ven a DHCP',
        device: 'router',
        intro: 'LAN 192.168.1.0/24 je na Gi0/0/0, poskytovatel (10.0.0.2) na Gi0/0/1. Pusť klienty ven a přiděluj jim adresy.',
        setup: ['enable', 'configure terminal', 'hostname R1', 'interface g0/0/0', 'ip address 192.168.1.1 255.255.255.0',
          'no shutdown', 'interface g0/0/1', 'ip address 10.0.0.1 255.255.255.252', 'no shutdown'],
        cables: ['GigabitEthernet0/0/0', 'GigabitEthernet0/0/1'],
        steps: [
          {
            text: 'Nastav výchozí cestu přes 10.0.0.2',
            check: ({ device }) => device.routes.some((r) => r.net === '0.0.0.0' && r.mask === '0.0.0.0' && r.via === '10.0.0.2'),
            hints: ['Výchozí cesta má síť i masku samé nuly.', 'ip route <síť> <maska> <next hop>', 'ip route 0.0.0.0 0.0.0.0 10.0.0.2'],
          },
          {
            text: 'Vyřaď z přidělování adresy 192.168.1.1 až 192.168.1.9',
            check: ({ device }) => device.dhcp.excluded.some(([a, b]) => a === '192.168.1.1' && b === '192.168.1.9'),
            hints: ['Nastavuje se v globální konfiguraci, ne v poolu.', 'ip dhcp excluded-address <od> <do>', 'ip dhcp excluded-address 192.168.1.1 192.168.1.9'],
          },
          {
            text: 'Vytvoř DHCP pool pro síť 192.168.1.0/24',
            check: ({ device }) => pool(device).some((p) => p.network === '192.168.1.0' && p.mask === '255.255.255.0'),
            hints: ['Pool má jméno a síť.', 'ip dhcp pool <název>, network …', 'ip dhcp pool LAN → network 192.168.1.0 255.255.255.0'],
          },
          {
            text: 'Klientům předej bránu 192.168.1.1 a DNS 8.8.8.8',
            check: ({ device }) => pool(device).some((p) => p.gateway === '192.168.1.1' && p.dns.includes('8.8.8.8')),
            hints: ['Obojí se nastavuje uvnitř poolu.', 'default-router …, dns-server …', 'default-router 192.168.1.1 → dns-server 8.8.8.8'],
          },
        ],
        solution: ['enable', 'configure terminal', 'ip route 0.0.0.0 0.0.0.0 10.0.0.2', 'ip dhcp excluded-address 192.168.1.1 192.168.1.9',
          'ip dhcp pool LAN', 'network 192.168.1.0 255.255.255.0', 'default-router 192.168.1.1', 'dns-server 8.8.8.8'],
      },
    ],
  },
  {
    id: 'ports',
    title: 'Ochrana portů',
    description: 'Port security, PortFast, BPDU Guard a hledání chyb na switchi.',
    missions: [
      {
        id: 'security',
        title: 'Zabezpeč přístupový port',
        device: 'switch',
        intro: 'Na Fa0/1 je počítač v učebně. Nikdo cizí se přes ten port nesmí dostat do sítě.',
        cables: ['FastEthernet0/1'],
        steps: [
          {
            text: 'Nastav Fa0/1 jako access port',
            check: ({ device }) => fa(device, 1).swMode === 'access',
            hints: ['Port security nejde zapnout na dynamickém portu.', 'switchport mode …', 'interface f0/1 → switchport mode access'],
          },
          {
            text: 'Zapni port security, nejvýš 2 adresy',
            check: ({ device }) => fa(device, 1).psec.enabled && fa(device, 1).psec.max === 2,
            hints: ['Nejdřív zapnout, potom omezit počet.', 'switchport port-security, … maximum …', 'switchport port-security → switchport port-security maximum 2'],
          },
          {
            text: 'Naučené adresy ukládej do konfigurace',
            check: ({ device }) => fa(device, 1).psec.sticky,
            hints: ['Říká se tomu „lepivé“ adresy.', 'switchport port-security mac-address …', 'switchport port-security mac-address sticky'],
          },
          {
            text: 'Při porušení jen zahazuj a hlas (restrict)',
            check: ({ device }) => fa(device, 1).psec.violation === 'restrict',
            hints: ['Výchozí reakce port vypne.', 'switchport port-security violation …', 'switchport port-security violation restrict'],
          },
          {
            text: 'Zapni PortFast a BPDU Guard',
            check: ({ device }) => fa(device, 1).portfast === true && fa(device, 1).bpduguard === true,
            hints: ['Obojí patří ke STP.', 'spanning-tree …', 'spanning-tree portfast → spanning-tree bpduguard enable'],
          },
          {
            text: 'Vypni nepoužívané porty Fa0/10–24',
            check: ({ device }) => range(10, 24).every((n) => fa(device, n).shutdown),
            hints: ['Hromadně přes rozsah.', 'interface range …, shutdown', 'interface range f0/10 - 24 → shutdown'],
          },
        ],
        solution: ['enable', 'configure terminal', 'interface f0/1', 'switchport mode access', 'switchport port-security',
          'switchport port-security maximum 2', 'switchport port-security mac-address sticky',
          'switchport port-security violation restrict', 'spanning-tree portfast', 'spanning-tree bpduguard enable',
          'interface range f0/10 - 24', 'shutdown'],
      },
      {
        id: 'repair',
        title: 'Student se nepřipojí',
        device: 'switch',
        intro: 'Počítač studenta na Fa0/1 má být ve VLAN 10. Gi0/1 má být trunk k dalšímu switchi. Něco z toho neplatí.',
        setup: ['enable', 'configure terminal', 'vlan 10', 'name Studenti', 'vlan 20', 'name Ucitele', 'interface f0/1',
          'switchport mode access', 'switchport access vlan 20', 'shutdown', 'interface g0/1', 'switchport mode access'],
        cables: ['FastEthernet0/1', 'GigabitEthernet0/1'],
        steps: [
          {
            text: 'Zjisti stav portů a VLAN',
            check: ({ ran }) => ran('show vlan brief') || ran('show interfaces') || ran('show running-config'),
            hints: ['Nejdřív se rozhlédni.', 'show …', 'enable → show interfaces status, show vlan brief'],
          },
          {
            text: 'Zařaď Fa0/1 do správné VLAN',
            check: ({ device }) => inVlan(device, [1], 10),
            hints: ['Porovnej VLAN portu se zadáním.', 'switchport access vlan …', 'interface f0/1 → switchport access vlan 10'],
          },
          {
            text: 'Zapni port Fa0/1',
            check: ({ device }) => !fa(device, 1).shutdown,
            hints: ['Port je administrativně vypnutý.', 'no …', 'interface f0/1 → no shutdown'],
          },
          {
            text: 'Z Gi0/1 udělej trunk',
            check: ({ device }) => uplink(device).swMode === 'trunk',
            hints: ['Access port přenese jen jednu VLAN.', 'switchport mode …', 'interface g0/1 → switchport mode trunk'],
          },
        ],
        solution: ['enable', 'show vlan brief', 'configure terminal', 'interface f0/1', 'switchport access vlan 10',
          'no shutdown', 'interface g0/1', 'switchport mode trunk'],
      },
    ],
  },
];

export function findMission(id) {
  for (const campaign of CAMPAIGNS) {
    const index = campaign.missions.findIndex((m) => `${campaign.id}/${m.id}` === id);
    if (index >= 0) {
      const next = campaign.missions[index + 1];
      return { id, campaign, mission: campaign.missions[index], next: next ? `${campaign.id}/${next.id}` : null };
    }
  }
  return null;
}
