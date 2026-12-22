import { THEME_OPTIONS, useThemePreference } from '@/lib/theme';

export function AppearanceSection() {
  const [preference, setPreference] = useThemePreference();
  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm" aria-labelledby="appearance-title">
      <h2 id="appearance-title" className="text-lg font-semibold">
        Aparência
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Escolha o tema deste aparelho. A preferência fica salva só neste navegador.
      </p>
      <div
        role="radiogroup"
        aria-labelledby="appearance-title"
        className="mt-4 grid gap-2 sm:grid-cols-3"
      >
        {THEME_OPTIONS.map((option) => {
          const selected = preference === option.value;
          return (
            <label
              key={option.value}
              className={`flex min-h-11 cursor-pointer flex-col gap-0.5 rounded-lg border p-3 text-sm focus-within:ring-2 focus-within:ring-ring ${
                selected ? 'border-primary bg-accent text-accent-foreground' : 'hover:bg-secondary'
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                <input
                  type="radio"
                  name="theme"
                  value={option.value}
                  checked={selected}
                  onChange={() => setPreference(option.value)}
                  className="accent-[var(--primary)]"
                />
                {option.label}
              </span>
              <span className={selected ? 'text-accent-foreground' : 'text-muted-foreground'}>
                {option.description}
              </span>
            </label>
          );
        })}
      </div>
    </section>
  );
}
