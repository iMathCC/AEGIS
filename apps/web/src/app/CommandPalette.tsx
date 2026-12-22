import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Icon } from '@/components/icons';
import { focusQuickCapture } from '@/lib/capture';
import { buildCommands, filterCommands, type Command } from '@/lib/commands';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Paleta de comandos (Ctrl/Cmd+K). Usa `<dialog>` modal: o navegador cuida do foco preso,
 * do Esc e de tornar o resto da página inerte. Padrão ARIA combobox + listbox.
 */
export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const all = useMemo(() => buildCommands(), []);
  const results = useMemo(() => filterCommands(all, query), [all, query]);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (open && !element.open) {
      setQuery('');
      setActive(0);
      element.showModal();
      input.current?.focus();
    } else if (!open) {
      if (element.open) element.close();
      // Zera a busca ao fechar: na próxima abertura não sobra resultado da busca anterior.
      setQuery('');
      setActive(0);
    }
  }, [open]);

  function run(command: Command) {
    onClose();
    if (command.action === 'capture') {
      navigate('/');
      focusQuickCapture();
    } else if (command.path !== undefined) {
      navigate(command.path);
    }
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const command = results[active];
      if (command !== undefined) run(command);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Paleta de comandos"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className="m-auto mt-[12vh] w-[min(92vw,34rem)] rounded-xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-overlay"
    >
      <div className="flex items-center gap-2 border-b border-border px-4">
        <Icon name="search" size={18} className="shrink-0 text-muted-foreground" />
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-list"
          aria-activedescendant={results[active] ? `command-${results[active].id}` : undefined}
          aria-label="Buscar página ou ação"
          autoComplete="off"
          spellCheck={false}
          placeholder="Buscar página ou ação…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="min-h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      <ul
        id="command-list"
        role="listbox"
        aria-label="Resultados"
        className="max-h-[50vh] overflow-y-auto p-2"
      >
        {results.length === 0 && (
          <li className="px-3 py-6 text-center text-sm text-muted-foreground" role="presentation">
            Nada encontrado para “{query}”.
          </li>
        )}
        {results.map((command, index) => (
          <li
            key={command.id}
            id={`command-${command.id}`}
            role="option"
            aria-selected={index === active}
            onMouseMove={() => setActive(index)}
            onClick={() => run(command)}
            className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm ${
              index === active ? 'bg-accent text-accent-foreground' : ''
            }`}
          >
            <Icon name={command.iconKey} size={18} className="shrink-0 text-primary" />
            <span className="min-w-0 flex-1 truncate">{command.label}</span>
            <span className="text-xs text-muted-foreground">{command.hint}</span>
          </li>
        ))}
      </ul>
      <p className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
        ↑ ↓ para escolher · Enter para abrir · Esc para fechar
      </p>
    </dialog>
  );
}
