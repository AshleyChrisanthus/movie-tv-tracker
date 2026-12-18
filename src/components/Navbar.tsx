import React from 'react';
import { Film, Plus, Settings, Search, RefreshCw, Palette, Sun, Moon, CloudSun, Network, Tv, Cloud } from 'lucide-react';
import type { ThemeMode, SyncStatus } from '../types';
import { ResponsiveWeatherPill } from '../responsive-ui/ResponsiveWeatherPill';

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
  stats
}: NavbarProps): React.JSX.Element {
  return (
    <header className="hidden md:block shrink-0 sticky top-0 z-30 bg-[var(--bg-secondary)]/85 backdrop-blur-xl border-b border-[var(--border-light)] px-4 lg:px-8 py-3 transition-all">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 lg:gap-3">
        
        {/* Brand */}
        <div
          onClick={() => onSelectTab?.('library')}
          className="flex items-center gap-3 cursor-pointer select-none group shrink-0"
        >
          <div className="w-10 h-10 rounded-xl bg-[var(--accent)] flex items-center justify-center shadow-lg shadow-[var(--accent)]/25 group-hover:scale-105 transition-all shrink-0">
            <Film className="w-5 h-5 text-[var(--accent-fg)]" />
          </div>
          <div className="flex items-center whitespace-nowrap">
            <span className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              BingeLog
            </span>
            <span className="hidden sm:inline-block ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border border-[var(--border-light)]">
              Tracker
            </span>
          </div>
        </div>

        {/* Primary View Switcher: Library vs Franchise Canvas */}
        {onSelectTab && (
          <div className="flex items-center p-1 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-light)] shrink-0">
            <button
              type="button"
              onClick={() => onSelectTab('library')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                currentTab === 'library'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Library</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('canvas')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                currentTab === 'canvas'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Franchise Canvas</span>
              <span className="sm:hidden">Canvas</span>
            </button>
          </div>
        )}

        {/* Global Search Bar trigger (App Directory Inset Style) */}
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex-1 min-w-0 max-w-md hidden sm:flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[var(--input-bg)] hover:bg-[var(--bg-hover)] border border-[var(--input-border)] hover:border-[var(--input-focus)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all text-xs group shadow-inner"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Search className="w-4 h-4 text-[var(--text-secondary)] group-hover:text-[var(--accent-text)] transition-colors shrink-0" />
            <span className="truncate">Search movies & TV shows to add...</span>
          </div>
          <kbd className="shrink-0 text-[11px] font-mono uppercase bg-[var(--bg-secondary)] text-[var(--text-secondary)] px-1.5 py-0.5 rounded border border-[var(--border-light)] shadow-xs">
            Ctrl+K
          </kbd>
        </button>

        {/* Action Buttons & Quick Stats */}
        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
          {/* Mobile search icon */}
          <button
            type="button"
            onClick={onOpenSearch}
            className="sm:hidden p-2 rounded-xl bg-[var(--card-bg)] border border-[var(--border-light)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-all"
            title="Search to add"
          >
            <Search className="w-4 h-4" />
          </button>

          {/* Add Custom / Manual Button */}
          <button
            type="button"
            onClick={onOpenManual}
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-semibold transition-all shadow-sm active:scale-95 whitespace-nowrap shrink-0"
            title="Add Custom Movie or TV Show"
          >
            <Plus className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
            <span className="hidden sm:inline">Add Custom</span>
          </button>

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
            <RefreshCw className={`w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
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
              <Tv className={`w-3.5 h-3.5 text-emerald-400 shrink-0 ${isSyncingStreaming ? 'animate-spin' : ''}`} />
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
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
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
                  <Cloud className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span className="hidden md:inline">Cloud Sync</span>
                </>
              )}
            </button>
          )}

          <ResponsiveWeatherPill onOpenSettings={onOpenTheme} />

          {/* Customize Theme & Colors Button (App Directory Palette Button) */}
          <button
            type="button"
            onClick={onOpenTheme}
            className="p-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] transition-all shadow-sm active:scale-95"
            title="Customize Theme & Colors"
          >
            <Palette className="w-4 h-4 text-[var(--accent-text)]" />
          </button>

          {/* Theme Appearance Mode Cycle Button */}
          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] transition-all shadow-sm active:scale-95"
            title={
              themeMode === 'dark'
                ? 'Switch to Light Mode'
                : themeMode === 'light'
                ? 'Switch to Responsive UI Mode'
                : 'Switch to Dark Mode'
            }
          >
            {themeMode === 'dark' ? (
              <Moon className="w-4 h-4 text-[var(--accent-text)]" />
            ) : themeMode === 'light' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <CloudSun className="w-4 h-4 text-[var(--accent-text)]" />
            )}
          </button>

          {/* Settings & Export Button */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="p-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] transition-all shadow-sm active:scale-95"
            title="Settings, API Key & Data Backup"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>

      </div>
    </header>
  );
}
