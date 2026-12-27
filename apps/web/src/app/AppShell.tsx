import type { UserDto } from '@personal-os/shared';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { AegisMark } from '@/components/brand/AegisMark';
import { Icon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import {
  DESTINATIONS,
  MORE_ITEMS,
  SETTINGS_ITEM,
  destinationFor,
  destinationItems,
  findNavigationItem,
  isCurrentNavigationItem,
  type NavigationItem,
} from '@/lib/navigation';
import { BottomBar } from './BottomBar';
import { CommandPalette } from './CommandPalette';
import { nextFocusTarget } from './focus-trap';

interface AppShellProps {
  suspended?: boolean;
  user: UserDto;
  children: ReactNode;
  onSignOut: () => Promise<void>;
}

function NavigationLinks({
  onNavigate,
  firstLinkRef,
}: {
  onNavigate?: () => void;
  firstLinkRef?: RefObject<HTMLAnchorElement | null>;
}) {
  const location = useLocation();
  const currentDestination = destinationFor(location.pathname);
  const currentItem = findNavigationItem(location.pathname);

  const itemClass = (active: boolean) =>
    `flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
      active
        ? 'bg-primary/10 font-medium text-primary'
        : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
    }`;

  const itemLink = (item: NavigationItem) => (
    <li key={item.key}>
      <NavLink
        to={item.path}
        end={item.path === '/'}
        onClick={onNavigate}
        aria-current={isCurrentNavigationItem(location.pathname, item) ? 'page' : undefined}
        className={itemClass(isCurrentNavigationItem(location.pathname, item))}
      >
        <Icon name={item.key} size={18} className="shrink-0" />
        <span className="truncate">{item.label}</span>
        {item.availability !== 'available' && (
          <span
            className="ml-auto size-1.5 shrink-0 rounded-full bg-muted-foreground/60"
            title={item.availability === 'planned' ? 'Em preparação' : 'Não configurada'}
          />
        )}
      </NavLink>
    </li>
  );

  const moreHasCurrent =
    currentItem !== undefined && MORE_ITEMS.some((item) => item.key === currentItem.key);
  const labelClass =
    'px-3 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase';

  return (
    <nav aria-label="Navegação principal" className="space-y-6">
      <ul className="space-y-1">
        {DESTINATIONS.map((destination, index) => {
          const active = currentDestination?.id === destination.id;
          const exact = location.pathname === destination.path;
          // Os itens do destino ativo aparecem logo abaixo: o contexto vem junto.
          const children = active
            ? destinationItems(destination).filter((item) => item.path !== destination.path)
            : [];
          return (
            <li key={destination.id}>
              <Link
                to={destination.path}
                ref={index === 0 ? firstLinkRef : undefined}
                onClick={onNavigate}
                aria-current={exact ? 'page' : active ? 'true' : undefined}
                className={itemClass(active)}
              >
                <Icon name={destination.iconKey} size={18} className="shrink-0" />
                <span className="truncate">{destination.label}</span>
              </Link>
              {children.length > 0 && (
                <ul className="mt-1 mb-2 ml-5 space-y-0.5 border-l border-border pl-2">
                  {children.map(itemLink)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      <details key={`more-${moreHasCurrent}`} open={moreHasCurrent}>
        <summary
          className={`${labelClass} flex min-h-11 cursor-pointer items-center rounded-lg hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring`}
        >
          Mais
          <span className="ml-2 font-normal normal-case">({MORE_ITEMS.length})</span>
        </summary>
        <ul className="mt-1 space-y-1">{MORE_ITEMS.map(itemLink)}</ul>
      </details>

      {SETTINGS_ITEM !== undefined && (
        <div>
          <p className={labelClass}>Sistema</p>
          <ul className="mt-2 space-y-1">{itemLink(SETTINGS_ITEM)}</ul>
        </div>
      )}
    </nav>
  );
}

export function AppShell({ user, children, suspended = false, onSignOut }: AppShellProps) {
  const [menuRequested, setMenuOpen] = useState(false);
  const [paletteRequested, setPaletteOpen] = useState(false);
  // Suspenso (sessão expirada): nenhum modal pode prender o foco por cima do login.
  const menuOpen = menuRequested && !suspended;
  const paletteOpen = paletteRequested && !suspended;
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const location = useLocation();
  const firstLink = useRef<HTMLAnchorElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const background = useRef<HTMLDivElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const current = findNavigationItem(location.pathname);
  const pageLabel = current?.label ?? destinationFor(location.pathname)?.label ?? null;
  const firstRender = useRef(true);

  // Troca de página numa SPA: atualiza o título da aba e leva o foco ao conteúdo, para que
  // leitor de tela e teclado percebam a mudança. Não age na primeira carga.
  useEffect(() => {
    document.title = pageLabel === null ? 'AEGIS' : `${pageLabel} · AEGIS`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [location.pathname, pageLabel]);

  // Ctrl/Cmd+K abre a paleta de comandos de qualquer tela.
  useEffect(() => {
    if (suspended) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [suspended]);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
  }, []);

  const closeMenuAndRestoreFocus = useCallback(() => {
    closeMenu();
    // Devolve o foco depois de o drawer ser removido do DOM.
    requestAnimationFrame(() => trigger.current?.focus());
  }, [closeMenu]);

  // Fechar o drawer também no back/forward do navegador. Não depende da troca de tela: ela só
  // termina quando o arquivo da tela chega, e fecharia um menu aberto nesse meio-tempo.
  useEffect(() => {
    window.addEventListener('popstate', closeMenu);
    return () => window.removeEventListener('popstate', closeMenu);
  }, [closeMenu]);

  useEffect(() => {
    if (!menuOpen) return;
    firstLink.current?.focus();
    const container = dialog.current;
    const shell = background.current;
    const side = sidebar.current;
    if (shell) shell.inert = true;
    if (side) side.inert = true;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenuAndRestoreFocus();
        return;
      }
      if (event.key !== 'Tab' || container === null) return;
      const target = nextFocusTarget(
        container,
        document.activeElement instanceof HTMLElement ? document.activeElement : null,
        event.shiftKey,
      );
      if (target === null) return;
      event.preventDefault();
      target.focus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (shell) shell.inert = false;
      if (side) side.inert = false;
    };
  }, [menuOpen, closeMenuAndRestoreFocus]);

  const firstName = user.displayName.trim().split(/\s+/u)[0] || user.displayName;

  async function handleSignOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await onSignOut();
    } catch {
      setSignOutError('Não foi possível encerrar a sessão. Tente novamente.');
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="min-h-dvh overflow-x-hidden bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Ir para o conteúdo
      </a>

      <aside
        ref={sidebar}
        className="fixed inset-y-0 left-0 z-20 hidden w-72 flex-col border-r border-border bg-card/70 px-4 py-6 lg:flex"
      >
        <div className="flex items-center gap-3 px-2">
          <div
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/25"
          >
            <AegisMark size={20} />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight">AEGIS</p>
            <p className="text-[11px] text-muted-foreground">Sistema pessoal</p>
          </div>
        </div>

        <div className="mt-8 flex-1 overflow-y-auto">
          <NavigationLinks />
        </div>

        <div className="mt-4 border-t border-border pt-4">
          <p className="truncate px-3 text-xs text-muted-foreground">{firstName}</p>
          {signOutError !== null && (
            <p className="mt-2 px-3 text-xs text-destructive" role="alert">
              {signOutError}
            </p>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2 min-h-11 w-full justify-start text-muted-foreground hover:text-foreground"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
          >
            Encerrar sessão
          </Button>
        </div>
      </aside>

      <div ref={background} className="lg:pl-72">
        <header className="sticky top-0 z-10 flex min-h-16 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-sm sm:px-6">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="min-h-11 min-w-11 lg:hidden"
            aria-label={menuOpen ? 'Fechar navegação' : 'Abrir navegação'}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            ref={trigger}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Icon name={menuOpen ? 'close' : 'menu'} size={20} />
          </Button>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold tracking-[0.16em] text-primary uppercase">
              {current || destinationFor(location.pathname) ? 'AEGIS' : 'Navegação'}
            </p>
            <h1 className="truncate text-sm font-semibold sm:text-base">
              {current?.label ??
                destinationFor(location.pathname)?.label ??
                'Página não encontrada'}
            </h1>
          </div>
          <Button
            type="button"
            variant="outline"
            className="ml-auto min-h-11 gap-2 text-muted-foreground"
            aria-keyshortcuts="Control+K Meta+K"
            onClick={() => setPaletteOpen(true)}
          >
            <Icon name="search" size={16} />
            <span className="sr-only sm:not-sr-only">Buscar</span>
            <span className="sr-only"> página ou ação</span>
            <kbd
              aria-hidden="true"
              className="hidden rounded border border-border px-1.5 text-[10px] sm:inline"
            >
              Ctrl K
            </kbd>
          </Button>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl px-4 pt-6 pb-28 sm:px-6 sm:pt-8 lg:pb-8"
        >
          {children}
        </main>
        <BottomBar moreOpen={menuOpen} onOpenMore={() => setMenuOpen(true)} />
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Fechar navegação"
            className="absolute inset-0 bg-overlay"
            onClick={closeMenuAndRestoreFocus}
          />
          <div
            ref={dialog}
            id="mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="Navegação"
            className="absolute inset-y-0 left-0 flex w-[min(88vw,20rem)] flex-col border-r border-border bg-card px-4 py-6 shadow-2xl"
          >
            <div className="flex items-center justify-between px-2">
              <div className="flex items-center gap-3">
                <div
                  aria-hidden="true"
                  className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/25"
                >
                  <AegisMark size={20} />
                </div>
                <div>
                  <p className="text-sm font-semibold">AEGIS</p>
                  <p className="text-[11px] text-muted-foreground">{firstName}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11"
                aria-label="Fechar navegação"
                onClick={closeMenuAndRestoreFocus}
              >
                <Icon name="close" size={20} />
              </Button>
            </div>
            <div className="mt-8 flex-1 overflow-y-auto">
              <NavigationLinks firstLinkRef={firstLink} onNavigate={closeMenu} />
            </div>
            {signOutError !== null && (
              <p className="mt-2 text-xs text-destructive" role="alert">
                {signOutError}
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              className="mt-4 min-h-11 w-full"
              onClick={() => {
                closeMenu();
                void handleSignOut();
              }}
              disabled={signingOut}
            >
              Encerrar sessão
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
