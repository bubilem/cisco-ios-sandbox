// Obsah příručky. Řádek: [zápis, příklad k vložení, vysvětlení, pro která zařízení].
// Zařízení: nic = všechna, 'switch' (i L3), 'router', 'routing' (router i L3), 'l3'.
// Test ověřuje, že každý příklad simulátor v daném režimu opravdu zná.

export const BASICS = [
  ['?', 'Nápověda. Samotné vypíše příkazy režimu, "show ?" možné pokračování, "co?" příkazy začínající na "co".'],
  ['Tab', 'Doplní rozepsané slovo, pokud je jednoznačné.'],
  ['↑ ↓', 'Listování historií příkazů.'],
  ['zkratky', 'Stačí jednoznačný začátek: "conf t" = "configure terminal", "sh ip int br".'],
  ['no …', 'Ruší nastavení: "no shutdown", "no ip address".'],
  ['do …', 'Spustí příkaz z režimu # uvnitř konfigurace: "do show vlan brief".'],
  ['end, Ctrl+Z', 'Návrat z konfigurace rovnou do režimu #.'],
  ['exit', 'O úroveň zpět.'],
  ['| include text', 'Filtr výpisu: "show run | include hostname". Dále "begin", "section", "exclude".'],
  ['^', 'Značka v chybě ukazuje, od kterého místa příkazu IOS nerozumí.'],
];

export const MODES = [
  {
    id: 'user', title: 'Uživatelský režim', prompt: '>', enter: 'po připojení ke konzoli',
    commands: [
      ['enable', 'enable', 'Přechod do privilegovaného režimu.'],
      ['ping <adresa>', 'ping 192.168.1.1', 'Ověří dostupnost adresy.'],
      ['show version', 'show version', 'Model a verze systému.'],
    ],
  },
  {
    id: 'priv', title: 'Privilegovaný režim', prompt: '#', enter: 'enable',
    commands: [
      ['configure terminal', 'configure terminal', 'Vstup do globální konfigurace.'],
      ['show running-config', 'show running-config', 'Právě platná konfigurace.'],
      ['show startup-config', 'show startup-config', 'Uložená konfigurace.'],
      ['copy running-config startup-config', 'copy running-config startup-config', 'Uloží konfiguraci.'],
      ['show ip interface brief', 'show ip interface brief', 'Rozhraní, adresy a stav.'],
      ['show interfaces <rozhraní>', 'show interfaces g0/1', 'Podrobnosti rozhraní.', 'switch'],
      ['show interfaces status', 'show interfaces status', 'Porty, VLAN, duplex a rychlost.', 'switch'],
      ['show vlan brief', 'show vlan brief', 'VLAN a jejich porty.', 'switch'],
      ['show interfaces trunk', 'show interfaces trunk', 'Aktivní trunky.', 'switch'],
      ['show mac address-table', 'show mac address-table', 'Naučené MAC adresy.', 'switch'],
      ['show spanning-tree', 'show spanning-tree', 'Stav STP.', 'switch'],
      ['show etherchannel summary', 'show etherchannel summary', 'Svazky portů.', 'switch'],
      ['show port-security', 'show port-security', 'Porty se zabezpečením.', 'switch'],
      ['show ip dhcp snooping', 'show ip dhcp snooping', 'Nastavení DHCP snoopingu.', 'switch'],
      ['show ip arp inspection', 'show ip arp inspection', 'Nastavení ARP inspection.', 'switch'],
      ['show ip route', 'show ip route', 'Směrovací tabulka IPv4.', 'routing'],
      ['show ipv6 route', 'show ipv6 route', 'Směrovací tabulka IPv6.', 'routing'],
      ['show ipv6 interface brief', 'show ipv6 interface brief', 'IPv6 adresy rozhraní.'],
      ['show ip dhcp binding', 'show ip dhcp binding', 'Adresy přidělené z DHCP.', 'routing'],
      ['show standby brief', 'show standby brief', 'Stav HSRP.', 'routing'],
      ['show ip ssh', 'show ip ssh', 'Stav SSH.'],
      ['erase startup-config', 'erase startup-config', 'Smaže uloženou konfiguraci.'],
      ['delete vlan.dat', 'delete vlan.dat', 'Smaže databázi VLAN (projeví se po restartu).', 'switch'],
      ['reload', 'reload', 'Restart zařízení.'],
      ['disable', 'disable', 'Zpět do uživatelského režimu.'],
    ],
  },
  {
    id: 'config', title: 'Globální konfigurace', prompt: '(config)#', enter: 'configure terminal',
    commands: [
      ['hostname <jméno>', 'hostname S1', 'Jméno zařízení.'],
      ['no ip domain-lookup', 'no ip domain-lookup', 'Překlep nebude hledat DNS server.'],
      ['banner motd #<text>#', 'banner motd #Pouze pro opravnene#', 'Hlášení při přihlášení.'],
      ['enable secret <heslo>', 'enable secret class', 'Heslo do režimu #, uložené jako otisk.'],
      ['service password-encryption', 'service password-encryption', 'Zašifruje hesla v konfiguraci.'],
      ['security passwords min-length <n>', 'security passwords min-length 8', 'Nejkratší povolené heslo.'],
      ['login block-for <s> attempts <n> within <s>', 'login block-for 120 attempts 3 within 60', 'Ochrana proti hádání hesla.'],
      ['username <jméno> secret <heslo>', 'username admin secret Cisco123', 'Lokální uživatel.'],
      ['ip domain-name <doména>', 'ip domain-name lab.local', 'Doména, potřebná pro SSH klíče.'],
      ['crypto key generate rsa', 'crypto key generate rsa', 'Vytvoří klíče pro SSH.'],
      ['ip ssh version 2', 'ip ssh version 2', 'Povolí jen SSH verze 2.'],
      ['interface <rozhraní>', 'interface g0/1', 'Konfigurace rozhraní.', 'switch'],
      ['interface <rozhraní>', 'interface g0/0/0', 'Konfigurace rozhraní.', 'router'],
      ['interface range <rozsah>', 'interface range f0/1 - 5', 'Více portů najednou.', 'switch'],
      ['line console 0', 'line console 0', 'Nastavení konzolové linky.'],
      ['line vty 0 <poslední>', 'line vty 0 4', 'Nastavení vzdáleného přístupu.'],
      ['vlan <číslo>', 'vlan 10', 'Vytvoří VLAN.', 'switch'],
      ['ip default-gateway <adresa>', 'ip default-gateway 192.168.1.1', 'Brána pro správu switche.', 'switch'],
      ['spanning-tree mode rapid-pvst', 'spanning-tree mode rapid-pvst', 'Rychlejší varianta STP.', 'switch'],
      ['spanning-tree vlan <id> root primary', 'spanning-tree vlan 1 root primary', 'Přednost při volbě root bridge.', 'switch'],
      ['spanning-tree portfast default', 'spanning-tree portfast default', 'PortFast na všech access portech.', 'switch'],
      ['ip dhcp snooping', 'ip dhcp snooping', 'Zapne DHCP snooping.', 'switch'],
      ['ip dhcp snooping vlan <seznam>', 'ip dhcp snooping vlan 10', 'Sledované VLAN.', 'switch'],
      ['ip arp inspection vlan <seznam>', 'ip arp inspection vlan 10', 'Ochrana proti ARP spoofingu.', 'switch'],
      ['ip routing', 'ip routing', 'Zapne směrování na L3 switchi.', 'l3'],
      ['ipv6 unicast-routing', 'ipv6 unicast-routing', 'Zapne směrování IPv6.', 'routing'],
      ['ip route <síť> <maska> <next hop>', 'ip route 0.0.0.0 0.0.0.0 10.0.0.2', 'Statická (zde výchozí) cesta.', 'routing'],
      ['ipv6 route <prefix> <next hop>', 'ipv6 route ::/0 2001:db8:1::2', 'Statická cesta IPv6.', 'routing'],
      ['ip dhcp excluded-address <od> <do>', 'ip dhcp excluded-address 192.168.1.1 192.168.1.9', 'Adresy, které DHCP nepřidělí.', 'routing'],
      ['ip dhcp pool <název>', 'ip dhcp pool LAN', 'Vytvoří DHCP pool.', 'routing'],
      ['ipv6 dhcp pool <název>', 'ipv6 dhcp pool LAN6', 'Vytvoří DHCPv6 pool.', 'routing'],
    ],
  },
  {
    id: 'if', title: 'Konfigurace rozhraní', prompt: '(config-if)#', enter: 'interface <rozhraní>',
    commands: [
      ['description <text>', 'description Ucebna 1', 'Popis rozhraní.'],
      ['ip address <adresa> <maska>', 'ip address 192.168.1.1 255.255.255.0', 'IPv4 adresa (na switchi jen na VLAN rozhraní).'],
      ['ipv6 address <adresa/prefix>', 'ipv6 address 2001:db8:1::1/64', 'IPv6 adresa.'],
      ['ipv6 address <adresa> link-local', 'ipv6 address fe80::1 link-local', 'Vlastní link-local adresa.'],
      ['no shutdown', 'no shutdown', 'Zapne rozhraní.'],
      ['shutdown', 'shutdown', 'Vypne rozhraní.'],
      ['speed <10|100|1000|auto>', 'speed 100', 'Rychlost portu.'],
      ['duplex <full|half|auto>', 'duplex full', 'Duplex portu.'],
      ['switchport mode access', 'switchport mode access', 'Port pro koncové zařízení.', 'switch'],
      ['switchport access vlan <id>', 'switchport access vlan 10', 'Zařadí port do VLAN.', 'switch'],
      ['switchport voice vlan <id>', 'switchport voice vlan 150', 'VLAN pro IP telefon.', 'switch'],
      ['switchport mode trunk', 'switchport mode trunk', 'Port přenášející více VLAN.', 'switch'],
      ['switchport trunk native vlan <id>', 'switchport trunk native vlan 99', 'Neznačkovaná VLAN trunku.', 'switch'],
      ['switchport trunk allowed vlan <seznam>', 'switchport trunk allowed vlan 10,20', 'Povolené VLAN na trunku.', 'switch'],
      ['switchport nonegotiate', 'switchport nonegotiate', 'Vypne vyjednávání DTP.', 'switch'],
      ['switchport port-security', 'switchport port-security', 'Zapne zabezpečení portu (port musí být access nebo trunk).', 'switch'],
      ['switchport port-security maximum <n>', 'switchport port-security maximum 2', 'Kolik MAC adres smí port používat.', 'switch'],
      ['switchport port-security mac-address sticky', 'switchport port-security mac-address sticky', 'Naučené adresy zapíše do konfigurace.', 'switch'],
      ['switchport port-security violation <režim>', 'switchport port-security violation restrict', 'Reakce na cizí adresu.', 'switch'],
      ['spanning-tree portfast', 'spanning-tree portfast', 'Port ke koncovému zařízení naběhne hned.', 'switch'],
      ['spanning-tree bpduguard enable', 'spanning-tree bpduguard enable', 'Zablokuje port, když se připojí switch.', 'switch'],
      ['channel-group <n> mode <režim>', 'channel-group 1 mode active', 'Přidá port do EtherChannelu.', 'switch'],
      ['ip dhcp snooping trust', 'ip dhcp snooping trust', 'Port k pravému DHCP serveru.', 'switch'],
      ['ip arp inspection trust', 'ip arp inspection trust', 'Důvěryhodný port pro ARP.', 'switch'],
      ['no switchport', 'no switchport', 'Udělá z portu směrované rozhraní.', 'l3'],
      ['encapsulation dot1q <vlan>', 'encapsulation dot1q 10', 'VLAN podrozhraní (router-on-a-stick).', 'router'],
      ['ip helper-address <adresa>', 'ip helper-address 10.0.0.2', 'Přeposílání DHCP na vzdálený server.', 'routing'],
      ['standby <skupina> ip <adresa>', 'standby 1 ip 192.168.1.254', 'Virtuální brána HSRP.', 'routing'],
      ['standby <skupina> priority <n>', 'standby 1 priority 150', 'Priorita v HSRP.', 'routing'],
      ['standby <skupina> preempt', 'standby 1 preempt', 'Převzetí role při vyšší prioritě.', 'routing'],
      ['ipv6 nd other-config-flag', 'ipv6 nd other-config-flag', 'Bezstavové DHCPv6.', 'routing'],
      ['ipv6 nd managed-config-flag', 'ipv6 nd managed-config-flag', 'Stavové DHCPv6.', 'routing'],
      ['ipv6 dhcp server <pool>', 'ipv6 dhcp server LAN6', 'Rozhraní obsluhuje DHCPv6 pool.', 'routing'],
    ],
  },
  {
    id: 'line', title: 'Konfigurace linky', prompt: '(config-line)#', enter: 'line console 0 nebo line vty 0 4',
    commands: [
      ['password <heslo>', 'password cisco', 'Heslo linky.'],
      ['login', 'login', 'Vyžadovat heslo linky.'],
      ['login local', 'login local', 'Přihlášení lokálním uživatelem.'],
      ['transport input ssh', 'transport input ssh', 'Na VTY povolit jen SSH.'],
      ['exec-timeout <min> <s>', 'exec-timeout 5 0', 'Odhlášení po nečinnosti.'],
      ['logging synchronous', 'logging synchronous', 'Hlášení nepřeruší rozepsaný příkaz.'],
    ],
  },
  {
    id: 'vlan', title: 'Konfigurace VLAN', prompt: '(config-vlan)#', enter: 'vlan <číslo>',
    commands: [['name <název>', 'name Studenti', 'Název VLAN.', 'switch']],
  },
  {
    id: 'dhcp', title: 'DHCP pool', prompt: '(dhcp-config)#', enter: 'ip dhcp pool <název>',
    commands: [
      ['network <síť> <maska>', 'network 192.168.1.0 255.255.255.0', 'Síť, ze které se přiděluje.', 'routing'],
      ['default-router <adresa>', 'default-router 192.168.1.1', 'Výchozí brána klientů.', 'routing'],
      ['dns-server <adresa>', 'dns-server 8.8.8.8', 'DNS server klientů.', 'routing'],
      ['domain-name <doména>', 'domain-name lab.local', 'Doména klientů.', 'routing'],
      ['lease <dny>', 'lease 2', 'Doba zapůjčení adresy.', 'routing'],
    ],
  },
  {
    id: 'dhcp6', title: 'DHCPv6 pool', prompt: '(config-dhcpv6)#', enter: 'ipv6 dhcp pool <název>',
    commands: [
      ['address prefix <prefix>', 'address prefix 2001:db8:1::/64', 'Prefix pro stavové přidělování.', 'routing'],
      ['dns-server <adresa>', 'dns-server 2001:db8::53', 'DNS server klientů.', 'routing'],
      ['domain-name <doména>', 'domain-name lab.local', 'Doména klientů.', 'routing'],
    ],
  },
];

// Vybere příkazy pro dané zařízení a hledaný text (bez ohledu na diakritiku).
const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function filterGuide(tags, query = '') {
  const needle = plain(query.trim());
  const hit = (...texts) => !needle || texts.some((t) => plain(t).includes(needle));
  return MODES.map((mode) => ({
    ...mode,
    commands: mode.commands.filter(([syntax, example, text, need]) => (!need || tags.includes(need))
      && hit(syntax, example, text)),
  })).filter((mode) => mode.commands.length);
}
