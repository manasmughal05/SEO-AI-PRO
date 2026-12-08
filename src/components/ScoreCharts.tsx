import React from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardData } from '../types/seo';

interface ScoreChartsProps {
  data: DashboardData;
  onFocusAnalyze?: () => void;
}

const LINE_SERIES = [
  { key: 'overall', label: 'Overall', color: '#2563EB', width: 2 },
  { key: 'seo', label: 'SEO', color: '#0EA5E9', width: 1.5 },
  { key: 'aeo', label: 'AEO', color: '#10B981', width: 1.5 },
  { key: 'aio', label: 'AIO', color: '#8B5CF6', width: 1.5 },
  { key: 'geo', label: 'GEO', color: '#EC4899', width: 1.5 },
  { key: 'eeat', label: 'E-E-A-T', color: '#F59E0B', width: 1.5 },
] as const;

export function ScoreCharts({ data, onFocusAnalyze }: ScoreChartsProps) {
  const hasAudits = data.scoreHistory.length > 0;

  return (
    <section
      aria-label="Score Trend Line Graph"
      className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5 sm:p-6"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-5">
        <div>
          <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
            Score Progression Graph (Overall · SEO · AEO · AIO · GEO · E-E-A-T)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Fine-line score comparison across your website analyses ({data.scoreHistory.length}{' '}
            {data.scoreHistory.length === 1 ? 'record' : 'records'})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
          {LINE_SERIES.map((series) => (
            <span key={series.key} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                aria-hidden="true"
                className="inline-block w-3.5 h-[2px] rounded-full"
                style={{ backgroundColor: series.color }}
              />
              <span className="font-medium">{series.label}</span>
            </span>
          ))}
        </div>
      </div>

      {!hasAudits ? (
        <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-6">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No analyzed score history yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
            Enter a website URL at the top and click Analyze Website to generate your Overall Report,
            5-website scores, and thin-line trend graph.
          </p>
          {onFocusAnalyze && (
            <button
              type="button"
              onClick={onFocusAnalyze}
              className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            >
              Analyze a Website
            </button>
          )}
        </div>
      ) : (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.scoreHistory} margin={{ top: 10, right: 16, left: -16, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0F172A',
                  borderColor: '#1E293B',
                  borderRadius: '8px',
                  color: '#F8FAFC',
                  fontSize: '12px',
                }}
              />
              {LINE_SERIES.map((series) => (
                <Line
                  key={series.key}
                  type="monotone"
                  dataKey={series.key}
                  name={series.label}
                  stroke={series.color}
                  strokeWidth={series.width}
                  dot={{ r: 3, strokeWidth: 1.25, fill: series.color }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
