'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Mic,
  Square,
  AlertCircle,
  Play,
  Pause,
  RotateCcw,
  Copy,
  Check,
  Trash2,
  TrendingUp,
  TrendingDown,
  X,
  ArrowUpRight,
  RefreshCw,
  Shuffle,
  Plus,
  Flame,
  Zap,
  Target,
  Volume2,
  VolumeX,
  Timer,
  BookOpen,
  BarChart3,
  Clock,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { ProgressPanel, type StreakStats } from '@/components/ProgressPanel';
import { CoachMascot, type MascotMood } from '@/components/CoachMascot';
import { playTap, playTick, playRecordStart, playRecordStop, playSuccess } from '@/lib/sounds';

interface PauseMoment {
  moment: string;
  type: 'necessary' | 'unnecessary';
  note: string;
}

interface PauseAnalysis {
  pauseScore: number;
  totalPauses: number;
  strategicPauses: number;
  awkwardPauses: number;
  verdict: string;
  notablePauses: PauseMoment[];
}

interface CoachingFeedback {
  transcript: string;
  summary?: string;
  overallScore: number;
  clarityScore: number;
  pauseAnalysis?: PauseAnalysis;
  fillerWordsCount: number;
  fillerWordsDetected: string[];
  structureScore: number;
  knowledgeScore: number;
  strengths: string[];
  improvements: string[];
  actionableTips: string[];
  exampleOpening?: string;
}

interface PracticeAttempt {
  id: string;
  createdAt: string;
  topic: string;
  durationSec: number;
  feedback: CoachingFeedback;
  isDaily?: boolean;
  topicDateKey?: string;
}

interface TopicSource {
  url: string;
  title?: string;
}

interface TopicPrompt {
  id: string;
  title: string;
  description: string;
  domain: string;
  targetSec: number;
  dateKey: string;
  isDaily?: boolean;
  whyNow?: string;
  sources?: TopicSource[];
}

const TOPIC_DOMAINS = ['All', 'Tech', 'Science', 'Business', 'Society', 'World', 'Ideas'] as const;
type TopicDomain = (typeof TOPIC_DOMAINS)[number];

const DAILY_TOPIC_STORAGE_KEY = 'ai-speaker-coach:daily-topic:v1';
const DAILY_COMPLETIONS_STORAGE_KEY = 'ai-speaker-coach:daily-completions:v1';
const DISCOVERED_TOPICS_STORAGE_KEY = 'ai-speaker-coach:discovered-topics:v1';
const HISTORY_STORAGE_KEY = 'ai-speaker-coach:history:v1';
const SOUND_PREF_STORAGE_KEY = 'ai-speaker-coach:sound-enabled:v1';
const MAX_DISCOVERED_STORAGE = 120;
const MAX_RECORD_SECONDS = 120;
const MIN_RECORD_SECONDS = 2;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MIN_AUDIO_BYTES = 1024;
const MAX_TOPIC_LENGTH = 300;
const MAX_HISTORY_ITEMS = 40;
const WAVE_BAR_COUNT = 22;
const PLAYBACK_RATES = [1, 1.25, 1.5] as const;
const DAILY_XP_GOAL = 50;

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

function getXpForAttempt(attempt: PracticeAttempt): number {
  const base = 15 + Math.round(attempt.feedback.overallScore / 10);
  return attempt.isDaily ? base + 15 : base;
}

function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatShortDateLabel(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(dt.getTime())) return dateKey;
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateKey(dt);
}

function computeStreakStats(completedDates: string[], todayKey: string): StreakStats {
  const uniqueSet = new Set(completedDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  if (!todayKey) {
    return { currentStreak: 0, bestStreak: 0, completedToday: false, last7Days: [] };
  }

  const completedToday = uniqueSet.has(todayKey);
  let currentStreak = 0;
  let cursor = completedToday ? todayKey : shiftDateKey(todayKey, -1);
  while (uniqueSet.has(cursor)) {
    currentStreak += 1;
    cursor = shiftDateKey(cursor, -1);
  }

  const sorted = Array.from(uniqueSet).sort();
  let bestStreak = 0;
  let run = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] === shiftDateKey(sorted[i - 1], 1)) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
  }

  const last7Days = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const key = shiftDateKey(todayKey, offset);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
    const dt = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      : new Date();
    const label = dt.toLocaleDateString(undefined, { weekday: 'narrow' });
    last7Days.push({
      dateKey: key,
      label,
      completed: uniqueSet.has(key),
      isToday: key === todayKey,
    });
  }

  return { currentStreak, bestStreak, completedToday, last7Days };
}

function getSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  return PREFERRED_MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

function getExtensionFromMimeType(mimeType: string): string {
  const base = mimeType.split(';')[0].trim().toLowerCase();
  if (base.includes('mp4') || base.includes('m4a')) return 'mp4';
  if (base.includes('ogg')) return 'ogg';
  if (base.includes('wav')) return 'wav';
  if (base.includes('mpeg') || base.includes('mp3')) return 'mp3';
  if (base.includes('aac')) return 'aac';
  if (base.includes('flac')) return 'flac';
  return 'webm';
}

function formatTime(secs: number): string {
  const safe = Number.isFinite(secs) && secs >= 0 ? Math.floor(secs) : 0;
  const mins = Math.floor(safe / 60);
  const remaining = safe % 60;
  return `${mins < 10 ? '0' : ''}${mins}:${remaining < 10 ? '0' : ''}${remaining}`;
}

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function parseTimestampSec(label: string): number | null {
  const match = /(\d{1,2}):(\d{2})/.exec(label);
  if (!match) return null;
  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) return null;
  return mins * 60 + secs;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanFillerTerm(raw: string): string {
  return raw
    .replace(/\(\s*[×x]\s*\d+\s*\)/gi, '')
    .replace(/^["'“”]|["'“”]$/g, '')
    .trim();
}

function renderHighlightedTranscript(
  transcript: string,
  fillers: string[],
  activeTerm: string | null
): React.ReactNode {
  const terms = Array.from(
    new Set((fillers || []).map(cleanFillerTerm).filter((term) => term.length >= 2))
  ).sort((a, b) => b.length - a.length);

  if (terms.length === 0) return transcript;
  const pattern = new RegExp(`\\b(${terms.map(escapeRegex).join('|')})\\b`, 'gi');
  const parts = transcript.split(pattern);
  const lowerSet = new Set(terms.map((t) => t.toLowerCase()));
  const activeLower = activeTerm ? activeTerm.toLowerCase() : null;

  return parts.map((part, i) => {
    const partLower = part.toLowerCase();
    if (lowerSet.has(partLower)) {
      const isFocused = activeLower === partLower;
      const isDimmed = activeLower !== null && !isFocused;
      return (
        <mark
          key={i}
          className={`px-1.5 py-0.5 rounded-lg font-extrabold transition-all ${
            isFocused
              ? 'bg-duo-red text-white ring-2 ring-duo-red/40'
              : isDimmed
              ? 'bg-duo-orange-tint/60 text-duo-muted'
              : 'bg-duo-orange-tint text-duo-orange border border-duo-orange/40'
          }`}
        >
          {part}
        </mark>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function getScoreTone(score: number) {
  if (score >= 80) {
    return {
      label: 'Awesome job!',
      sublabel: 'Super clear, confident, and easy to follow.',
      bannerBg: 'bg-duo-green-tint border-duo-green',
      text: 'text-duo-green',
      stroke: '#58CC02',
      bar: '#58CC02',
    };
  }
  if (score >= 60) {
    return {
      label: 'Great effort!',
      sublabel: 'Your idea landed cleanly — one small tweak makes it shine.',
      bannerBg: 'bg-duo-blue-tint border-duo-blue',
      text: 'text-duo-blue',
      stroke: '#1CB0F6',
      bar: '#1CB0F6',
    };
  }
  return {
    label: 'Keep going!',
    sublabel: 'Awesome warm-up — try one more take and feel the jump!',
    bannerBg: 'bg-duo-orange-tint border-duo-orange',
    text: 'text-duo-orange',
    stroke: '#FF9600',
    bar: '#FF9600',
  };
}

const CONFETTI_PIECES = [
  { tx: '-60px', ty: '-72px', rot: '-210deg', color: '#58CC02', w: '9px', h: '6px', delay: '0s' },
  { tx: '-36px', ty: '-82px', rot: '180deg', color: '#FFC800', w: '7px', h: '7px', delay: '0.04s' },
  { tx: '-14px', ty: '-88px', rot: '-140deg', color: '#1CB0F6', w: '8px', h: '5px', delay: '0.02s' },
  { tx: '12px', ty: '-90px', rot: '220deg', color: '#FF9600', w: '7px', h: '7px', delay: '0.05s' },
  { tx: '38px', ty: '-78px', rot: '-190deg', color: '#CE82FF', w: '9px', h: '5px', delay: '0.03s' },
  { tx: '60px', ty: '-64px', rot: '240deg', color: '#FF4B4B', w: '7px', h: '7px', delay: '0.06s' },
  { tx: '-70px', ty: '-32px', rot: '150deg', color: '#1CB0F6', w: '8px', h: '5px', delay: '0.07s' },
  { tx: '68px', ty: '-28px', rot: '-170deg', color: '#58CC02', w: '8px', h: '5px', delay: '0.08s' },
];

function ConfettiBurst({ triggerKey }: { triggerKey: number }) {
  if (triggerKey <= 0) return null;
  return (
    <div
      key={triggerKey}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible z-20"
    >
      {CONFETTI_PIECES.map((piece, idx) => (
        <span
          key={idx}
          className="absolute rounded animate-confetti"
          style={
            {
              width: piece.w,
              height: piece.h,
              backgroundColor: piece.color,
              animationDelay: piece.delay,
              '--tx': piece.tx,
              '--ty': piece.ty,
              '--rot': piece.rot,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

function ScoreRing({ score, celebrateKey = 0 }: { score: number; celebrateKey?: number }) {
  const size = 92;
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;
  const tone = getScoreTone(clamped);

  return (
    <div className="relative flex-shrink-0 w-[92px] h-[92px] flex items-center justify-center">
      <ConfettiBurst triggerKey={celebrateKey} />
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="#1A2B32"
          stroke="#37464F"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={tone.stroke}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 0.75s cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-black text-duo-ink leading-none tabular-nums">
          {clamped}
        </span>
        <span className="text-[10px] font-extrabold uppercase text-duo-muted mt-0.5">pts</span>
      </div>
    </div>
  );
}

export default function SpeakingCoachPage() {
  const [dailyTopic, setDailyTopic] = useState<TopicPrompt | null>(null);
  const [dailyLoading, setDailyLoading] = useState(true);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [discoveredTopics, setDiscoveredTopics] = useState<TopicPrompt[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [selectedDomain, setSelectedDomain] = useState<TopicDomain>('All');
  const [activeTopic, setActiveTopic] = useState<TopicPrompt | null>(null);
  const [todayKey, setTodayKey] = useState<string>('');
  const [customTopic, setCustomTopic] = useState('');
  const [useCountdown, setUseCountdown] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [celebrateKey, setCelebrateKey] = useState(0);
  const [isPersonalBest, setIsPersonalBest] = useState(false);
  const [lastEarnedXp, setLastEarnedXp] = useState<number | null>(null);
  const [selectedFillerTerm, setSelectedFillerTerm] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordDuration, setRecordDuration] = useState(0);
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [analyzedAudioUrl, setAnalyzedAudioUrl] = useState<string | null>(null);
  const [audioLevels, setAudioLevels] = useState<number[]>(() => Array(WAVE_BAR_COUNT).fill(14));
  const [analyzing, setAnalyzing] = useState(false);
  const [feedback, setFeedback] = useState<CoachingFeedback | null>(null);
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [activeAttemptTopic, setActiveAttemptTopic] = useState<string | null>(null);
  const [history, setHistory] = useState<PracticeAttempt[]>([]);
  const [completedDailyDates, setCompletedDailyDates] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [copiedOpening, setCopiedOpening] = useState(false);
  const [activeNav, setActiveNav] = useState<'practice' | 'progress' | 'history'>('practice');

  // Audio player state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackDuration, setPlaybackDuration] = useState(0);
  const [playbackRateIdx, setPlaybackRateIdx] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const isStartingRef = useRef(false);
  const isMountedRef = useRef(true);
  const latestRecordDurationRef = useRef(0);
  const critiqueStageRef = useRef<HTMLDivElement | null>(null);
  const dailyFetchInFlightRef = useRef(false);
  const discoveredRef = useRef<TopicPrompt[]>([]);
  const historyRef = useRef<PracticeAttempt[]>([]);

  const isCustom = customTopic.trim().length > 0;
  const currentTopic = isCustom ? null : activeTopic ?? dailyTopic;
  const currentTopicDisplay = isCustom ? customTopic.trim() : currentTopic?.title ?? '';
  const currentTopicDescription = isCustom ? '' : currentTopic?.description ?? '';
  const currentTargetSec = isCustom ? 60 : currentTopic?.targetSec ?? 60;

  useEffect(() => {
    discoveredRef.current = discoveredTopics;
  }, [discoveredTopics]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  const persistHistory = useCallback((next: PracticeAttempt[]) => {
    setHistory(next);
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const recordDailyCompletion = useCallback((dateKey: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
    setCompletedDailyDates((prev) => {
      if (prev.includes(dateKey)) return prev;
      const next = [...prev, dateKey].sort().slice(-365);
      try {
        window.localStorage.setItem(DAILY_COMPLETIONS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const persistDiscovered = useCallback((next: TopicPrompt[]) => {
    const trimmed = next.slice(0, MAX_DISCOVERED_STORAGE);
    setDiscoveredTopics(trimmed);
    try {
      window.localStorage.setItem(DISCOVERED_TOPICS_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const saveDailyToStorage = useCallback((dateKey: string, topic: TopicPrompt) => {
    try {
      window.localStorage.setItem(DAILY_TOPIC_STORAGE_KEY, JSON.stringify({ dateKey, topic }));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const fetchDailyTopic = useCallback(
    async (dateKey: string, force = false, excludeTitles: string[] = []) => {
      if (dailyFetchInFlightRef.current) return;
      dailyFetchInFlightRef.current = true;
      setDailyLoading(true);
      setDailyError(null);

      try {
        const res = await fetch('/api/topics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'daily', date: dateKey, force, excludeTitles }),
        });

        const data = (await res.json().catch(() => null)) as
          | { topic?: TopicPrompt; error?: string }
          | null;

        if (!res.ok || !data?.topic) {
          throw new Error(data?.error || `Could not load today's topic (HTTP ${res.status}).`);
        }

        if (!isMountedRef.current) return;
        const fresh = data.topic;
        setDailyTopic(fresh);
        setActiveTopic((prev) => {
          if (!prev || prev.isDaily || force) return fresh;
          return prev;
        });
        saveDailyToStorage(dateKey, fresh);
      } catch (err) {
        if (!isMountedRef.current) return;
        setDailyError(err instanceof Error ? err.message : 'Unable to find today’s topic.');
      } finally {
        dailyFetchInFlightRef.current = false;
        if (isMountedRef.current) setDailyLoading(false);
      }
    },
    [saveDailyToStorage]
  );

  const discoverTopics = useCallback(
    async (count: number, selectFirst: boolean) => {
      if (discoverLoading) return;
      setDiscoverLoading(true);
      setDiscoverError(null);
      playTap(soundEnabled);

      const excludeSet = new Set<string>();
      if (dailyTopic?.title) excludeSet.add(dailyTopic.title);
      for (const item of discoveredRef.current) excludeSet.add(item.title);
      for (const attempt of historyRef.current) excludeSet.add(attempt.topic);

      try {
        const res = await fetch('/api/topics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'discover',
            date: getLocalDateKey(),
            domain: selectedDomain,
            count,
            excludeTitles: Array.from(excludeSet).slice(0, 50),
          }),
        });

        const data = (await res.json().catch(() => null)) as
          | { topics?: TopicPrompt[]; error?: string }
          | null;

        if (!res.ok || !data?.topics?.length) {
          throw new Error(data?.error || `Unable to discover new topics (HTTP ${res.status}).`);
        }

        if (!isMountedRef.current) return;
        const existingTitles = new Set(discoveredRef.current.map((t) => t.title.toLowerCase()));
        const uniqueNew = data.topics.filter((t) => !existingTitles.has(t.title.toLowerCase()));
        persistDiscovered([...uniqueNew, ...discoveredRef.current]);

        if (selectFirst && data.topics[0]) {
          setCustomTopic('');
          setActiveTopic(data.topics[0]);
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        setDiscoverError(err instanceof Error ? err.message : 'Unable to discover new topics.');
      } finally {
        if (isMountedRef.current) setDiscoverLoading(false);
      }
    },
    [dailyTopic, discoverLoading, persistDiscovered, selectedDomain, soundEnabled]
  );

  const removeDiscoveredTopic = useCallback(
    (id: string) => {
      const next = discoveredRef.current.filter((item) => item.id !== id);
      persistDiscovered(next);
      setActiveTopic((prev) => (prev?.id === id ? dailyTopic : prev));
    },
    [dailyTopic, persistDiscovered]
  );

  const clearDiscoveredTopics = useCallback(() => {
    persistDiscovered([]);
    setActiveTopic((prev) => (prev && !prev.isDaily ? dailyTopic : prev));
  }, [dailyTopic, persistDiscovered]);

  useEffect(() => {
    const initialDateKey = getLocalDateKey();
    setTodayKey(initialDateKey);

    try {
      const rawHistory = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      if (rawHistory) {
        const parsed = JSON.parse(rawHistory) as unknown;
        if (Array.isArray(parsed)) setHistory(parsed.slice(0, MAX_HISTORY_ITEMS) as PracticeAttempt[]);
      }
    } catch {
      // Ignore.
    }

    try {
      const rawCompletions = window.localStorage.getItem(DAILY_COMPLETIONS_STORAGE_KEY);
      if (rawCompletions) {
        const parsed = JSON.parse(rawCompletions) as unknown;
        if (Array.isArray(parsed)) {
          setCompletedDailyDates(
            parsed.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
          );
        }
      }
    } catch {
      // Ignore.
    }

    try {
      const rawDiscovered = window.localStorage.getItem(DISCOVERED_TOPICS_STORAGE_KEY);
      if (rawDiscovered) {
        const parsed = JSON.parse(rawDiscovered) as unknown;
        if (Array.isArray(parsed)) {
          setDiscoveredTopics(parsed.slice(0, MAX_DISCOVERED_STORAGE) as TopicPrompt[]);
        }
      }
    } catch {
      // Ignore.
    }

    try {
      const rawSound = window.localStorage.getItem(SOUND_PREF_STORAGE_KEY);
      if (rawSound === 'false') setSoundEnabled(false);
    } catch {
      // Ignore.
    }

    let cachedDailyForToday: TopicPrompt | null = null;
    try {
      const rawDaily = window.localStorage.getItem(DAILY_TOPIC_STORAGE_KEY);
      if (rawDaily) {
        const parsed = JSON.parse(rawDaily) as { dateKey?: string; topic?: TopicPrompt } | null;
        if (parsed?.dateKey === initialDateKey && parsed.topic?.title && parsed.topic?.description) {
          cachedDailyForToday = parsed.topic;
        }
      }
    } catch {
      // Ignore.
    }

    if (cachedDailyForToday) {
      setDailyTopic(cachedDailyForToday);
      setActiveTopic(cachedDailyForToday);
      setDailyLoading(false);
    } else {
      fetchDailyTopic(initialDateKey, false);
    }
  }, [fetchDailyTopic]);

  useEffect(() => {
    const checkDateRollover = () => {
      if (document.visibilityState !== 'visible' || !todayKey) return;
      const nowKey = getLocalDateKey();
      if (nowKey !== todayKey) {
        setTodayKey(nowKey);
        fetchDailyTopic(nowKey, false, dailyTopic ? [dailyTopic.title] : []);
      }
    };

    document.addEventListener('visibilitychange', checkDateRollover);
    window.addEventListener('focus', checkDateRollover);
    return () => {
      document.removeEventListener('visibilitychange', checkDateRollover);
      window.removeEventListener('focus', checkDateRollover);
    };
  }, [dailyTopic, fetchDailyTopic, todayKey]);

  const stopAudioMonitoring = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    analyserRef.current = null;
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (isMountedRef.current) {
      setAudioLevels(Array(WAVE_BAR_COUNT).fill(14));
    }
  }, []);

  const revokeCurrentAudioUrl = useCallback(() => {
    if (audioElRef.current) audioElRef.current.pause();
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (isMountedRef.current) {
      setIsPlaying(false);
      setCurrentTime(0);
      setPlaybackDuration(0);
      setAnalyzedAudioUrl(null);
    }
  }, []);

  const stopStreamTracks = useCallback(() => {
    stopAudioMonitoring();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, [stopAudioMonitoring]);

  const cancelCountdown = useCallback(() => {
    if (countdownTimerRef.current) {
      clearTimeout(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(null);
  }, []);

  const stopRecording = useCallback(() => {
    cancelCountdown();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      playRecordStop(soundEnabled);
    }
    setIsRecording(false);
    stopStreamTracks();
  }, [cancelCountdown, soundEnabled, stopStreamTracks]);

  const discardRecording = useCallback(() => {
    cancelCountdown();
    revokeCurrentAudioUrl();
    setAudioUrl(null);
    setAudioBlob(null);
    setRecordDuration(0);
    setRecordedDuration(0);
    setLimitReached(false);
    setErrorMsg(null);
    latestRecordDurationRef.current = 0;
  }, [cancelCountdown, revokeCurrentAudioUrl]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      if (countdownTimerRef.current) clearTimeout(countdownTimerRef.current);
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // Ignore.
          }
        }
        mediaRecorderRef.current = null;
      }
      stopStreamTracks();
      revokeCurrentAudioUrl();
    };
  }, [stopStreamTracks, revokeCurrentAudioUrl]);

  useEffect(() => {
    if (isRecording) {
      timerRef.current = setInterval(() => {
        setRecordDuration((prev) => {
          const next = prev >= MAX_RECORD_SECONDS ? MAX_RECORD_SECONDS : prev + 1;
          latestRecordDurationRef.current = next;
          return next;
        });
      }, 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isRecording]);

  useEffect(() => {
    if (isRecording && recordDuration >= MAX_RECORD_SECONDS) {
      setLimitReached(true);
      stopRecording();
    }
  }, [isRecording, recordDuration, stopRecording]);

  const startAudioMonitoring = (stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.68;
      source.connect(analyser);

      audioContextRef.current = ctx;
      analyserRef.current = analyser;

      const data = new Uint8Array(analyser.frequencyBinCount);
      const half = Math.floor(WAVE_BAR_COUNT / 2);

      const tick = () => {
        if (!analyserRef.current || !isMountedRef.current) return;
        analyserRef.current.getByteFrequencyData(data);

        const rawHalf: number[] = [];
        const step = Math.max(1, Math.floor((data.length * 0.65) / half));
        for (let i = 0; i < half; i++) {
          let sum = 0;
          for (let j = 0; j < step; j++) {
            sum += data[Math.min(data.length - 1, i * step + j)] || 0;
          }
          const avg = sum / step;
          rawHalf.push(Math.max(14, Math.min(100, Math.round((avg / 180) * 100))));
        }

        setAudioLevels([...rawHalf.slice().reverse(), ...rawHalf]);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Visualizer optional.
    }
  };

  const beginMediaRecording = useCallback(async () => {
    if (analyzing || isStartingRef.current || isRecording) return;

    if (
      typeof window === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg('Audio recording is not supported in this browser. Try Chrome, Edge, Firefox, or Safari.');
      return;
    }

    isStartingRef.current = true;
    setErrorMsg(null);
    setLimitReached(false);
    revokeCurrentAudioUrl();
    setAudioUrl(null);
    setAudioBlob(null);
    setRecordDuration(0);
    setRecordedDuration(0);
    latestRecordDurationRef.current = 0;
    audioChunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isMountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;

      const preferredMimeType = getSupportedMimeType();
      const recorder = preferredMimeType
        ? new MediaRecorder(stream, { mimeType: preferredMimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        if (!isMountedRef.current) return;
        setErrorMsg('Recording error occurred. Please try again.');
        setIsRecording(false);
        stopStreamTracks();
      };

      recorder.onstop = () => {
        stopStreamTracks();
        if (!isMountedRef.current) return;

        const fallbackType = preferredMimeType || 'audio/webm';
        const mimeType = recorder.mimeType || fallbackType;
        const blob = new Blob(audioChunksRef.current, { type: mimeType });

        if (blob.size < MIN_AUDIO_BYTES) {
          setErrorMsg('That take was too short! Try speaking for at least 2 seconds.');
          return;
        }
        if (blob.size > MAX_AUDIO_BYTES) {
          setErrorMsg('Recording exceeded the 4 MB upload limit. Please try a shorter take.');
          return;
        }

        revokeCurrentAudioUrl();
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        setAudioBlob(blob);
        setAudioUrl(url);
        const capturedDuration = latestRecordDurationRef.current;
        setRecordedDuration(capturedDuration);
        setPlaybackDuration(capturedDuration);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      playRecordStart(soundEnabled);
      startAudioMonitoring(stream);
    } catch (err) {
      console.error(err);
      stopStreamTracks();
      if (isMountedRef.current) {
        setErrorMsg('Microphone access was blocked. Allow mic permission in your browser and retry.');
      }
    } finally {
      isStartingRef.current = false;
    }
  }, [analyzing, isRecording, revokeCurrentAudioUrl, soundEnabled, stopStreamTracks]);

  const startRecording = useCallback(() => {
    if (analyzing || isRecording || countdown !== null || !currentTopicDisplay) return;
    setActiveNav('practice');
    document.getElementById('practice')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (!useCountdown) {
      void beginMediaRecording();
      return;
    }

    setErrorMsg(null);
    setCountdown(3);
    playTick(soundEnabled, 3);
    const step = (remaining: number) => {
      countdownTimerRef.current = setTimeout(() => {
        if (!isMountedRef.current) return;
        if (remaining <= 1) {
          setCountdown(null);
          void beginMediaRecording();
        } else {
          const next = remaining - 1;
          setCountdown(next);
          playTick(soundEnabled, next);
          step(next);
        }
      }, 850);
    };
    step(3);
  }, [analyzing, beginMediaRecording, countdown, currentTopicDisplay, isRecording, soundEnabled, useCountdown]);

  const togglePlay = useCallback(() => {
    const el = audioElRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SOUND_PREF_STORAGE_KEY, String(next));
      } catch {
        // Ignore.
      }
      if (next) playTap(true);
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;

      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (tag === 'button' || tag === 'a') return;
        e.preventDefault();
        if (isRecording) stopRecording();
        else if (countdown !== null) cancelCountdown();
        else if (!analyzing && currentTopicDisplay) startRecording();
      } else if (e.key.toLowerCase() === 'p' && !e.metaKey && !e.ctrlKey && audioUrl && !isRecording) {
        e.preventDefault();
        togglePlay();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [analyzing, audioUrl, cancelCountdown, countdown, currentTopicDisplay, isRecording, startRecording, stopRecording, togglePlay]);

  const handleAnalyze = async () => {
    if (!audioBlob || analyzing) return;

    if (recordedDuration < MIN_RECORD_SECONDS || audioBlob.size < MIN_AUDIO_BYTES) {
      setErrorMsg('Record at least 2 seconds before checking your delivery.');
      return;
    }
    if (audioBlob.size > MAX_AUDIO_BYTES) {
      setErrorMsg('Recording exceeds the 4 MB upload limit. Please try a shorter take.');
      return;
    }

    if (audioElRef.current) {
      audioElRef.current.pause();
      setIsPlaying(false);
    }

    setAnalyzing(true);
    setErrorMsg(null);
    const submittedTopic = currentTopicDisplay.slice(0, MAX_TOPIC_LENGTH);
    const localEffectiveDuration = playbackDuration > 0 ? playbackDuration : recordedDuration;
    const submittedDuration =
      localEffectiveDuration > 0 ? Math.max(recordedDuration, Math.round(localEffectiveDuration)) : recordedDuration;
    const submittedAudioUrl = audioUrl;

    try {
      const formData = new FormData();
      const extension = getExtensionFromMimeType(audioBlob.type);
      formData.append('audio', audioBlob, `response.${extension}`);
      formData.append('topic', submittedTopic);
      if (currentTopicDescription) formData.append('topicDescription', currentTopicDescription);

      const res = await fetch('/api/analyze', { method: 'POST', body: formData });
      const rawText = await res.text();
      let data: (CoachingFeedback & { error?: string }) | null = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText) as CoachingFeedback & { error?: string };
        } catch {
          data = null;
        }
      }

      if (!res.ok) {
        const fallbackMessage =
          res.status === 413
            ? 'Recording is too large. Keep takes under 2 minutes.'
            : res.status === 429
            ? 'Rate limit reached. Wait a moment and try again.'
            : `Unable to analyze audio (HTTP ${res.status}).`;
        throw new Error(data?.error || fallbackMessage);
      }
      if (!data) throw new Error('Received an invalid response from the coaching service.');

      const isDailySubmission = Boolean(!isCustom && currentTopic?.isDaily && currentTopic.dateKey);
      const dailySubmissionKey = isDailySubmission
        ? currentTopic?.dateKey || todayKey || getLocalDateKey()
        : undefined;

      const newAttempt: PracticeAttempt = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: new Date().toISOString(),
        topic: submittedTopic,
        durationSec: submittedDuration,
        feedback: data,
        ...(isDailySubmission ? { isDaily: true, topicDateKey: dailySubmissionKey } : {}),
      };

      const earnedXp = getXpForAttempt(newAttempt);
      const previousBest = history.reduce((max, h) => Math.max(max, h.feedback.overallScore), 0);
      const earnedPersonalBest = history.length > 0 && data.overallScore > previousBest;
      const shouldCelebrate = data.overallScore >= 80 || earnedPersonalBest;

      setFeedback(data);
      setActiveAttemptId(newAttempt.id);
      setActiveAttemptTopic(submittedTopic);
      setAnalyzedAudioUrl(submittedAudioUrl);
      setSelectedFillerTerm(null);
      setIsPersonalBest(earnedPersonalBest);
      setLastEarnedXp(earnedXp);
      if (shouldCelebrate) {
        setCelebrateKey((k) => k + 1);
      }
      playSuccess(soundEnabled, shouldCelebrate);
      persistHistory([newAttempt, ...history].slice(0, MAX_HISTORY_ITEMS));
      if (isDailySubmission && dailySubmissionKey) {
        recordDailyCompletion(dailySubmissionKey);
      }

      setTimeout(() => {
        critiqueStageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } catch (err) {
      console.error(err);
      setErrorMsg(err instanceof Error ? err.message : 'Error communicating with coach service.');
    } finally {
      if (isMountedRef.current) setAnalyzing(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = audioElRef.current;
    const nextTime = Number(e.target.value);
    setCurrentTime(nextTime);
    if (el && Number.isFinite(nextTime)) {
      try {
        el.currentTime = nextTime;
      } catch {
        // Ignore.
      }
    }
  };

  const jumpAudioTo = (sec: number) => {
    const el = audioElRef.current;
    if (!el || !audioUrl) return;
    const target = Math.max(0, Math.min(sec, effectiveDuration || sec));
    try {
      el.currentTime = target;
      setCurrentTime(target);
      el.play().catch(() => {});
    } catch {
      // Ignore.
    }
  };

  const cyclePlaybackRate = () => {
    const nextIdx = (playbackRateIdx + 1) % PLAYBACK_RATES.length;
    setPlaybackRateIdx(nextIdx);
    if (audioElRef.current) audioElRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
  };

  const handleCopyTranscript = async () => {
    if (!feedback?.transcript) return;
    try {
      await navigator.clipboard.writeText(feedback.transcript);
      setCopiedTranscript(true);
      setTimeout(() => setCopiedTranscript(false), 1800);
    } catch {
      // Ignore.
    }
  };

  const handleCopyOpening = async () => {
    if (!feedback?.exampleOpening) return;
    try {
      await navigator.clipboard.writeText(feedback.exampleOpening);
      setCopiedOpening(true);
      setTimeout(() => setCopiedOpening(false), 1800);
    } catch {
      // Ignore.
    }
  };

  const loadAttempt = (attempt: PracticeAttempt) => {
    if (audioElRef.current) audioElRef.current.pause();
    setIsPlaying(false);
    setErrorMsg(null);
    setFeedback(attempt.feedback);
    setActiveAttemptId(attempt.id);
    setActiveAttemptTopic(attempt.topic);
    setSelectedFillerTerm(null);
    setIsPersonalBest(false);
    setLastEarnedXp(getXpForAttempt(attempt));
    playTap(soundEnabled);
    critiqueStageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const deleteAttempt = (id: string) => {
    persistHistory(history.filter((item) => item.id !== id));
    if (activeAttemptId === id) {
      setActiveAttemptId(null);
      setFeedback(null);
      setActiveAttemptTopic(null);
      setLastEarnedXp(null);
      setIsPersonalBest(false);
      setSelectedFillerTerm(null);
    }
  };

  const clearHistory = () => {
    persistHistory([]);
    setActiveAttemptId(null);
    setFeedback(null);
    setActiveAttemptTopic(null);
    setLastEarnedXp(null);
    setIsPersonalBest(false);
    setSelectedFillerTerm(null);
  };

  const getDeltaForAttempt = (attempt: PracticeAttempt): number | null => {
    const idx = history.findIndex((h) => h.id === attempt.id);
    if (idx === -1) return null;
    const previousSameTopic = history.slice(idx + 1).find((h) => h.topic === attempt.topic);
    if (!previousSameTopic) return null;
    return attempt.feedback.overallScore - previousSameTopic.feedback.overallScore;
  };

  const activeAttempt = activeAttemptId ? history.find((h) => h.id === activeAttemptId) ?? null : null;
  const activeDelta = activeAttempt ? getDeltaForAttempt(activeAttempt) : null;

  const isBusySpeaking = isRecording || countdown !== null;
  const targetProgressPct = Math.min(100, (recordDuration / Math.max(1, currentTargetSec)) * 100);
  const effectiveDuration = playbackDuration > 0 ? playbackDuration : recordedDuration;
  const seekPct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const scoreTone = feedback ? getScoreTone(feedback.overallScore) : null;

  const streakStats = useMemo(
    () => computeStreakStats(completedDailyDates, todayKey),
    [completedDailyDates, todayKey]
  );

  const totalXp = useMemo(
    () => history.reduce((sum, item) => sum + getXpForAttempt(item), 0),
    [history]
  );

  const todayXp = useMemo(() => {
    if (!todayKey) return 0;
    return history
      .filter((item) => getLocalDateKey(new Date(item.createdAt)) === todayKey)
      .reduce((sum, item) => sum + getXpForAttempt(item), 0);
  }, [history, todayKey]);

  const dailyGoalPct = Math.min(100, Math.round((todayXp / DAILY_XP_GOAL) * 100));
  const canJumpInCurrentAudio = Boolean(audioUrl && analyzedAudioUrl && audioUrl === analyzedAudioUrl);

  const timelinePauseMarkers = useMemo(() => {
    if (!canJumpInCurrentAudio || !feedback?.pauseAnalysis?.notablePauses?.length) return [];
    const total = effectiveDuration > 0 ? effectiveDuration : recordedDuration;
    if (total <= 0) return [];
    return feedback.pauseAnalysis.notablePauses
      .map((pause, idx) => {
        const sec = parseTimestampSec(pause.moment);
        if (sec === null || sec > total + 1) return null;
        return {
          idx,
          sec,
          pct: Math.max(1, Math.min(99, (sec / total) * 100)),
          type: pause.type,
          moment: pause.moment,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [canJumpInCurrentAudio, effectiveDuration, feedback?.pauseAnalysis?.notablePauses, recordedDuration]);

  const mascotMood: MascotMood = useMemo(() => {
    if (analyzing) return 'thinking';
    if (isRecording) return 'recording';
    if (countdown !== null) return 'ready';
    if (feedback) {
      if (feedback.overallScore >= 80) return 'celebrate';
      if (feedback.overallScore < 60) return 'encourage';
    }
    return 'idle';
  }, [analyzing, countdown, feedback, isRecording]);

  const statusHelperText = useMemo(() => {
    if (countdown !== null) return `Starting in ${countdown}…`;
    if (isRecording) {
      if (recordDuration >= 105) return 'Wrap up your closing line!';
      if (recordDuration >= currentTargetSec) return 'Great length — land your point!';
      if (recordDuration >= currentTargetSec * 0.5) return 'Nice rhythm, keep going!';
      return 'Listening live…';
    }
    if (limitReached && audioUrl) return '2-minute cap reached — check your take!';
    if (audioUrl) return 'Listen back or press CHECK!';
    return `Aim for ${currentTargetSec}s — tap the green button or press Space.`;
  }, [audioUrl, countdown, currentTargetSec, isRecording, limitReached, recordDuration]);

  const scrollToSection = (section: 'practice' | 'progress' | 'history') => {
    setActiveNav(section);
    playTap(soundEnabled);
    const el = document.getElementById(section);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-duo-bg text-duo-ink flex flex-col lg:flex-row">
      {/* LEFT SIDEBAR NAVIGATION (Desktop Duolingo Dark Mode) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 xl:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-duo-bg border-r-2 border-duo-border px-4 py-6 z-30">
        <button
          type="button"
          onClick={() => scrollToSection('practice')}
          className="text-left px-3 mb-7 group"
        >
          <span className="font-display text-3xl font-black tracking-tight text-duo-green">
            articulate
          </span>
        </button>

        <nav className="flex flex-col gap-2 flex-1">
          {[
            { id: 'practice' as const, label: 'Practice', icon: BookOpen },
            { id: 'progress' as const, label: 'Progress', icon: BarChart3 },
            { id: 'history' as const, label: 'History', icon: Clock },
          ].map(({ id, label, icon: Icon }) => {
            const active = activeNav === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => scrollToSection(id)}
                className={`flex items-center gap-3.5 px-4 py-3 rounded-xl text-sm font-extrabold uppercase tracking-wider transition-colors border-2 ${
                  active
                    ? 'bg-duo-blue-tint border-duo-blue text-duo-blue'
                    : 'border-transparent text-duo-soft hover:bg-duo-surface'
                }`}
              >
                <Icon
                  className={`w-5 h-5 ${active ? 'text-duo-blue' : 'text-duo-muted'}`}
                  strokeWidth={2.5}
                />
                {label}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => void discoverTopics(1, true)}
          disabled={discoverLoading || isBusySpeaking}
          className="duo-btn duo-btn-green w-full h-12 rounded-2xl text-sm font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Shuffle className="w-4 h-4" strokeWidth={2.75} />
          {discoverLoading ? 'Finding…' : 'New Topic'}
        </button>
      </aside>

      {/* MOBILE STICKY TOP HEADER */}
      <header className="lg:hidden sticky top-0 z-30 bg-duo-bg/95 backdrop-blur-sm border-b-2 border-duo-border px-4 h-14 flex items-center justify-between gap-3">
        <a
          href="#practice"
          className="font-display text-2xl font-black tracking-tight text-duo-green whitespace-nowrap"
        >
          articulate
        </a>
        <div className="flex items-center gap-3 text-sm font-black tabular-nums">
          <span className="inline-flex items-center gap-1 text-duo-orange">
            <Flame className="w-4 h-4 fill-duo-orange" />
            {streakStats.currentStreak}
          </span>
          <span className="inline-flex items-center gap-1 text-duo-blue">
            <Zap className="w-4 h-4 fill-duo-blue" />
            {totalXp}
          </span>
        </div>
      </header>

      {/* MAIN CONTENT + RIGHT GAMIFICATION RAIL */}
      <div className="flex-1 lg:pl-60 xl:pl-64">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 pb-24 lg:pb-10 grid grid-cols-1 xl:grid-cols-12 gap-7 items-start">
          {/* CENTER LEARNING STAGE */}
          <main id="practice" className="xl:col-span-8 space-y-6 scroll-mt-20">
            {/* Active Practice Lesson Card */}
            <section className="rounded-3xl border-2 border-duo-border bg-duo-surface p-5 sm:p-7 space-y-6">
              {/* Top Glossy Lesson Progress Bar + Timer */}
              <div className="flex items-center gap-4">
                <div className="flex-1 h-4 rounded-full bg-duo-border overflow-hidden">
                  <div
                    className={`duo-bar-gloss h-full rounded-full transition-all duration-300 ${
                      !isRecording && !audioUrl
                        ? 'bg-duo-green/0'
                        : recordDuration >= 105
                        ? 'bg-duo-red'
                        : recordDuration >= currentTargetSec
                        ? 'bg-duo-orange'
                        : 'bg-duo-green'
                    }`}
                    style={{
                      width: isRecording
                        ? `${recordDuration > 0 ? Math.max(4, targetProgressPct) : 0}%`
                        : audioUrl
                        ? '100%'
                        : '0%',
                    }}
                  />
                </div>
                <span
                  className={`font-mono text-sm font-extrabold tabular-nums flex-shrink-0 ${
                    isRecording ? 'text-duo-red' : 'text-duo-soft'
                  }`}
                >
                  {formatTime(isRecording ? recordDuration : recordedDuration || 0)}
                </span>
              </div>

              {/* Signature Custom Character + Speech Bubble Prompt */}
              <div className="flex items-start gap-4 sm:gap-5">
                <div className="pt-1">
                  <CoachMascot mood={mascotMood} size={78} />
                </div>
                <div className="duo-bubble flex-1 min-w-0 rounded-2xl border-2 border-duo-border bg-duo-elevated p-4 sm:p-5 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-duo-muted">
                    <span className="text-duo-blue">
                      {isCustom
                        ? 'Custom topic'
                        : currentTopic?.isDaily
                        ? 'Daily challenge'
                        : currentTopic?.domain || 'Speaking prompt'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{currentTargetSec}s goal</span>
                  </div>
                  <h1 className="font-display text-xl sm:text-2xl font-black leading-snug text-duo-ink">
                    {currentTopicDisplay ||
                      (dailyLoading ? 'Finding today’s prompt…' : 'Pick a prompt below to start!')}
                  </h1>
                  {currentTopicDescription && (
                    <p className="text-sm font-semibold text-duo-soft leading-relaxed">
                      {currentTopicDescription}
                    </p>
                  )}
                </div>
              </div>

              {/* Big Chunky 3D Record Button + Reactive Equalizer */}
              <div className="flex flex-col items-center gap-4 py-2">
                <div className="relative flex items-center justify-center">
                  {isRecording && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 -m-2.5 rounded-3xl bg-duo-red/20 animate-pulse-ring"
                    />
                  )}
                  <button
                    type="button"
                    onClick={
                      isRecording
                        ? stopRecording
                        : countdown !== null
                        ? cancelCountdown
                        : startRecording
                    }
                    disabled={analyzing || (!currentTopicDisplay && !isRecording && countdown === null)}
                    className={`duo-btn relative z-10 min-w-[240px] sm:min-w-[270px] h-16 px-8 rounded-2xl text-base font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-3 disabled:opacity-45 disabled:cursor-not-allowed ${
                      isRecording
                        ? 'duo-btn-red'
                        : countdown !== null
                        ? 'duo-btn-orange'
                        : 'duo-btn-green'
                    }`}
                  >
                    {countdown !== null ? (
                      <span
                        key={countdown}
                        className="text-2xl font-black animate-pop-in tabular-nums"
                      >
                        {countdown}…
                      </span>
                    ) : isRecording ? (
                      <>
                        <Square className="w-5 h-5 fill-white" />
                        Stop Recording
                      </>
                    ) : (
                      <>
                        <Mic className="w-6 h-6" strokeWidth={2.7} />
                        Tap to Speak
                      </>
                    )}
                  </button>
                </div>

                {/* Chunky Rounded Audio Bars */}
                <div className="flex items-center justify-center gap-1.5 h-10" aria-hidden="true">
                  {audioLevels.map((lvl, i) => (
                    <span
                      key={i}
                      className={`w-2 rounded-full transition-[height,background-color] duration-75 ${
                        isRecording
                          ? lvl > 68
                            ? 'bg-duo-red'
                            : lvl > 38
                            ? 'bg-duo-orange'
                            : 'bg-duo-green'
                          : 'bg-duo-border'
                      }`}
                      style={{
                        height: isRecording ? `${Math.max(20, lvl)}%` : '26%',
                      }}
                    />
                  ))}
                </div>

                <p className="text-xs font-bold text-duo-soft text-center">{statusHelperText}</p>
              </div>

              {/* Recorded Audio Playback + CHECK Button */}
              {audioUrl && !isRecording && (
                <div className="space-y-4 pt-5 border-t-2 border-duo-border animate-reveal">
                  <audio
                    ref={audioElRef}
                    src={audioUrl}
                    preload="metadata"
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => {
                      setIsPlaying(false);
                      setCurrentTime(0);
                    }}
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                    onLoadedMetadata={(e) => {
                      const dur = e.currentTarget.duration;
                      if (Number.isFinite(dur) && dur > 0) setPlaybackDuration(dur);
                      e.currentTarget.playbackRate = PLAYBACK_RATES[playbackRateIdx];
                    }}
                    onDurationChange={(e) => {
                      const dur = e.currentTarget.duration;
                      if (Number.isFinite(dur) && dur > 0) setPlaybackDuration(dur);
                    }}
                  />

                  <div className="flex items-center gap-3 p-3 rounded-2xl border-2 border-duo-border bg-duo-elevated">
                    <button
                      type="button"
                      onClick={togglePlay}
                      aria-label={isPlaying ? 'Pause recording' : 'Play recording'}
                      className="duo-btn duo-btn-blue w-10 h-10 flex-shrink-0 rounded-xl flex items-center justify-center"
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      )}
                    </button>

                    <span className="font-mono text-xs font-bold tabular-nums text-duo-ink w-10 flex-shrink-0">
                      {formatTime(currentTime)}
                    </span>

                    <div className="relative flex-1 flex items-center">
                      <input
                        type="range"
                        min={0}
                        max={Math.max(1, effectiveDuration)}
                        step={0.1}
                        value={Math.min(currentTime, Math.max(1, effectiveDuration))}
                        onChange={handleSeek}
                        aria-label="Seek recording"
                        className="studio-slider w-full"
                        style={{
                          background: `linear-gradient(to right, #1CB0F6 0%, #1CB0F6 ${seekPct}%, #37464F ${seekPct}%, #37464F 100%)`,
                        }}
                      />
                      {timelinePauseMarkers.map((marker) => (
                        <button
                          key={marker.idx}
                          type="button"
                          onClick={() => jumpAudioTo(marker.sec)}
                          title={`${marker.type === 'necessary' ? 'Necessary' : 'Unnecessary'} pause at ${marker.moment}`}
                          aria-label={`Jump to pause at ${marker.moment}`}
                          style={{ left: `${marker.pct}%` }}
                          className={`absolute z-10 top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-duo-bg shadow-sm transition-transform hover:scale-125 ${
                            marker.type === 'necessary' ? 'bg-duo-green' : 'bg-duo-red'
                          }`}
                        />
                      ))}
                    </div>

                    <span className="font-mono text-xs font-bold tabular-nums text-duo-muted w-10 text-right flex-shrink-0">
                      {formatTime(effectiveDuration)}
                    </span>

                    <button
                      type="button"
                      onClick={cyclePlaybackRate}
                      className="duo-btn duo-btn-white font-mono text-xs font-extrabold px-2.5 py-1.5 rounded-xl flex-shrink-0"
                    >
                      {PLAYBACK_RATES[playbackRateIdx]}×
                    </button>

                    <button
                      type="button"
                      onClick={discardRecording}
                      disabled={analyzing}
                      title="Try again"
                      aria-label="Discard take"
                      className="text-duo-muted hover:text-duo-red p-1 transition disabled:opacity-40 flex-shrink-0"
                    >
                      <RotateCcw className="w-4 h-4" strokeWidth={2.5} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleAnalyze()}
                    disabled={analyzing}
                    className="duo-btn duo-btn-blue w-full h-14 rounded-2xl text-base font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {analyzing ? (
                      <>
                        <RefreshCw className="w-5 h-5 animate-spin" />
                        Checking your take…
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-5 h-5" />
                        Check My Delivery
                      </>
                    )}
                  </button>
                </div>
              )}

              {errorMsg && (
                <div className="p-3.5 text-sm font-bold rounded-2xl bg-duo-red-tint border-2 border-duo-red text-[#FFB3B3] flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5 text-duo-red" />
                  <span className="leading-snug">{errorMsg}</span>
                </div>
              )}
            </section>

            {/* Analyzing State */}
            {analyzing && (
              <div
                ref={critiqueStageRef}
                className="rounded-3xl border-2 border-duo-blue bg-duo-blue-tint p-8 flex flex-col items-center text-center gap-4 animate-reveal"
              >
                <CoachMascot mood="thinking" size={84} />
                <div className="flex items-center gap-1.5 h-7" aria-hidden="true">
                  {[0, 0.12, 0.24, 0.36, 0.24, 0.12, 0].map((delay, idx) => (
                    <span
                      key={idx}
                      className="w-2 h-full rounded-full bg-duo-blue animate-eq-wave"
                      style={{ animationDelay: `${delay}s` }}
                    />
                  ))}
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-black text-duo-blue">
                    Listening closely…
                  </h2>
                  <p className="text-sm font-bold text-duo-soft max-w-sm">
                    Checking clarity, judging your pauses, spotting filler words, and scoring flow!
                  </p>
                </div>
              </div>
            )}

            {/* Duolingo-Style Feedback & Celebration Card */}
            {feedback && !analyzing && scoreTone && (
              <article
                ref={critiqueStageRef}
                className="rounded-3xl border-2 border-duo-border bg-duo-surface overflow-hidden animate-reveal scroll-mt-20"
              >
                {/* Big Colored Celebration Header Banner */}
                <div
                  className={`p-5 sm:p-6 border-b-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${scoreTone.bannerBg}`}
                >
                  <div className="flex items-center gap-4">
                    <ScoreRing score={feedback.overallScore} celebrateKey={celebrateKey} />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {lastEarnedXp !== null && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-duo-yellow text-[#261600] text-xs font-black uppercase">
                            <Zap className="w-3.5 h-3.5 fill-current" />+{lastEarnedXp} XP
                          </span>
                        )}
                        {isPersonalBest && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-duo-bg text-duo-orange text-xs font-black uppercase border border-duo-orange">
                            <Trophy className="w-3.5 h-3.5" /> New Best!
                          </span>
                        )}
                        {activeDelta !== null && activeDelta !== 0 && (
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-black ${
                              activeDelta > 0 ? 'text-duo-green' : 'text-duo-red'
                            }`}
                          >
                            {activeDelta > 0 ? (
                              <TrendingUp className="w-3.5 h-3.5" />
                            ) : (
                              <TrendingDown className="w-3.5 h-3.5" />
                            )}
                            {activeDelta > 0 ? `+${activeDelta}` : activeDelta} vs last
                          </span>
                        )}
                      </div>
                      <h2 className={`font-display text-2xl sm:text-3xl font-black ${scoreTone.text}`}>
                        {scoreTone.label}
                      </h2>
                      <p className="text-sm font-bold text-duo-ink/85">{scoreTone.sublabel}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={startRecording}
                    disabled={isRecording}
                    className="duo-btn duo-btn-green self-start sm:self-center px-5 h-11 rounded-2xl text-xs font-extrabold uppercase tracking-wider inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    <RotateCcw className="w-4 h-4" strokeWidth={2.75} />
                    Try Again
                  </button>
                </div>

                <div className="p-5 sm:p-6 space-y-6">
                  {activeAttemptTopic && (
                    <p className="text-xs font-extrabold uppercase tracking-wider text-duo-muted">
                      Topic: <span className="text-duo-ink normal-case">{activeAttemptTopic}</span>
                    </p>
                  )}

                  {feedback.summary && (
                    <p className="text-[15px] font-bold text-duo-ink leading-relaxed">
                      {feedback.summary}
                    </p>
                  )}

                  {/* Chunky Score Tiles */}
                  <div
                    className={`grid grid-cols-2 ${
                      feedback.pauseAnalysis ? 'sm:grid-cols-5' : 'sm:grid-cols-4'
                    } gap-3`}
                  >
                    {[
                      {
                        label: 'Clarity',
                        display: `${feedback.clarityScore}%`,
                        color: 'text-duo-blue',
                        bg: 'bg-duo-blue-tint border-duo-blue/50',
                      },
                      ...(feedback.pauseAnalysis
                        ? [
                            {
                              label: 'Pauses',
                              display: `${feedback.pauseAnalysis.pauseScore}%`,
                              color: 'text-duo-orange',
                              bg: 'bg-duo-orange-tint border-duo-orange/50',
                            },
                          ]
                        : []),
                      {
                        label: 'Fillers',
                        display: `${feedback.fillerWordsCount}`,
                        color:
                          feedback.fillerWordsCount === 0
                            ? 'text-duo-green'
                            : feedback.fillerWordsCount <= 3
                            ? 'text-duo-orange'
                            : 'text-duo-red',
                        bg:
                          feedback.fillerWordsCount === 0
                            ? 'bg-duo-green-tint border-duo-green/50'
                            : feedback.fillerWordsCount <= 3
                            ? 'bg-duo-orange-tint border-duo-orange/50'
                            : 'bg-duo-red-tint border-duo-red/50',
                      },
                      {
                        label: 'Structure',
                        display: `${feedback.structureScore}%`,
                        color: 'text-duo-purple',
                        bg: 'bg-duo-purple-tint border-duo-purple/50',
                      },
                      {
                        label: 'Accuracy',
                        display: `${feedback.knowledgeScore}%`,
                        color: 'text-duo-green',
                        bg: 'bg-duo-green-tint border-duo-green/50',
                      },
                    ].map((tile) => (
                      <div
                        key={tile.label}
                        className={`rounded-2xl border-2 px-3.5 py-3 text-center ${tile.bg}`}
                      >
                        <span className="block text-[10px] font-extrabold uppercase tracking-wider text-duo-soft">
                          {tile.label}
                        </span>
                        <span className={`text-xl font-black tabular-nums ${tile.color}`}>
                          {tile.display}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Clickable Filler Word Tiles */}
                  <div className="space-y-2.5">
                    <h3 className="font-display text-base font-extrabold text-duo-ink">
                      Filler words ({feedback.fillerWordsCount})
                    </h3>
                    {feedback.fillerWordsDetected?.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {feedback.fillerWordsDetected.map((word, i) => {
                          const cleaned = cleanFillerTerm(word);
                          const isSelected =
                            selectedFillerTerm !== null &&
                            selectedFillerTerm.toLowerCase() === cleaned.toLowerCase();
                          return (
                            <button
                              key={i}
                              type="button"
                              onClick={() => {
                                setSelectedFillerTerm(isSelected ? null : cleaned);
                                playTap(soundEnabled);
                              }}
                              className={`duo-btn px-3 py-1.5 rounded-xl font-mono text-xs font-bold ${
                                isSelected ? 'duo-btn-red' : 'duo-btn-white text-duo-ink'
                              }`}
                            >
                              &ldquo;{word}&rdquo;
                            </button>
                          );
                        })}
                        {selectedFillerTerm && (
                          <button
                            type="button"
                            onClick={() => setSelectedFillerTerm(null)}
                            className="text-xs font-extrabold text-duo-blue hover:underline ml-1"
                          >
                            Show all
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-duo-green">
                        <Check className="w-4 h-4" strokeWidth={3} /> Spotless — zero noticeable fillers!
                      </span>
                    )}
                  </div>

                  {/* Pause Judgment with Click-to-Jump */}
                  {feedback.pauseAnalysis && (
                    <div className="space-y-3 pt-5 border-t-2 border-duo-border">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-base font-extrabold text-duo-ink">
                          Pauses &amp; pacing
                        </h3>
                        <div className="flex items-center gap-2 text-xs font-extrabold tabular-nums">
                          <span className="text-duo-green">
                            {feedback.pauseAnalysis.strategicPauses} necessary
                          </span>
                          <span className="text-duo-border-strong">·</span>
                          <span className="text-duo-red">
                            {feedback.pauseAnalysis.awkwardPauses} unnecessary
                          </span>
                        </div>
                      </div>

                      {feedback.pauseAnalysis.verdict && (
                        <p className="text-sm font-semibold text-duo-soft leading-relaxed">
                          {feedback.pauseAnalysis.verdict}
                        </p>
                      )}

                      {feedback.pauseAnalysis.notablePauses.length > 0 && (
                        <div className="space-y-2.5">
                          {feedback.pauseAnalysis.notablePauses.map((pause, idx) => {
                            const isNecessary = pause.type === 'necessary';
                            const sec = parseTimestampSec(pause.moment);
                            const clickable = sec !== null && canJumpInCurrentAudio;
                            return (
                              <div
                                key={idx}
                                className={`rounded-2xl border-2 p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4 ${
                                  isNecessary
                                    ? 'bg-duo-green-tint/70 border-duo-green/45'
                                    : 'bg-duo-red-tint/70 border-duo-red/45'
                                }`}
                              >
                                <div className="sm:w-52 flex-shrink-0 space-y-0.5">
                                  <span
                                    className={`block text-[11px] font-black uppercase tracking-wide ${
                                      isNecessary ? 'text-duo-green' : 'text-duo-red'
                                    }`}
                                  >
                                    {isNecessary ? 'Necessary pause' : 'Unnecessary pause'}
                                  </span>
                                  {clickable ? (
                                    <button
                                      type="button"
                                      onClick={() => jumpAudioTo(sec)}
                                      className="inline-flex items-center gap-1 font-mono text-xs font-extrabold text-duo-blue hover:underline"
                                    >
                                      <Play className="w-3 h-3 fill-duo-blue flex-shrink-0" />
                                      {pause.moment}
                                    </button>
                                  ) : (
                                    <span className="block font-mono text-xs font-bold text-duo-soft">
                                      {pause.moment}
                                    </span>
                                  )}
                                </div>
                                <p className="text-sm font-semibold text-duo-ink flex-1 leading-snug">
                                  {pause.note}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* What Went Well vs Try Next Time */}
                  <div className="grid sm:grid-cols-2 gap-4 pt-5 border-t-2 border-duo-border">
                    <div className="rounded-2xl border-2 border-duo-green/40 bg-duo-green-tint/60 p-4 space-y-2">
                      <h3 className="font-display text-sm font-black uppercase tracking-wide text-duo-green">
                        What went well
                      </h3>
                      <ul className="space-y-1.5 text-sm font-semibold text-duo-ink list-disc pl-4 marker:text-duo-green">
                        {feedback.strengths?.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-2xl border-2 border-duo-orange/40 bg-duo-orange-tint/60 p-4 space-y-2">
                      <h3 className="font-display text-sm font-black uppercase tracking-wide text-duo-orange">
                        Level up next time
                      </h3>
                      <ul className="space-y-1.5 text-sm font-semibold text-duo-ink list-disc pl-4 marker:text-duo-orange">
                        {feedback.improvements?.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Stronger Opening Suggestion */}
                  {feedback.exampleOpening && (
                    <div className="rounded-2xl border-2 border-duo-blue/50 bg-duo-blue-tint/70 p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black uppercase tracking-wide text-duo-blue">
                          Power opening to try
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyOpening()}
                          className="inline-flex items-center gap-1 text-xs font-extrabold text-duo-blue hover:underline"
                        >
                          {copiedOpening ? (
                            <>
                              <Check className="w-3.5 h-3.5" strokeWidth={3} /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy
                            </>
                          )}
                        </button>
                      </div>
                      <p className="font-display text-base sm:text-lg font-extrabold text-duo-ink leading-snug">
                        &ldquo;{feedback.exampleOpening}&rdquo;
                      </p>
                    </div>
                  )}

                  {/* Quick Next-Rep Drills */}
                  {feedback.actionableTips?.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="font-display text-base font-extrabold text-duo-ink">
                        Quick drills for your next rep
                      </h3>
                      <div className="space-y-2">
                        {feedback.actionableTips.map((tip, idx) => (
                          <div
                            key={idx}
                            className="flex items-start gap-3 p-3 rounded-2xl border-2 border-duo-border bg-duo-elevated"
                          >
                            <span className="w-6 h-6 rounded-full bg-duo-blue text-[#072130] text-xs font-black flex items-center justify-center flex-shrink-0">
                              {idx + 1}
                            </span>
                            <p className="text-sm font-semibold text-duo-ink leading-snug pt-0.5">
                              {tip}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Interactive Transcript */}
                  {feedback.transcript && (
                    <div className="pt-5 border-t-2 border-duo-border space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-base font-extrabold text-duo-ink">
                          Your transcript
                        </h3>
                        <button
                          type="button"
                          onClick={() => void handleCopyTranscript()}
                          className="inline-flex items-center gap-1 text-xs font-extrabold text-duo-soft hover:text-duo-ink"
                        >
                          {copiedTranscript ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-duo-green" strokeWidth={3} />
                              <span className="text-duo-green">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy
                            </>
                          )}
                        </button>
                      </div>
                      <p className="rounded-2xl border-2 border-duo-border bg-duo-elevated p-4 text-sm font-semibold text-duo-ink leading-relaxed">
                        &ldquo;
                        {renderHighlightedTranscript(
                          feedback.transcript,
                          feedback.fillerWordsDetected,
                          selectedFillerTerm
                        )}
                        &rdquo;
                      </p>
                    </div>
                  )}
                </div>
              </article>
            )}

            {/* TOPIC & LESSON PICKER (Duolingo Selectable Tiles) */}
            <section className="rounded-3xl border-2 border-duo-border bg-duo-surface p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-extrabold text-duo-ink">
                  Choose your challenge
                </h2>
                {todayKey && (
                  <span className="text-xs font-extrabold uppercase tracking-wider text-duo-muted">
                    {formatShortDateLabel(todayKey)}
                  </span>
                )}
              </div>

              {/* Today's Featured Lesson Tile */}
              {dailyLoading && !dailyTopic && (
                <div className="rounded-2xl border-2 border-duo-border bg-duo-elevated p-5 animate-pulse space-y-2.5">
                  <div className="h-3 w-28 rounded bg-duo-border" />
                  <div className="h-6 w-3/4 rounded bg-duo-border" />
                  <div className="h-4 w-full rounded bg-duo-border/70" />
                </div>
              )}

              {dailyError && !dailyTopic && !dailyLoading && (
                <div className="rounded-2xl border-2 border-duo-red bg-duo-red-tint p-4 space-y-3">
                  <div className="flex items-start gap-2 text-sm font-bold text-[#FFB3B3]">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-duo-red" />
                    <span>{dailyError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void fetchDailyTopic(todayKey || getLocalDateKey(), true)}
                    className="duo-btn duo-btn-white px-4 py-2 rounded-xl text-xs font-extrabold uppercase"
                  >
                    Try again
                  </button>
                </div>
              )}

              {dailyTopic && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (isBusySpeaking) return;
                    setCustomTopic('');
                    setActiveTopic(dailyTopic);
                    playTap(soundEnabled);
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !isBusySpeaking) {
                      e.preventDefault();
                      setCustomTopic('');
                      setActiveTopic(dailyTopic);
                      playTap(soundEnabled);
                    }
                  }}
                  className={`rounded-2xl p-4 sm:p-5 transition-all cursor-pointer ${
                    !isCustom && currentTopic?.id === dailyTopic.id
                      ? 'duo-card-selected'
                      : 'border-2 border-duo-border bg-duo-elevated shadow-[0_3px_0_#37464F] hover:bg-[#25363E]'
                  } ${isBusySpeaking ? 'opacity-60 pointer-events-none' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-black uppercase tracking-wider">
                      <span className="text-duo-orange">Today&apos;s Quest (+15 XP)</span>
                      <span className="text-duo-border-strong">·</span>
                      <span className="text-duo-muted">{dailyTopic.domain}</span>
                      {streakStats.completedToday && (
                        <span className="inline-flex items-center gap-1 text-duo-green">
                          <Check className="w-3.5 h-3.5" strokeWidth={3} /> Done
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        playTap(soundEnabled);
                        void fetchDailyTopic(todayKey || getLocalDateKey(), true, [
                          dailyTopic.title,
                          ...discoveredTopics.map((t) => t.title),
                        ]);
                      }}
                      disabled={dailyLoading || isBusySpeaking}
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-duo-soft hover:text-duo-ink px-2 py-1 rounded-lg hover:bg-duo-bg/40 transition disabled:opacity-40"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${dailyLoading ? 'animate-spin' : ''}`} />
                      Swap
                    </button>
                  </div>
                  <p className="font-display text-lg font-black text-duo-ink leading-snug">
                    {dailyTopic.title}
                  </p>
                  <p className="text-sm font-semibold text-duo-soft mt-1">
                    {dailyTopic.description}
                  </p>
                  {dailyTopic.whyNow && (
                    <p className="text-xs font-semibold text-duo-muted mt-2.5 pt-2.5 border-t border-duo-border/70">
                      {dailyTopic.whyNow}
                    </p>
                  )}
                  {dailyTopic.sources && dailyTopic.sources.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 mt-2">
                      {dailyTopic.sources.map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-0.5 text-xs font-extrabold text-duo-blue hover:underline truncate max-w-[200px]"
                        >
                          <span className="truncate">{src.title || 'Source'}</span>
                          <ArrowUpRight className="w-3 h-3 flex-shrink-0" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Domain Filter Chips */}
              <div className="flex flex-wrap items-center gap-2">
                {TOPIC_DOMAINS.map((domain) => {
                  const active = selectedDomain === domain;
                  return (
                    <button
                      key={domain}
                      type="button"
                      onClick={() => {
                        setSelectedDomain(domain);
                        playTap(soundEnabled);
                      }}
                      disabled={isBusySpeaking}
                      className={`duo-btn px-3 py-1.5 rounded-xl text-xs font-extrabold uppercase tracking-wide whitespace-nowrap shrink-0 disabled:opacity-40 ${
                        active ? 'duo-card-selected text-duo-blue' : 'duo-btn-white text-duo-soft'
                      }`}
                    >
                      {domain}
                    </button>
                  );
                })}
              </div>

              {/* Spin Buttons */}
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void discoverTopics(1, true)}
                  disabled={discoverLoading || isBusySpeaking}
                  className="duo-btn duo-btn-blue flex-1 h-12 rounded-2xl text-sm font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {discoverLoading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> Finding…
                    </>
                  ) : (
                    <>
                      <Shuffle className="w-4 h-4" strokeWidth={2.7} /> Find New Topic
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void discoverTopics(3, false)}
                  disabled={discoverLoading || isBusySpeaking}
                  className="duo-btn duo-btn-white h-12 px-5 rounded-2xl text-xs font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" strokeWidth={2.7} /> 3 More
                </button>
              </div>

              {discoverError && (
                <div className="p-3 text-xs font-bold rounded-2xl bg-duo-red-tint border-2 border-duo-red text-[#FFB3B3] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-duo-red" />
                  <span>{discoverError}</span>
                </div>
              )}

              {/* Saved Discovered Topics List */}
              {discoveredTopics.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-extrabold text-duo-muted">
                    <span>{discoveredTopics.length} saved topics</span>
                    <button
                      type="button"
                      onClick={clearDiscoveredTopics}
                      disabled={isBusySpeaking}
                      className="hover:text-duo-red transition disabled:opacity-40"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto pr-1">
                    {discoveredTopics.map((t) => {
                      const active = !isCustom && currentTopic?.id === t.id;
                      return (
                        <div
                          key={t.id}
                          className={`group rounded-2xl p-3.5 flex items-start gap-2 transition-all ${
                            active
                              ? 'duo-card-selected'
                              : 'border-2 border-duo-border bg-duo-elevated hover:bg-[#25363E] shadow-[0_2px_0_#37464F]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setCustomTopic('');
                              setActiveTopic(t);
                              playTap(soundEnabled);
                            }}
                            disabled={isBusySpeaking}
                            className="flex-1 min-w-0 text-left space-y-1 disabled:opacity-50"
                          >
                            <span className="block text-sm font-extrabold text-duo-ink leading-snug line-clamp-2">
                              {t.title}
                            </span>
                            <span className="block text-[11px] font-bold uppercase text-duo-muted">
                              {t.domain} · {t.targetSec}s
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeDiscoveredTopic(t.id)}
                            disabled={isBusySpeaking}
                            aria-label="Remove topic"
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-duo-muted hover:text-duo-red p-1 transition flex-shrink-0"
                          >
                            <X className="w-3.5 h-3.5" strokeWidth={2.75} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Custom Topic Input */}
              <div className="space-y-1.5 pt-2 border-t-2 border-duo-border">
                <div className="flex items-center justify-between">
                  <label htmlFor="custom-topic" className="text-xs font-extrabold uppercase tracking-wide text-duo-soft">
                    Or practice your own topic
                  </label>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomTopic('');
                        if (dailyTopic) setActiveTopic(dailyTopic);
                      }}
                      className="text-xs font-extrabold text-duo-blue hover:underline"
                    >
                      Use daily quest
                    </button>
                  )}
                </div>
                <input
                  id="custom-topic"
                  type="text"
                  maxLength={MAX_TOPIC_LENGTH}
                  disabled={isBusySpeaking}
                  placeholder="e.g. Why remote teams need better rituals"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  className="w-full rounded-2xl bg-duo-bg border-2 border-duo-border focus:border-duo-blue px-4 py-3 text-sm font-bold text-duo-ink placeholder-duo-muted focus:outline-none transition disabled:opacity-50"
                />
              </div>
            </section>

            {/* Progress & Streak Panel (always rendered so nav link works) */}
            <ProgressPanel
              history={history}
              streak={streakStats}
              onSelectAttempt={(id) => {
                const found = history.find((item) => item.id === id);
                if (found) loadAttempt(found);
              }}
            />

            {/* Recent Takes History (always rendered so nav link works) */}
            <section
              id="history"
              className="rounded-3xl border-2 border-duo-border bg-duo-surface p-5 sm:p-6 space-y-4 scroll-mt-24"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-extrabold text-duo-ink">
                  Recent takes
                </h2>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={clearHistory}
                    className="text-xs font-extrabold text-duo-muted hover:text-duo-red transition"
                  >
                    Clear all
                  </button>
                )}
              </div>

              {history.length === 0 ? (
                <p className="text-sm font-bold text-duo-muted py-2">
                  No takes yet — record your first speaking practice above to start building your history!
                </p>
              ) : (
                <div className="space-y-2">
                  {history.slice(0, 8).map((attempt) => {
                    const tone = getScoreTone(attempt.feedback.overallScore);
                    const delta = getDeltaForAttempt(attempt);
                    const isActive = attempt.id === activeAttemptId;
                    return (
                      <div
                        key={attempt.id}
                        className={`flex items-center gap-3 p-3 rounded-2xl border-2 transition-colors ${
                          isActive
                            ? 'bg-duo-blue-tint border-duo-blue'
                            : 'bg-duo-elevated border-duo-border hover:bg-[#25363E]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => loadAttempt(attempt)}
                          className="flex-1 min-w-0 flex items-center gap-3 text-left"
                        >
                          <span
                            className={`w-11 h-10 rounded-xl bg-duo-bg border-2 border-duo-border flex items-center justify-center font-black text-sm tabular-nums flex-shrink-0 ${tone.text}`}
                          >
                            {attempt.feedback.overallScore}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-extrabold text-duo-ink truncate">
                              {attempt.topic}
                            </span>
                            <span className="block text-xs font-bold text-duo-muted tabular-nums">
                              {formatTime(attempt.durationSec)} · {attempt.feedback.fillerWordsCount} fillers · {formatRelativeDate(attempt.createdAt)}
                            </span>
                          </span>
                          {delta !== null && delta !== 0 && (
                            <span
                              className={`text-xs font-black tabular-nums flex-shrink-0 ${
                                delta > 0 ? 'text-duo-green' : 'text-duo-red'
                              }`}
                            >
                              {delta > 0 ? `+${delta}` : delta}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteAttempt(attempt.id)}
                          aria-label="Delete take"
                          className="text-duo-muted hover:text-duo-red p-1.5 transition flex-shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </main>

          {/* RIGHT GAMIFICATION RAIL (Duolingo Dark Mode Style) */}
          <aside className="xl:col-span-4 space-y-5 xl:sticky xl:top-6">
            {/* Compact Stats Strip (Desktop) */}
            <div className="hidden xl:flex items-center justify-between gap-3 px-2">
              <span className="inline-flex items-center gap-1.5 text-base font-black text-duo-orange tabular-nums">
                <Flame
                  className={`w-6 h-6 ${
                    streakStats.currentStreak > 0
                      ? 'fill-duo-orange text-duo-orange'
                      : 'text-duo-muted'
                  }`}
                />
                {streakStats.currentStreak}
              </span>
              <span className="inline-flex items-center gap-1.5 text-base font-black text-duo-blue tabular-nums">
                <Zap className="w-6 h-6 fill-duo-blue text-duo-blue" />
                {totalXp}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-base font-black tabular-nums ${
                  streakStats.completedToday ? 'text-duo-green' : 'text-duo-muted'
                }`}
              >
                <Target className="w-6 h-6" />
                {streakStats.completedToday ? '1/1' : '0/1'}
              </span>
            </div>

            {/* Daily Quest XP Card */}
            <div className="rounded-2xl border-2 border-duo-border bg-duo-surface p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-extrabold text-duo-ink">Daily XP Goal</h2>
                <span className="text-sm font-black text-duo-yellow tabular-nums">
                  {todayXp}/{DAILY_XP_GOAL} XP
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-duo-orange-tint border-2 border-duo-yellow/60 flex items-center justify-center flex-shrink-0">
                  <Zap className="w-6 h-6 fill-duo-yellow text-duo-yellow" />
                </div>
                <div className="flex-1 space-y-1.5">
                  <div className="h-4 rounded-full bg-duo-border overflow-hidden">
                    <div
                      className="duo-bar-gloss h-full rounded-full bg-duo-yellow transition-all duration-500"
                      style={{ width: `${dailyGoalPct}%` }}
                    />
                  </div>
                  <p className="text-xs font-bold text-duo-soft">
                    {todayXp >= DAILY_XP_GOAL
                      ? 'Goal crushed! Come back tomorrow!'
                      : `${DAILY_XP_GOAL - todayXp} XP left to hit today's goal.`}
                  </p>
                </div>
              </div>
            </div>

            {/* Streak Card */}
            <div className="rounded-2xl border-2 border-duo-border bg-duo-surface p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-duo-orange-tint border-2 border-duo-orange/60 flex items-center justify-center flex-shrink-0">
                  <Flame className="w-7 h-7 fill-duo-orange text-duo-orange" />
                </div>
                <div>
                  <p className="font-display text-xl font-black text-duo-ink leading-tight tabular-nums">
                    {streakStats.currentStreak} day streak
                  </p>
                  <p className="text-xs font-bold text-duo-soft">
                    {streakStats.completedToday
                      ? 'You finished today’s quest!'
                      : 'Complete Today’s Quest to keep it alive!'}
                  </p>
                </div>
              </div>

              {streakStats.last7Days.length > 0 && (
                <div className="flex items-center justify-between pt-1">
                  {streakStats.last7Days.map((day) => (
                    <div key={day.dateKey} className="flex flex-col items-center gap-1">
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center border-2 ${
                          day.completed
                            ? 'bg-duo-orange border-duo-orange-dark text-[#1C1200]'
                            : day.isToday
                            ? 'border-dashed border-duo-orange bg-duo-orange-tint'
                            : 'border-duo-border bg-duo-elevated'
                        }`}
                      >
                        {day.completed && <Check className="w-3.5 h-3.5" strokeWidth={3.2} />}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold ${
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

            {/* Studio Toggles Card */}
            <div className="rounded-2xl border-2 border-duo-border bg-duo-surface p-5 space-y-3">
              <h2 className="font-display text-base font-extrabold text-duo-ink">Settings</h2>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-duo-soft">
                  <Timer className="w-4 h-4 text-duo-blue" /> 3s countdown
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={useCountdown}
                  onClick={() => {
                    setUseCountdown((v) => !v);
                    playTap(soundEnabled);
                  }}
                  disabled={isBusySpeaking}
                  className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center disabled:opacity-50 ${
                    useCountdown ? 'bg-duo-green' : 'bg-duo-border-strong'
                  }`}
                  aria-label="Toggle 3 second countdown"
                >
                  <span
                    className={`w-5 h-5 rounded-full bg-white shadow-sm block transition-transform duration-150 ${
                      useCountdown ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-duo-soft">
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4 text-duo-green" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-duo-muted" />
                  )}
                  Sound effects
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={soundEnabled}
                  onClick={toggleSound}
                  className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center ${
                    soundEnabled ? 'bg-duo-green' : 'bg-duo-border-strong'
                  }`}
                  aria-label="Toggle sound effects"
                >
                  <span
                    className={`w-5 h-5 rounded-full bg-white shadow-sm block transition-transform duration-150 ${
                      soundEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* MOBILE BOTTOM NAV (Duolingo Dark Mode style) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-duo-bg border-t-2 border-duo-border px-4 h-16 flex items-center justify-around">
        {[
          { id: 'practice' as const, label: 'Practice', icon: BookOpen },
          { id: 'progress' as const, label: 'Progress', icon: BarChart3 },
          { id: 'history' as const, label: 'History', icon: Clock },
        ].map(({ id, label, icon: Icon }) => {
          const active = activeNav === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => scrollToSection(id)}
              className={`flex flex-col items-center gap-0.5 px-4 py-1.5 rounded-xl font-extrabold text-[11px] uppercase ${
                active ? 'text-duo-blue bg-duo-blue-tint' : 'text-duo-muted'
              }`}
            >
              <Icon className="w-5 h-5" strokeWidth={2.5} />
              {label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
