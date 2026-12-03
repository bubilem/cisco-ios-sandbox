# Plán: CCNA 1–3

## CCNA 1 – Introduction to Networks
- [x] Režimy, nápověda, zkratky, základní nastavení, hesla, banner
- [x] IPv4 a IPv6 adresy, SVI, výchozí brána
- [x] SSH, lokální uživatelé, zabezpečení linek
- [x] Ukládání, reload, základní `show`
- [ ] `show` pro ARP, tabulku MAC adres a flash; `traceroute`

## CCNA 2 – Switching, Routing, and Wireless Essentials
- [x] VLAN, access a trunk porty, voice VLAN, DTP (bez souseda se dynamický port chová jako access)
- [x] Směrování mezi VLAN přes router-on-a-stick
- [x] Směrování mezi VLAN na L3 switchi (Catalyst 3650; EtherChannel na směrovaných portech chybí)
- [x] STP, PortFast, BPDU Guard, EtherChannel (volba root bridge a blokování portů až s topologií)
- [x] DHCPv4 server a klient (helper-address se jen uloží do konfigurace)
- [x] SLAAC a DHCPv6 server (router jako DHCPv6 klient chybí, relay se jen uloží)
- [x] HSRP (jediný router je vždy Active)
- [x] Port security
- [x] DHCP snooping, dynamic ARP inspection
- [x] Statické, výchozí a plovoucí cesty pro IPv4 i IPv6
- WLAN se v kurzu nastavuje hlavně přes grafické rozhraní, v konzoli ji nesimulujeme.

## CCNA 3 – Enterprise Networking, Security, and Automation
- [ ] OSPFv2 v jedné oblasti
- [ ] Standardní a rozšířené ACL
- [ ] NAT a PAT
- [ ] CDP, LLDP, NTP, syslog, SNMP
- [ ] Zálohování konfigurace a obrazu (TFTP)
- Teorie (WAN, VPN, QoS, virtualizace, automatizace) je vhodná spíš jako nápověda a kvízy.

## Topologie s více zařízeními
Potřebná k tomu, aby se daly ověřit VLAN trunky, STP, EtherChannel, HSRP, DHCP, OSPF, NAT a ACL v provozu. Konfiguraci a `show` výpisy lze udělat i bez ní. Doporučené zařazení: po VLAN a statickém směrování, před OSPF.

## Výukové funkce
- [ ] Úkoly s automatickou kontrolou
- [ ] Vysvětlení posledního příkazu
