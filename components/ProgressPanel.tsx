'use client';

import React, { useState, useMemo } from 'react';
import { Flame, Check } from 'lucide-react';

export interface ProgressAttemptItem {
  id: string;
  createdAt: string;
  topic: string;
  durationSec: number;
  feedback: {
    overallScore: number;
    clarityScore: number;
    pauseAnalysis?: {
      pauseScore: number;
    };
    fillerWordsCount: number;
    structureScore: number;
    knowledgeScore: number;
  };
}

export interface StreakDayMarker {
  dateKey: string;
  label: string;
  completed: boolean;
  isToday: boolean;
}

export interface StreakStats {
  currentStreak: number;
  bestStreak: number;
  completedToday: boolean;
  last7Days: StreakDayMarker[];
}

type MetricKey = 'overall' | 'clarity' | 'pauses' | 'fillers' | 'structure' | 'accuracy';

interface MetricConfig {
  key: MetricKey;
  label: string;
  color: string;
  suffix: string;
  lowerIsBetter: boolean;
  getValue: (attempt: ProgressAttemptItem) => number | null;
}

const METRICS: MetricConfig[] = [
  {
    key: 'overall',
    label: 'Overall',
    color: '#58CC02',
    suffix: '',
    lowerIsBetter: false,
    getValue: (a) => a.feedback.overallScore,
  },
  {
    key: 'clarity',
    label: 'Clarity',
    color: '#1CB0F6',
    suffix: '%',
    lowerIsBetter: false,
    getValue: (a) => a.feedback.clarityScore,
  },
  {
    key: 'pauses',
    label: 'Pauses',
    color: '#FF9600',
    suffix: '%',
    lowerIsBetter: false,
    getValue: (a) =>
      typeof a.feedback.pauseAnalysis?.pauseScore === 'number'
        ? a.feedback.pauseAnalysis.pauseScore
        : null,
  },
  {
    key: 'fillers',
    label: 'Fillers',
    color: '#FF4B4B',
    suffix: '',
    lowerIsBetter: true,
    getValue: (a) => a.feedback.fillerWordsCount,
  },
  {
    key: 'structure',
    label: 'Structure',
    color: '#CE82FF',
    suffix: '%',
    lowerIsBetter: false,
    getValue: (a) => a.feedback.structureScore,
  },
  {
    key: 'accuracy',
    label: 'Accuracy',
    color: '#FFC800',
    suffix: '%',
    lowerIsBetter: false,
    getValue: (a) => a.feedback.knowledgeScore,
  },
];

function formatShortDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

interface ProgressPanelProps {
  history: ProgressAttemptItem[];
  streak: StreakStats;
  onSelectAttempt: (id: string) => void;
}

export function ProgressPanel({ history, streak, onSelectAttempt }: ProgressPanelProps) {
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>('overall');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const metric = METRICS.find((m) => m.key === selectedMetric) ?? METRICS[0];

  const series = useMemo(() => {
    const chronological = history.slice(0, 14).reverse();
    return chronological
      .map((attempt) => {
        const value = metric.getValue(attempt);
        if (value === null || !Number.isFinite(value)) return null;
        return { attempt, value };
      })
      .filter((item): item is { attempt: ProgressAttemptItem; value: number } => item !== null);
  }, [history, metric]);

  const stats = useMemo(() => {
    if (series.length === 0) return null;
    const values = series.map((p) => p.value);
    const latest = values[values.length - 1];
    const first = values[0];
    const avg = Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10;
    const best = metric.lowerIsBetter ? Math.min(...values) : Math.max(...values);
    const delta = series.length >= 2 ? latest - first : null;
    return { latest, avg, best, delta };
  }, [metric.lowerIsBetter, series]);

  const chart = useMemo(() => {
    const width = 560;
    const height = 140;
    const padLeft = 32;
    const padRight = 16;
    const padTop = 14;
    const padBottom = 18;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    const values = series.map((p) => p.value);
    const minY = 0;
    const maxY = metric.lowerIsBetter
      ? Math.max(4, Math.ceil(Math.max(...values, 1) * 1.25))
      : 100;
    const midY = Math.round((minY + maxY) / 2);

    const points = series.map((item, idx) => {
      const x =
        series.length === 1
          ? padLeft + innerW / 2
          : padLeft + (idx / (series.length - 1)) * innerW;
      const clamped = Math.max(minY, Math.min(maxY, item.value));
      const ratio = (clamped - minY) / Math.max(1, maxY - minY);
      const y = padTop + (1 - ratio) * innerH;
      return { ...item, x, y, idx };
    });

    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      points.length >= 2
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`
        : '';

    const ticks = [
      { value: maxY, y: padTop },
      { value: midY, y: padTop + innerH / 2 },
      { value: minY, y: padTop + innerH },
    ];

    return { width, height, padLeft, padRight, ticks, points, linePath, areaPath };
  }, [metric.lowerIsBetter, series]);

  const activePoint =
    hoveredIdx !== null && chart.points[hoveredIdx]
      ? chart.points[hoveredIdx]
      : chart.points[chart.points.length - 1] ?? null;

  const isDeltaPositive =
    stats?.delta !== null &&
    stats?.delta !== undefined &&
    stats.delta !== 0 &&
    (metric.lowerIsBetter ? stats.delta < 0 : stats.delta > 0);

  return (
    <section
      id="progress"
      className="rounded-3xl border-2 border-duo-border bg-duo-surface p-5 sm:p-6 space-y-5 scroll-mt-24"
    >
      {/* Header + 7-Day Streak Checkmarks */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b-2 border-duo-border">
        <div className="space-y-0.5">
          <h2 className="font-display text-xl font-extrabold text-duo-ink">Your Progress</h2>
          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-duo-soft">
            <span className="inline-flex items-center gap-1 text-duo-orange tabular-nums">
              <Flame
                className={`w-4 h-4 ${
                  streak.currentStreak > 0 ? 'fill-duo-orange text-duo-orange' : 'text-duo-muted'
                }`}
              />
              {streak.currentStreak} day streak
            </span>
            {streak.bestStreak > 0 && (
              <>
                <span aria-hidden="true" className="text-duo-border-strong">·</span>
                <span className="tabular-nums">Best {streak.bestStreak}d</span>
              </>
            )}
          </div>
        </div>

        {streak.last7Days.length > 0 && (
          <div className="flex items-center gap-2" aria-label="Last 7 days streak">
            {streak.last7Days.map((day) => (
              <div
                key={day.dateKey}
                title={`${day.dateKey}${day.completed ? ' — Completed' : ''}`}
                className="flex flex-col items-center gap-1"
              >
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center border-2 transition-colors ${
                    day.completed
                      ? 'bg-duo-orange border-duo-orange-dark text-[#1C1200]'
                      : day.isToday
                      ? 'border-dashed border-duo-orange bg-duo-orange-tint text-duo-orange'
                      : 'border-duo-border bg-duo-elevated text-transparent'
                  }`}
                >
                  {day.completed && <Check className="w-3.5 h-3.5" strokeWidth={3.2} />}
                </span>
                <span
                  className={`text-[11px] font-extrabold ${
                    day.isToday ? 'text-duo-orange' : 'text-duo-muted'
                  }`}
                >
                  {day.label}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Chunky Metric Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {METRICS.map((m) => {
          const active = m.key === selectedMetric;
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => {
                setSelectedMetric(m.key);
                setHoveredIdx(null);
              }}
              className={`duo-btn px-3 py-1.5 rounded-xl text-xs font-extrabold uppercase tracking-wide whitespace-nowrap shrink-0 ${
                active ? 'duo-card-selected text-duo-blue' : 'duo-btn-white text-duo-soft'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: m.color }}
                  aria-hidden="true"
                />
                {m.label}
              </span>
            </button>
          );
        })}
        {metric.lowerIsBetter && (
          <span className="text-xs font-bold text-duo-muted ml-auto">Lower is better</span>
        )}
      </div>

      {/* Rounded Stat Tiles */}
      {stats ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-2xl border-2 border-duo-border bg-duo-elevated px-4 py-3">
            <span className="block text-[11px] font-extrabold uppercase tracking-wide text-duo-muted">
              Latest
            </span>
            <span className="text-2xl font-black text-duo-ink tabular-nums">
              {stats.latest}
              {metric.suffix}
            </span>
          </div>
          <div className="rounded-2xl border-2 border-duo-border bg-duo-elevated px-4 py-3">
            <span className="block text-[11px] font-extrabold uppercase tracking-wide text-duo-muted">
              Average
            </span>
            <span className="text-2xl font-black text-duo-soft tabular-nums">
              {stats.avg}
              {metric.suffix}
            </span>
          </div>
          <div className="rounded-2xl border-2 border-duo-border bg-duo-elevated px-4 py-3">
            <span className="block text-[11px] font-extrabold uppercase tracking-wide text-duo-muted">
              {metric.lowerIsBetter ? 'Lowest' : 'Best'}
            </span>
            <span
              className="text-2xl font-black tabular-nums"
              style={{ color: metric.color }}
            >
              {stats.best}
              {metric.suffix}
            </span>
          </div>
          <div className="rounded-2xl border-2 border-duo-border bg-duo-elevated px-4 py-3">
            <span className="block text-[11px] font-extrabold uppercase tracking-wide text-duo-muted">
              Change
            </span>
            {stats.delta === null ? (
              <span className="text-2xl font-black text-duo-muted">—</span>
            ) : (
              <span
                className={`text-2xl font-black tabular-nums ${
                  stats.delta === 0
                    ? 'text-duo-soft'
                    : isDeltaPositive
                    ? 'text-duo-green'
                    : 'text-duo-red'
                }`}
              >
                {stats.delta > 0 ? `+${stats.delta}` : stats.delta}
                {metric.suffix}
              </span>
            )}
          </div>
        </div>
      ) : (
        <p className="text-sm font-bold text-duo-muted py-3">
          No {metric.label.toLowerCase()} scores yet. Complete a speaking take to see your chart!
        </p>
      )}

      {/* Smooth Dark Graph */}
      {series.length > 0 && (
        <div className="space-y-2.5">
          <div className="rounded-2xl border-2 border-duo-border bg-duo-bg p-3">
            <svg
              viewBox={`0 0 ${chart.width} ${chart.height}`}
              className="w-full h-auto block"
              role="img"
              aria-label={`${metric.label} trend across recent takes`}
            >
              <defs>
                <linearGradient id={`duo-grad-${metric.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={metric.color} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={metric.color} stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {chart.ticks.map((tick) => (
                <g key={tick.value}>
                  <line
                    x1={chart.padLeft}
                    y1={tick.y}
                    x2={chart.width - chart.padRight}
                    y2={tick.y}
                    stroke="#37464F"
                    strokeDasharray="4 4"
                    strokeWidth="1.5"
                  />
                  <text
                    x={chart.padLeft - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    fill="#7E949F"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="var(--font-mono), monospace"
                  >
                    {tick.value}
                  </text>
                </g>
              ))}

              {chart.areaPath && (
                <path d={chart.areaPath} fill={`url(#duo-grad-${metric.key})`} />
              )}

              {chart.points.length >= 2 && (
                <path
                  d={chart.linePath}
                  fill="none"
                  stroke={metric.color}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {chart.points.map((pt) => {
                const isActive = activePoint?.idx === pt.idx;
                return (
                  <g
                    key={pt.attempt.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(pt.idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onClick={() => onSelectAttempt(pt.attempt.id)}
                  >
                    <circle cx={pt.x} cy={pt.y} r="13" fill="transparent" />
                    {isActive && (
                      <circle cx={pt.x} cy={pt.y} r="9" fill={metric.color} fillOpacity="0.24" />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? '6' : '4.5'}
                      fill={isActive ? '#131F24' : metric.color}
                      stroke={metric.color}
                      strokeWidth="3"
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="flex items-center justify-between gap-3 text-xs font-bold min-h-[18px]">
            {series.length < 2 ? (
              <span className="text-duo-muted">
                Complete one more take to draw your {metric.label.toLowerCase()} trendline!
              </span>
            ) : activePoint ? (
              <>
                <span className="text-duo-soft truncate min-w-0">
                  <span className="font-mono font-extrabold text-duo-ink mr-1.5 tabular-nums">
                    {activePoint.value}
                    {metric.suffix}
                  </span>
                  {activePoint.attempt.topic}
                </span>
                <span className="font-mono text-[11px] text-duo-muted flex-shrink-0">
                  {formatShortDate(activePoint.attempt.createdAt)}
                </span>
              </>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
