import React, { useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Globe,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { NavSection, WebsiteRecord } from '../../types/seo';

interface MyWebsitesViewProps {
  websites: WebsiteRecord[];
  scanningId: number | null;
  onRefresh: () => Promise<void>;
  onScanWebsite: (websiteId: number) => void;
  onSelectWebsite: (websiteId: number, navigateTo?: NavSection) => void;
}

export function MyWebsitesView({
  websites,
  scanningId,
  onRefresh,
  onScanWebsite,
  onSelectWebsite,
}: MyWebsitesViewProps) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [keywords, setKeywords] = useState('');
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!url.trim()) {
      setError('Website URL is required.');
      return;
    }

    setAdding(true);
    try {
      await apiRequest('/api/websites', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim() || undefined,
          url: url.trim(),
          targetKeywords: keywords
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean),
        }),
      });
      setName('');
      setUrl('');
      setKeywords('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register website.');
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: number) => {
    setError(null);
    setDeletingId(id);
    try {
      await apiRequest(`/api/websites/${id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete website.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Add Website Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Register Website Property
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
          Save domains to your workspace for recurring SEO, AEO, AIO, GEO, and E-E-A-T monitoring.
        </p>

        {error && (
          <div className="mb-4 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Website Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Corp"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Website URL
            </label>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Target Keywords
            </label>
            <input
              type="text"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="seo audit, ai search"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={adding}
              className="w-full py-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{adding ? 'Adding...' : 'Add Site'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Websites List */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Registered Websites ({websites.length})
          </h3>
        </div>

        {websites.length === 0 ? (
          <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
            <Globe className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No websites registered
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Add a website above or run an analysis directly from the Dashboard.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3 font-medium">Property</th>
                  <th className="py-2.5 px-2 font-medium text-right">Overall</th>
                  <th className="py-2.5 px-2 font-medium text-right">SEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">AEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">AIO</th>
                  <th className="py-2.5 px-2 font-medium text-right">GEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">E-E-A-T</th>
                  <th className="py-2.5 px-2 font-medium text-right">Pages</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {websites.map((site) => (
                  <tr key={site.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-3.5 pr-3">
                      <button
                        type="button"
                        onClick={() => onSelectWebsite(site.id, 'dashboard')}
                        className="font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 text-left block"
                      >
                        {site.name}
                      </button>
                      <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 mt-0.5">
                        <span className="truncate max-w-[200px]">{site.url}</span>
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${site.domain}`}
                          className="hover:text-blue-500"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400">
                      {site.lastScannedAt ? site.lastOverallScore : '—'}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono tabular-nums">
                      {site.lastScannedAt ? site.lastSeoScore : '—'}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono tabular-nums">
                      {site.lastScannedAt ? site.lastAeoScore : '—'}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono tabular-nums">
                      {site.lastScannedAt ? site.lastAioScore : '—'}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono tabular-nums">
                      {site.lastScannedAt ? site.lastGeoScore : '—'}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono tabular-nums">
                      {site.lastScannedAt ? site.lastEeatScore : '—'}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono tabular-nums">
                      {site.totalPagesFound}
                    </td>
                    <td className="py-3.5 pl-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={scanningId === site.id}
                          onClick={() => onScanWebsite(site.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors disabled:opacity-50 whitespace-nowrap"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${scanningId === site.id ? 'animate-spin' : ''}`}
                          />
                          <span>{scanningId === site.id ? 'Scanning' : 'Scan Now'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === site.id}
                          onClick={() => handleDelete(site.id)}
                          aria-label={`Delete ${site.name}`}
                          className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:border-red-300 dark:hover:border-red-800 transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
