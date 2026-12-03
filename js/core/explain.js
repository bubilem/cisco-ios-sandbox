// České vysvětlení chyb parseru: špatný režim, překlep, neúplný nebo nejednoznačný příkaz.

const MODE_PATH = {
  user: ['uživatelský režim', null],
  priv: ['privilegovaný režim (#)', 'enable'],
  config: ['globální konfigurace', 'configure terminal'],
  if: ['konfigurace rozhraní', 'interface <rozhraní>'],
  line: ['konfigurace linky', 'line console 0 nebo line vty 0 4'],
  vlan: ['konfigurace VLAN', 'vlan <číslo>'],
  dhcp: ['konfigurace DHCP poolu', 'ip dhcp pool <název>'],
  dhcp6: ['konfigurace DHCPv6 poolu', 'ipv6 dhcp pool <název>'],
};

// Vzdálenost dvou slov (Damerau-Levenshtein), prohozená písmena se počítají jako jedna chyba.
export function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

function typo(tree, { mode, body, at }, tags) {
  const word = body.slice(at).split(/\s+/)[0].toLowerCase();
  if (word.length < 3) return null;
  const options = (tree.help(mode, body.slice(0, at), tags) || [])
    .map(([w]) => w)
    .filter((w) => /^[a-z]/.test(w));
  // Porovnává se s celým slovem i se stejně dlouhým začátkem (student často zkracuje).
  const scored = options
    .map((w) => [w, Math.min(distance(word, w), distance(word, w.slice(0, word.length)))])
    .filter(([, score]) => score <= (word.length > 5 ? 2 : 1))
    .sort((a, b) => a[1] - b[1]);
  return scored[0]?.[0] || null;
}

function otherMode(tree, { mode, body }, tags) {
  return Object.keys(MODE_PATH).find((m) => m !== mode && m !== 'user'
    && ['run', 'incomplete'].includes(outcome(tree.parse(m, body, tags))));
}

const outcome = (result) => result.error || 'run';

export function explainError(tree, error, tags) {
  const { type, mode, body } = error;
  const command = body.trim();
  if (type === 'ambiguous') {
    return `Zkratka není jednoznačná – napiš víc písmen. Pomůže "${command}?".`;
  }
  if (type === 'incomplete') {
    return `Příkaz není celý. Napiš "${command} ?" a uvidíš, co může následovat.`;
  }
  const target = otherMode(tree, error, tags);
  if (target) {
    const [name, how] = MODE_PATH[target];
    if (target === 'priv' && !['user', 'priv'].includes(mode)) {
      return `Tento příkaz patří do privilegovaného režimu (#). Napiš před něj "do", nebo se vrať příkazem "end".`;
    }
    return `Tento příkaz patří do jiného režimu: ${name}. Dostaneš se tam příkazem "${how}".`;
  }
  const suggestion = typo(tree, error, tags);
  if (suggestion) return `Nejspíš překlep – myslel jsi "${suggestion}"?`;
  return 'Příkaz tady neznám. Znak ^ ukazuje, kde nastal problém; "?" vypíše možnosti.';
}
