import { BookOpen, Landmark, LogOut, Moon, Scale, Sun, UserCog } from 'lucide-react';
import type { ActiveTab, PlatformStatus } from '../types';
import { Seal } from './ui';

const NAV: { id: ActiveTab; label: string; icon: typeof Scale }[] = [
  { id: 'console', label: 'Intake console', icon: Scale },
  { id: 'knowledge', label: 'Firm knowledge', icon: BookOpen },
  { id: 'firm', label: 'Firm profile', icon: Landmark },
  { id: 'account', label: 'Account', icon: UserCog },
];

export function Rail({
  active,
  onChange,
  dark,
  onToggleTheme,
  status,
  isOwner,
  onSignOut,
}: {
  active: ActiveTab;
  onChange: (tab: ActiveTab) => void;
  dark: boolean;
  onToggleTheme: () => void;
  status: PlatformStatus | null;
  isOwner: boolean;
  onSignOut: () => void;
}) {
  const live = status?.mode === 'live';

  return (
    <aside className="z-30 flex h-full w-[68px] shrink-0 flex-col items-center border-r border-line bg-surface py-5">
      <button
        onClick={() => onChange('console')}
        className="group mb-8 flex flex-col items-center gap-2.5"
        title="GAVEL — intake desk"
      >
        <span className="font-display text-[13px] uppercase tracking-[0.34em] text-ink transition group-hover:text-brass">
          Gav<span className="text-brass">e</span>l
        </span>
        <span className="h-px w-6 bg-line-strong" />
      </button>

      <nav className="flex w-full flex-col items-center gap-1.5 px-3">
        {NAV.filter((item) => item.id !== 'account' || isOwner).map(({ id, label, icon: Icon }) => {
          const isActive = active === id;
          return (
            <button
              key={id}
              onClick={() => onChange(id)}
              title={label}
              aria-label={label}
              className={`relative flex h-10 w-full items-center justify-center rounded-full transition ${
                isActive ? 'text-brass' : 'text-faint hover:text-ink'
              }`}
            >
              {isActive && <span className="absolute -left-3 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full bg-brass" />}
              <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
          );
        })}
      </nav>

      <div className="mt-auto flex w-full flex-col items-center gap-4 px-3">
        {status?.demo?.enabled && (
          <span
            className="rounded-full border border-line px-2 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.16em] text-faint"
            title={`Shared demo workspace. Visitor data resets after ${status.demo.resetHours ?? 6} hours.`}
          >
            demo
          </span>
        )}
        {status && (
          <div className="flex flex-col items-center gap-1.5" title={live ? `AI is on (${status.aiMode === 'full' ? 'unmasked' : 'masked'}) · ${status.model}` : 'No outside AI: fixed questions and rules only'}>
            <Seal tone={live ? 'ok' : 'warn'} pulse={live} />
            <span className={`font-mono text-[9px] tracking-[0.16em] ${live ? 'text-ok' : 'text-warn'}`}>
              {live ? 'AI ON' : 'AI OFF'}
            </span>
          </div>
        )}
        <button
          onClick={onToggleTheme}
          title="Toggle theme"
          className="flex h-8 w-8 items-center justify-center rounded-full text-faint transition hover:text-brass"
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
        <button
          onClick={onSignOut}
          title="Sign out"
          className="flex h-8 w-8 items-center justify-center rounded-full text-faint transition hover:text-brass"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
