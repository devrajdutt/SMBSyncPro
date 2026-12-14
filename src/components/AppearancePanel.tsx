import React from 'react';
import { Palette, Moon, Sun, LayoutTemplate, Sparkles, RotateCcw, Check } from 'lucide-react';
import { UiThemeMode, useUiTheme } from '../context/ThemeContext';

const THEME_OPTIONS: Array<{
  id: UiThemeMode;
  title: string;
  subtitle: string;
  badge?: string;
  icon: React.FC<{ className?: string }>;
  swatches: [string, string, string];
}> = [
  {
    id: 'm3-dark',
    title: 'Material 3 Dark',
    subtitle: 'Tonal dark surfaces, bottom nav bar & left rail, pill buttons, and M3 switches.',
    badge: 'Preview Active',
    icon: Moon,
    swatches: ['#111318', '#1d2024', '#a8c7fa'],
  },
  {
    id: 'm3-light',
    title: 'Material 3 Light',
    subtitle: 'Crisp daylight tonal containers with high-contrast M3 blue accents.',
    icon: Sun,
    swatches: ['#f7f9fc', '#ebeef4', '#0b57d0'],
  },
  {
    id: 'classic',
    title: 'Classic Console (Original)',
    subtitle: 'Instant rollback to the original dark slate top-tab layout.',
    icon: LayoutTemplate,
    swatches: ['#020617', '#1e293b', '#2563eb'],
  },
];

export const AppearancePanel: React.FC = () => {
  const {
    uiTheme,
    setUiTheme,
    useDynamicAndroidColors,
    setUseDynamicAndroidColors,
    hasNativeDynamicColors,
    rollbackToClassic,
  } = useUiTheme();

  return (
    <section className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-white text-sm flex items-center space-x-2">
            <Palette className="w-4 h-4 text-blue-400" />
            <span>Interface Style &amp; Material 3 Preview</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Try the full Material Design 3 layout pass or switch right back to the Classic Console anytime with zero data loss.
          </p>
        </div>
        {uiTheme !== 'classic' && (
          <button
            type="button"
            onClick={rollbackToClassic}
            className="min-h-[40px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
            <span>Rollback to Classic</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {THEME_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = uiTheme === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setUiTheme(opt.id)}
              className={`p-4 rounded-xl border text-left transition flex flex-col justify-between gap-3 ${
                active
                  ? 'bg-blue-600/15 border-blue-500 ring-1 ring-blue-500/40'
                  : 'bg-slate-900/60 border-slate-700/80 hover:border-slate-600'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-xs text-white">
                    <Icon className="w-3.5 h-3.5 text-blue-400" />
                    <span>{opt.title}</span>
                  </span>
                  {active && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">{opt.subtitle}</p>
              </div>
              <div className="flex items-center gap-1.5 pt-1">
                {opt.swatches.map((hex, idx) => (
                  <span
                    key={idx}
                    className="w-5 h-5 rounded-full border border-white/15"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </button>
          );
        })}
      </div>

      {uiTheme !== 'classic' && (
        <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-900/60 border border-slate-700/60 cursor-pointer gap-3 text-xs">
          <div>
            <span className="font-semibold text-white flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>Android 12+ Material You Wallpaper Colors</span>
            </span>
            <span className="text-[11px] text-slate-400 block mt-0.5">
              {hasNativeDynamicColors
                ? 'Active on this Android 12+ device — tints primary accents from your system wallpaper palette.'
                : 'When running in the Android APK on Android 12+, tints accents from your phone wallpaper automatically.'}
            </span>
          </div>
          <input
            type="checkbox"
            checked={useDynamicAndroidColors}
            onChange={(e) => setUseDynamicAndroidColors(e.target.checked)}
            className="w-4 h-4 rounded text-blue-500 shrink-0"
          />
        </label>
      )}
    </section>
  );
};
