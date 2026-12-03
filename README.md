# IOS Sandbox

**▶ Spustit v prohlížeči: https://bubilem.github.io/cisco-ios-sandbox/**

Učební simulátor příkazové řádky Cisco IOS pro switch (Catalyst 2960), L3 switch (Catalyst 3650) a router (ISR 4321). Běží v prohlížeči, bez sestavování a bez závislostí.

Neoficiální učební pomůcka, není spojena se společností Cisco Systems. Simuluje vybrané příkazy, ne celý IOS.

## Spuštění

```
npm start      # http://localhost:5173
npm test       # testy jádra
```

Na Windows stačí spustit `start.bat` (dvojklikem). Použije PHP, případně Node.js, a otevře prohlížeč. Jiný port: `start.bat 8080`.

Soubor `index.html` nejde otevřít dvojklikem, protože prohlížeč z disku nenačte ES moduly.

## Kampaně

Kampaně: Začínáme, Zabezpečení, VLAN a trunk, Směrování a služby, Ochrana portů (11 misí). Úvodní obrazovka nabízí **Pokračovat** tam, kde jsi skončil, a příručku příkazů. Na úvodní obrazovce vyber misi. Vlevo uvidíš zadání, kroky se odškrtávají samy podle skutečného stavu zařízení a ke každému je nápověda ve třech stupních. Postup se pamatuje v prohlížeči.

Nová mise se přidává do `js/campaigns/data.js`: kroky s funkcí `check`, třemi nápovědami a vzorovým řešením `solution`, které testy automaticky ověří.

## Ovládání prostředí

- Šířku konzole změníš tažením táhla (dvojklik vrátí 50 %), tlačítky 40 / 50 / 65 % nebo režimem **Jen konzole**.
- `A−` a `A+` mění písmo konzole, další tlačítko přepíná světlý a tmavý motiv.
- **Vysvětlivky** ukazují pod chybou IOS české vysvětlení (špatný režim, překlep, neúplný příkaz).
- Nastavení se pamatuje v prohlížeči.
- Panel mise jde sbalit tlačítkem **« Sbalit**, zůstane jen úzký proužek s postupem.
- Na úzké obrazovce jsou méně časté volby pod tlačítkem **Více**.
- **Mapa režimů** nad konzolí ukazuje, kde právě jsi.
- Karta **Co se právě stalo** po každém příkazu česky popíše změny a dotčené porty bliknou.
- Detail portu ukazuje jen nastavené hodnoty, zbytek je pod **Zobrazit vše**.

## Příručka

Tlačítko **Příručka** nahradí vizualizaci přehledem základního ovládání a příkazů po režimech. Aktuální režim je nahoře se značkou „jsi tady“, hledání nerozlišuje diakritiku a **Vložit** příkaz jen předepíše do konzole, odesílá se Enterem. Obsah je v js/guide/data.js; testy ověřují, že každý příklad simulátor zná.

## Ukázka: VLAN a trunk

Switch:

```
enable
configure terminal
vlan 10
 name Studenti
interface range f0/1 - 6
 switchport mode access
 switchport access vlan 10
interface g0/1
 switchport mode trunk
 switchport trunk allowed vlan 10
end
show vlan brief
```

Router (router-on-a-stick):

```
enable
configure terminal
interface g0/0/1
 no shutdown
interface g0/0/1.10
 encapsulation dot1Q 10
 ip address 192.168.10.1 255.255.255.0
```

## Ukázka: port security a BPDU Guard

```
enable
configure terminal
interface f0/1
 switchport mode access
 switchport port-security
 switchport port-security mac-address sticky
 spanning-tree portfast
 spanning-tree bpduguard enable
```

Potom v detailu portu Fa0/1 připoj kabel a zvol **Jiný počítač** (porušení port security) nebo **Připojit místo něj switch** (BPDU Guard). Port obnovíš příkazy `shutdown` a `no shutdown`.

## Ukázka: DHCP a statické cesty (router)

```
enable
configure terminal
ip dhcp excluded-address 192.168.1.1 192.168.1.9
ip dhcp pool LAN
 network 192.168.1.0 255.255.255.0
 default-router 192.168.1.1
interface g0/0/0
 ip address 192.168.1.1 255.255.255.0
 no shutdown
interface g0/0/1
 ip address 10.0.0.1 255.255.255.252
 no shutdown
ip route 0.0.0.0 0.0.0.0 10.0.0.2
end
```

Připoj kabel k oběma rozhraním. Pak vyzkoušej `show ip dhcp binding`, `ping 192.168.1.10` a `show ip route`.

## Ukázka: ochrana proti útokům (switch)

V detailu portu Fa0/1 připoj kabel a zvol **Falešný DHCP server** nebo **Útočník (ARP spoofing)**. Potom zadej:

```
enable
configure terminal
ip dhcp snooping
ip dhcp snooping vlan 1
ip arp inspection vlan 1
```

## Ukázka: SLAAC a HSRP (router)

```
enable
configure terminal
ipv6 unicast-routing
interface g0/0/0
 ip address 192.168.1.1 255.255.255.0
 ipv6 address 2001:db8:1::1/64
 standby 1 ip 192.168.1.254
 no shutdown
```

Po připojení kabelu uvidíš v záložce **DHCP** adresu IPv6 klienta a v detailu portu stav HSRP.

## Ukázka: směrování mezi VLAN (L3 switch)

```
enable
configure terminal
ip routing
vlan 10
vlan 20
interface g1/0/1
 switchport mode access
 switchport access vlan 10
interface g1/0/2
 switchport mode access
 switchport access vlan 20
interface vlan 10
 ip address 192.168.10.1 255.255.255.0
interface vlan 20
 ip address 192.168.20.1 255.255.255.0
interface g1/0/24
 no switchport
 ip address 10.0.0.1 255.255.255.252
end
```

Po připojení kabelů k portům 1/0/1, 1/0/2 a 1/0/24 zobraz `show ip route`.

## Nasazení na GitHub Pages

1. Nahraj projekt do repozitáře na větev `main`.
2. V **Settings → Pages → Source** zvol **GitHub Actions**.

Každé další nahrání spustí testy a web aktualizuje.

## Struktura

| Cesta | Obsah |
|---|---|
| `js/core/parser.js` | strom příkazů: zkratky, Tab, `?`, chyby |
| `js/core/cli.js` | relace konzole a režimy |
| `js/core/device.js` | stav zařízení |
| `js/core/runconfig.js` | generování konfigurace |
| `js/commands/` | příkazy podle režimů |
| `js/ui/` | konzole a vizualizace |

Nový příkaz se přidává jedním voláním `tree.add(režim, vzor, nápověda, obsluha, zařízení)`. Plán dalších témat je v [ROADMAP.md](ROADMAP.md).

## Odlišnosti od skutečného IOS

- Je tu jen jedno zařízení. Kabel se připojuje tlačítkem v detailu portu a `ping` odpoví jen na vlastní adresy a na počítače, které dostaly adresu z DHCP.
- Za každým aktivním LAN rozhraním s odpovídajícím poolem je jeden počítač. Klient `ip address dhcp` dostane ukázkovou adresu od "poskytovatele".
- HSRP nemá druhý router, takže skupina je vždy Active a stav Standby nenastane.
- U STP je tento switch vždy root bridge a všechny aktivní porty přeposílají. Soused volbu neovlivňuje.
- U EtherChannelu se předpokládá, že sousední switch má svou stranu nastavenou správně.
- `enable secret` se ukládá jako ukázkový otisk, ne skutečný algoritmus. Nezadávej skutečná hesla.
- Časový limit linky a blokování přihlášení se jen uloží do konfigurace, nevynucují se.
