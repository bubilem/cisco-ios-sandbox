// Chování konzole v prohlížeči: klávesy, historie, vkládání více řádků.
const MAX_LINES = 2000;

// Druh řádku výstupu podle obsahu, kvůli barevnému odlišení.
function kindOf(text) {
  if (/^%[A-Z0-9_]+-\d-[A-Z0-9_]+:/.test(text)) return 'syslog';
  if (/^%|^\s*\^$/.test(text)) return 'error';
  return '';
}

export function createTerminal({ root, output, prompt, input }, onChange, showHints = () => true) {
  let session = null;
  let cursor = 0;

  const append = (row) => {
    output.append(row);
    while (output.childElementCount > MAX_LINES) output.firstChild.remove();
  };

  const write = (text, kind = kindOf(text)) => {
    const row = document.createElement('div');
    row.textContent = text;
    row.className = kind;
    append(row);
  };

  // Zadaný řádek: výzva a příkaz mají vlastní barvu.
  const echo = (command) => {
    const row = document.createElement('div');
    for (const [kind, text] of [['ps', session.prompt], ['cmd', command]]) {
      const part = document.createElement('span');
      part.className = kind;
      part.textContent = text;
      row.append(part);
    }
    append(row);
  };

  const refresh = () => {
    prompt.textContent = session.prompt;
    input.type = session.hidden ? 'password' : 'text';
    root.scrollTop = root.scrollHeight;
  };

  const submit = (line) => {
    echo(session.hidden ? '' : line);
    const before = { mode: session.mode, context: session.context };
    const answering = Boolean(session.pending);
    const result = session.execute(line);
    result.forEach((text) => write(text));
    const failed = result.some((text) => kindOf(text) === 'error');
    const hint = showHints() && session.explain();
    if (hint) write(hint, 'hint');
    cursor = session.history.length;
    refresh();
    const reloaded = result.some((text) => text.includes('%SYS-5-RELOAD'));
    onChange({ command: answering ? '' : line.trim(), failed, reloaded, modeBefore: before });
  };

  input.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey ? e.key.toLowerCase() : '';
    if (e.key === 'Enter') {
      const line = input.value;
      input.value = '';
      submit(line);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      input.value = session.complete(input.value) ?? input.value;
    } else if (ctrl === 'l') {
      e.preventDefault();
      output.textContent = '';
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (session.pending) return;
      cursor = Math.max(0, Math.min(session.history.length, cursor + (e.key === 'ArrowUp' ? -1 : 1)));
      input.value = session.history[cursor] || '';
    } else if (ctrl === 'z' || (ctrl === 'c' && input.selectionStart === input.selectionEnd && !window.getSelection().toString())) {
      e.preventDefault();
      echo(`${input.value}^${ctrl.toUpperCase()}`);
      input.value = '';
      const before = { mode: session.mode, context: session.context };
      session.interrupt(ctrl);
      refresh();
      onChange({ command: '', failed: false, modeBefore: before });
    }
  });

  // "?" zachytáváme na úrovni vkládaného textu, funguje tak i na mobilních klávesnicích.
  input.addEventListener('beforeinput', (e) => {
    if (!e.data?.endsWith('?') || e.inputType !== 'insertText' || session.pending) return;
    e.preventDefault();
    input.value += e.data.slice(0, -1);
    echo(`${input.value}?`);
    session.helpFor(input.value).forEach((text) => write(text, 'help'));
    refresh();
    onChange({ command: '', failed: false, modeBefore: { mode: session.mode, context: session.context } });
  });

  // Vložený blok příkazů se provede řádek po řádku jako ve skutečné konzoli.
  input.addEventListener('paste', (e) => {
    const text = e.clipboardData.getData('text');
    if (!text.includes('\n')) return;
    e.preventDefault();
    const lines = (input.value + text).split(/\r?\n/);
    input.value = lines.pop();
    lines.forEach(submit);
  });

  root.addEventListener('mouseup', () => {
    if (!window.getSelection().toString()) input.focus();
  });

  return {
    // Systémová hlášení vyvolaná mimo konzoli (např. zapojením kabelu).
    log(lines) {
      lines.forEach((text) => write(text));
      if (lines.length) refresh();
    },
    // Předepíše příkaz; odeslat ho musí uživatel.
    insert(text) {
      if (session.pending) return;
      input.value = text;
      input.focus();
      input.setSelectionRange(text.length, text.length);
    },
    attach(next) {
      session = next;
      cursor = 0;
      output.textContent = '';
      input.value = '';
      write('Press RETURN to get started!');
      write('');
      refresh();
      input.focus();
    },
  };
}
