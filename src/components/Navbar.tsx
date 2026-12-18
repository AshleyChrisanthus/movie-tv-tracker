import React from 'react';
import { Film, Plus, Settings, Search, RefreshCw, Palette, Sun, Moon, CloudSun, Network, Tv, Cloud, MoreHorizontal } from 'lucide-react';
import type { ThemeMode, SyncStatus } from '../types';
import { ResponsiveWeatherPill } from '../responsive-ui/ResponsiveWeatherPill';
import { BrandHomeButton } from './ui/BrandHomeButton';
import { IconButton } from './ui/IconButton';
import { ActionMenu, type ActionMenuItem } from './ui/ActionMenu';

export interface NavbarProps {
  onOpenSearch: () => void;
  onOpenManual: () => void;
  onOpenSettings: () => void;
  onOpenCloudSync?: () => void;
  cloudSyncStatus?: SyncStatus;
  onStartSyncAll: () => void;
  isSyncing: boolean;
  onStartStreamingSync?: () => void;
  isSyncingStreaming?: boolean;
  onOpenTheme: () => void;
  onToggleTheme: () => void;
  themeMode?: ThemeMode;
  currentTab?: 'library' | 'canvas' | 'upcoming';
  onSelectTab?: (tab: 'library' | 'canvas' | 'upcoming') => void;
  stats?: {
    watching?: number;
    completed?: number;
    total?: number;
    [key: string]: number | undefined;
  };
}

export default function Navbar({
  onOpenSearch,
  onOpenManual,
  onOpenSettings,
  onOpenCloudSync,
  cloudSyncStatus,
  onStartSyncAll,
  isSyncing,
  onStartStreamingSync,
  isSyncingStreaming = false,
  onOpenTheme,
  onToggleTheme,
  themeMode = 'dark',
  currentTab = 'library',
  onSelectTab,
  stats: _stats
}: NavbarProps): React.JSX.Element {
  const modeLabel =
    themeMode === 'dark'
      ? 'Switch to Light Mode'
      : themeMode === 'light'
      ? 'Switch to Responsive UI Mode'
      : 'Switch to Dark Mode';

  const overflowMenuItems: ActionMenuItem[] = [
    {
      id: 'sync-all',
      label: isSyncing ? 'Syncing...' : 'Sync All',
      icon: <RefreshCw className={`w-3.5 h-3.5 text-[var(--accent-text)] ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />,
      disabled: isSyncing || isSyncingStreaming,
      onSelect: onStartSyncAll,
    },
    ...(onStartStreamingSync
      ? [
          {
            id: 'sync-streaming',
            label: isSyncingStreaming ? 'Syncing Streaming...' : 'Sync Streaming',
            icon: <Tv className={`w-3.5 h-3.5 text-emerald-400 ${isSyncingStreaming ? 'animate-spin' : ''}`} aria-hidden="true" />,
            disabled: isSyncing || isSyncingStreaming,
            onSelect: onStartStreamingSync,
          },
        ]
      : []),
    ...(onOpenCloudSync
      ? [
          {
            id: 'cloud-sync',
            label:
              cloudSyncStatus?.state === 'synced'
                ? 'Cloud Sync (Synced)'
                : cloudSyncStatus?.state === 'syncing'
                ? 'Cloud Sync (Syncing)'
                : cloudSyncStatus?.state === 'error'
                ? 'Cloud Sync (Error)'
                : 'Cloud Sync',
            icon: <Cloud className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />,
            onSelect: onOpenCloudSync,
          },
        ]
      : []),
    {
      id: 'customize-theme',
      label: 'Customize Theme & Colors',
      icon: <Palette className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />,
      onSelect: onOpenTheme,
    },
    {
      id: 'toggle-mode',
      label: modeLabel,
      icon:
        themeMode === 'dark' ? (
          <Moon className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
        ) : themeMode === 'light' ? (
          <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
        ) : (
          <CloudSun className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
        ),
      onSelect: onToggleTheme,
    },
  ];

  return (
    <header className="hidden md:block shrink-0 sticky top-0 z-30 bingelog-desktop-navbar bg-[var(--bg-secondary)]/85 backdrop-blur-xl border-b border-[var(--border-light)] px-4 lg:px-8 py-3 transition-all">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 lg:gap-3">
        
        {/* Brand */}
        <BrandHomeButton
          label="BingeLog Library Home"
          onClick={() => onSelectTab?.('library')}
          className="flex items-center gap-3 group shrink-0"
        >
          <div className="w-10 h-10 rounded-xl bg-[var(--accent)] flex items-center justify-center shadow-lg shadow-[var(--accent)]/25 group-hover:scale-105 transition-all shrink-0">
            <Film className="w-5 h-5 text-[var(--accent-fg)]" aria-hidden="true" />
          </div>
          <div className="flex items-center whitespace-nowrap">
            <span className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              BingeLog
            </span>
            <span className="hidden sm:inline-block ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border border-[var(--border-light)]">
              Tracker
            </span>
          </div>
        </BrandHomeButton>

        {/* Primary View Switcher: Library vs Franchise Canvas */}
        {onSelectTab && (
          <nav aria-label="Primary navigation" className="flex items-center p-1 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-light)] shrink-0">
            <button
              type="button"
              aria-current={currentTab === 'library' ? 'page' : undefined}
              onClick={() => onSelectTab('library')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                currentTab === 'library'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Library</span>
            </button>
            <button
              type="button"
              aria-current={currentTab === 'canvas' ? 'page' : undefined}
              onClick={() => onSelectTab('canvas')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                currentTab === 'canvas'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Network className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Franchise Canvas</span>
              <span className="sm:hidden">Canvas</span>
            </button>
          </nav>
        )}

        {/* Global Search Bar trigger (App Directory Inset Style) */}
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex-1 min-w-0 max-w-md hidden sm:flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[var(--input-bg)] hover:bg-[var(--bg-hover)] border border-[var(--input-border)] hover:border-[var(--input-focus)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all text-xs group shadow-inner overflow-hidden"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Search className="w-4 h-4 text-[var(--text-secondary)] group-hover:text-[var(--accent-text)] transition-colors shrink-0" aria-hidden="true" />
            <span className="truncate">Search movies & TV shows to add...</span>
          </div>
          <kbd className="hidden 2xl:inline-block shrink-0 text-[11px] font-mono uppercase bg-[var(--bg-secondary)] text-[var(--text-secondary)] px-1.5 py-0.5 rounded border border-[var(--border-light)] shadow-xs">
            Ctrl+K
          </kbd>
        </button>

        {/* Action Buttons & Quick Stats */}
        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
          {/* Mobile search icon */}
          <IconButton
            label="Search to add"
            onClick={onOpenSearch}
            className="sm:hidden p-2 rounded-xl bg-[var(--card-bg)] border border-[var(--border-light)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-all"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
          </IconButton>

          {/* Add Custom / Manual Button */}
          <button
            type="button"
            onClick={onOpenManual}
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-semibold transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0"
            title="Add Custom Movie or TV Show"
          >
            <Plus className="w-4 h-4 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Add Custom</span>
          </button>

          {/* Full Desktop Inline Utility Controls (>= 1280px) */}
          <div className="hidden xl:flex items-center gap-1.5 lg:gap-2">
            {/* Sync All Library Button */}
            <button
              type="button"
              onClick={onStartSyncAll}
              disabled={isSyncing || isSyncingStreaming}
              className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0 ${
                isSyncing
                  ? 'bg-[var(--bg-hover)] text-[var(--accent-text)] border-[var(--accent)] cursor-wait'
                  : 'bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border-[var(--border-light)]'
              }`}
              title="Sync all movies and TV shows to update certifications, runtimes, and episodes"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">{isSyncing ? 'Syncing...' : 'Sync All'}</span>
            </button>

            {/* Sync Streaming Options Button */}
            {onStartStreamingSync && (
              <button
                type="button"
                onClick={onStartStreamingSync}
                disabled={isSyncing || isSyncingStreaming}
                className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0 ${
                  isSyncingStreaming
                    ? 'bg-[var(--bg-hover)] text-emerald-400 border-emerald-500 cursor-wait'
                    : 'bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border-[var(--border-light)]'
                }`}
                title="Update streaming availability and platforms for movies and TV shows"
              >
                <Tv className={`w-3.5 h-3.5 text-emerald-400 shrink-0 ${isSyncingStreaming ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span className="hidden sm:inline">{isSyncingStreaming ? 'Syncing...' : 'Sync Streaming'}</span>
              </button>
            )}

            {/* E2EE Cloud Sync & QR Pairing Button */}
            {onOpenCloudSync && (
              <button
                type="button"
                onClick={onOpenCloudSync}
                className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer whitespace-nowrap shrink-0 ${
                  cloudSyncStatus?.state === 'synced'
                    ? 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                    : cloudSyncStatus?.state === 'syncing'
                    ? 'bg-sky-500/10 text-sky-400 border-sky-500/30'
                    : cloudSyncStatus?.state === 'error'
                    ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                    : cloudSyncStatus?.state === 'offline'
                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    : 'bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border-[var(--border-light)]'
                }`}
                title="End-to-End Encrypted (E2EE) Cloud Sync & QR Device Pairing"
              >
                {cloudSyncStatus?.state === 'syncing' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span className="hidden md:inline">↻ SYNCING</span>
                  </>
                ) : cloudSyncStatus?.state === 'synced' ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="text-[11px] tracking-wide">SYNCED</span>
                  </>
                ) : cloudSyncStatus?.state === 'offline' ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    <span className="text-[11px] tracking-wide">OFFLINE</span>
                  </>
                ) : cloudSyncStatus?.state === 'error' ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    <span className="text-[11px] tracking-wide">SYNC ERR</span>
                  </>
                ) : (
                  <>
                    <Cloud className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                    <span className="hidden md:inline">Cloud Sync</span>
                  </>
                )}
              </button>
            )}

            <ResponsiveWeatherPill onOpenSettings={onOpenTheme} />

            {/* Customize Theme & Colors Button (App Directory Palette Button) */}
            <IconButton
              label="Customize Theme & Colors"
              onClick={onOpenTheme}
              className="p-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] transition-all shadow-sm active:scale-95"
            >
              <Palette className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
            </IconButton>

            {/* Theme Appearance Mode Cycle Button */}
            <IconButton
              label={modeLabel}
              onClick={onToggleTheme}
              className="p-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] transition-all shadow-sm active:scale-95"
            >
              {themeMode === 'dark' ? (
                <Moon className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              ) : themeMode === 'light' ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <CloudSun className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              )}
            </IconButton>
          </div>

          {/* Overflow ActionMenu for narrower desktop / zoomed viewports (< 1280px) */}
          <div className="flex xl:hidden items-center gap-1.5">
            <ResponsiveWeatherPill onOpenSettings={onOpenTheme} />
            <ActionMenu
              label="More actions"
              items={overflowMenuItems}
              triggerClassName="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-semibold transition-all shadow-sm"
              triggerContent={
                <>
                  <MoreHorizontal className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
                  <span>More</span>
                </>
              }
            />
          </div>

          {/* Settings & Export Button */}
          <IconButton
            label="Settings, API Key & Data Backup"
            onClick={onOpenSettings}
            className="p-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] transition-all shadow-sm active:scale-95"
          >
            <Settings className="w-4 h-4" aria-hidden="true" />
          </IconButton>
        </div>

      </div>
    </header>
  );
}
