'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic,
  Square,
  Sparkles,
  RefreshCw,
  Award,
  AlertCircle,
  Volume2,
  BookOpen,
  Brain,
  ChevronRight,
  MessageSquare,
  Play,
  Pause,
  RotateCcw,
  Copy,
  Check,
  History,
  Trash2,
  TrendingUp,
  TrendingDown,
  Lightbulb,
  Clock,
  Radio,
  X,
} from 'lucide-react';

interface CoachingFeedback {
  transcript: string;
  summary?: string;
  overallScore: number;
  clarityScore: number;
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
}

interface PresetTopic {
  id: string;
  title: string;
  shortTitle: string;
  description: string;
  domain: string;
  targetSec: number;
}

const PRESET_TOPICS: PresetTopic[] = [
  {
    id: 'dns',
    title: 'Explain DNS in 60 Seconds',
    shortTitle: 'Explain DNS',
    description: 'Summarize how the Domain Name System translates web addresses to IP addresses for non-engineers.',
    domain: 'Systems',
    targetSec: 60,
  },
  {
    id: 'pitch',
    title: 'Elevator Pitch for an AI Startup',
    shortTitle: 'AI Startup Pitch',
    description: 'Persuade investors why your productivity product deserves a $500K pre-seed check.',
    domain: 'Pitching',
    targetSec: 60,
  },
  {
    id: 'quantum',
    title: 'Quantum Computing to a 10-Year Old',
    shortTitle: 'Quantum Basics',
    description: 'Use vivid everyday analogies to explain qubits and superposition simply and accurately.',
    domain: 'Science',
    targetSec: 60,
  },
  {
    id: 'conflict',
    title: 'Resolving Workplace Disagreements',
    shortTitle: 'Conflict (STAR)',
    description: 'Use the STAR technique to describe navigating a tough cross-team dispute.',
    domain: 'Interview',
    targetSec: 90,
  },
];

const MAX_RECORD_SECONDS = 120;
const MIN_RECORD_SECONDS = 2;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MIN_AUDIO_BYTES = 1024;
const MAX_TOPIC_LENGTH = 300;
const HISTORY_STORAGE_KEY = 'ai-speaker-coach:history:v1';
const MAX_HISTORY_ITEMS = 20;
const WAVE_BAR_COUNT = 14;
const PLAYBACK_RATES = [1, 1.25, 1.5] as const;

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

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
  return `${mins}:${remaining < 10 ? '0' : ''}${remaining}`;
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

function getScoreTone(score: number) {
  if (score >= 80) {
    return {
      label: 'Excellent Delivery',
      stroke: '#34d399',
      text: 'text-emerald-300',
      badgeBg: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
      bar: 'bg-emerald-400',
    };
  }
  if (score >= 60) {
    return {
      label: 'Solid Presentation',
      stroke: '#818cf8',
      text: 'text-indigo-300',
      badgeBg: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300',
      bar: 'bg-indigo-400',
    };
  }
  if (score >= 40) {
    return {
      label: 'Getting Stronger',
      stroke: '#fbbf24',
      text: 'text-amber-300',
      badgeBg: 'bg-amber-500/15 border-amber-500/30 text-amber-300',
      bar: 'bg-amber-400',
    };
  }
  return {
    label: 'Room for Polish',
    stroke: '#fb7185',
    text: 'text-rose-300',
    badgeBg: 'bg-rose-500/15 border-rose-500/30 text-rose-300',
    bar: 'bg-rose-400',
  };
}

function ScoreRing({ score }: { score: number }) {
  const size = 88;
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;
  const tone = getScoreTone(clamped);

  return (
    <div className="relative flex-shrink-0 w-[88px] h-[88px] flex items-center justify-center">
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(148,163,184,0.15)"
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
          style={{ transition: 'stroke-dashoffset 0.7s cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`text-2xl font-extrabold leading-none ${tone.text}`}>{clamped}</span>
        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider mt-0.5">
          / 100
        </span>
      </div>
    </div>
  );
}

export default function SpeakingCoachPage() {
  const [selectedTopicId, setSelectedTopicId] = useState<string>(PRESET_TOPICS[0].id);
  const [customTopic, setCustomTopic] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordDuration, setRecordDuration] = useState(0);
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioLevels, setAudioLevels] = useState<number[]>(() => Array(WAVE_BAR_COUNT).fill(10));
  const [analyzing, setAnalyzing] = useState(false);
  const [feedback, setFeedback] = useState<CoachingFeedback | null>(null);
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [activeAttemptTopic, setActiveAttemptTopic] = useState<string | null>(null);
  const [history, setHistory] = useState<PracticeAttempt[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  // Custom audio player state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackDuration, setPlaybackDuration] = useState(0);
  const [playbackRateIdx, setPlaybackRateIdx] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const isStartingRef = useRef(false);
  const isMountedRef = useRef(true);
  const latestRecordDurationRef = useRef(0);
  const feedbackTopRef = useRef<HTMLDivElement | null>(null);

  const selectedPreset = PRESET_TOPICS.find((t) => t.id === selectedTopicId) ?? PRESET_TOPICS[0];
  const isCustom = customTopic.trim().length > 0;
  const currentTopicDisplay = isCustom ? customTopic.trim() : selectedPreset.title;
  const currentTopicDescription = isCustom ? '' : selectedPreset.description;
  const currentTargetSec = isCustom ? 60 : selectedPreset.targetSec;

  // Load saved history from localStorage after mount (avoids hydration mismatch)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        setHistory(parsed.slice(0, MAX_HISTORY_ITEMS) as PracticeAttempt[]);
      }
    } catch {
      // Ignore storage access or parse errors.
    }
  }, []);

  const persistHistory = useCallback((next: PracticeAttempt[]) => {
    setHistory(next);
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota or private-mode errors.
    }
  }, []);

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
      setAudioLevels(Array(WAVE_BAR_COUNT).fill(10));
    }
  }, []);

  const revokeCurrentAudioUrl = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (isMountedRef.current) {
      setIsPlaying(false);
      setCurrentTime(0);
      setPlaybackDuration(0);
    }
  }, []);

  const stopStreamTracks = useCallback(() => {
    stopAudioMonitoring();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, [stopAudioMonitoring]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    setIsRecording(false);
    stopStreamTracks();
  }, [stopStreamTracks]);

  const discardRecording = useCallback(() => {
    revokeCurrentAudioUrl();
    setAudioUrl(null);
    setAudioBlob(null);
    setRecordDuration(0);
    setRecordedDuration(0);
    setLimitReached(false);
    setErrorMsg(null);
    latestRecordDurationRef.current = 0;
  }, [revokeCurrentAudioUrl]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // Ignore teardown errors.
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
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      audioContextRef.current = ctx;
      analyserRef.current = analyser;

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!analyserRef.current || !isMountedRef.current) return;
        analyserRef.current.getByteFrequencyData(data);
        const bars: number[] = [];
        const step = Math.max(1, Math.floor(data.length / WAVE_BAR_COUNT));
        for (let i = 0; i < WAVE_BAR_COUNT; i++) {
          let sum = 0;
          for (let j = 0; j < step; j++) {
            sum += data[Math.min(data.length - 1, i * step + j)] || 0;
          }
          const avg = sum / step;
          bars.push(Math.max(12, Math.min(100, Math.round((avg / 190) * 100))));
        }
        setAudioLevels(bars);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Visualizer is optional; never block recording if Web Audio fails.
    }
  };

  const startRecording = async () => {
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
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        if (!isMountedRef.current) return;
        setErrorMsg('Recording error occurred. Please try recording again.');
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
          setErrorMsg('Recording was empty or too short. Please record for at least 2 seconds.');
          return;
        }

        if (blob.size > MAX_AUDIO_BYTES) {
          setErrorMsg('Recording exceeded the 4 MB upload limit. Please try a shorter response.');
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
      startAudioMonitoring(stream);
    } catch (err) {
      console.error(err);
      stopStreamTracks();
      if (isMountedRef.current) {
        setErrorMsg('Microphone access denied or audio device not found. Please enable permissions.');
      }
    } finally {
      isStartingRef.current = false;
    }
  };

  const handleAnalyze = async () => {
    if (!audioBlob || analyzing) return;

    if (recordedDuration < MIN_RECORD_SECONDS || audioBlob.size < MIN_AUDIO_BYTES) {
      setErrorMsg('Please record at least 2 seconds of audio before requesting feedback.');
      return;
    }

    if (audioBlob.size > MAX_AUDIO_BYTES) {
      setErrorMsg('Recording exceeds the 4 MB upload limit. Please record a shorter response.');
      return;
    }

    if (audioElRef.current) {
      audioElRef.current.pause();
      setIsPlaying(false);
    }

    setAnalyzing(true);
    setErrorMsg(null);
    const submittedTopic = currentTopicDisplay.slice(0, MAX_TOPIC_LENGTH);
    const submittedDuration = recordedDuration;

    try {
      const formData = new FormData();
      const extension = getExtensionFromMimeType(audioBlob.type);
      formData.append('audio', audioBlob, `response.${extension}`);
      formData.append('topic', submittedTopic);
      if (currentTopicDescription) {
        formData.append('topicDescription', currentTopicDescription);
      }

      const res = await fetch('/api/analyze', {
        method: 'POST',
        body: formData,
      });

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
            ? 'Recording is too large for upload. Please try a shorter response (under 2 minutes).'
            : res.status === 429
            ? 'Rate limit reached. Please wait a moment and try again.'
            : `Failed to process audio feedback (HTTP ${res.status}).`;
        throw new Error(data?.error || fallbackMessage);
      }

      if (!data) {
        throw new Error('Received an invalid response from the coaching service.');
      }

      const newAttempt: PracticeAttempt = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: new Date().toISOString(),
        topic: submittedTopic,
        durationSec: submittedDuration,
        feedback: data,
      };

      setFeedback(data);
      setActiveAttemptId(newAttempt.id);
      setActiveAttemptTopic(submittedTopic);
      persistHistory([newAttempt, ...history].slice(0, MAX_HISTORY_ITEMS));

      if (window.innerWidth < 1024) {
        setTimeout(() => {
          feedbackTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    } catch (err) {
      console.error(err);
      setErrorMsg(err instanceof Error ? err.message : 'Error communicating with coach service.');
    } finally {
      if (isMountedRef.current) {
        setAnalyzing(false);
      }
    }
  };

  // Custom audio player controls
  const togglePlay = () => {
    const el = audioElRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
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
        // Ignore seek errors on unseekable blobs.
      }
    }
  };

  const cyclePlaybackRate = () => {
    const nextIdx = (playbackRateIdx + 1) % PLAYBACK_RATES.length;
    setPlaybackRateIdx(nextIdx);
    if (audioElRef.current) {
      audioElRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
    }
  };

  const handleCopyTranscript = async () => {
    if (!feedback?.transcript) return;
    try {
      await navigator.clipboard.writeText(feedback.transcript);
      setCopiedTranscript(true);
      setTimeout(() => setCopiedTranscript(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  };

  const loadAttempt = (attempt: PracticeAttempt) => {
    setFeedback(attempt.feedback);
    setActiveAttemptId(attempt.id);
    setActiveAttemptTopic(attempt.topic);
    feedbackTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const deleteAttempt = (id: string) => {
    const next = history.filter((item) => item.id !== id);
    persistHistory(next);
    if (activeAttemptId === id) {
      setActiveAttemptId(null);
    }
  };

  const clearHistory = () => {
    persistHistory([]);
    setActiveAttemptId(null);
  };

  // Compute score delta against previous attempt on the same topic
  const getDeltaForAttempt = (attempt: PracticeAttempt): number | null => {
    const idx = history.findIndex((h) => h.id === attempt.id);
    if (idx === -1) return null;
    const previousSameTopic = history.slice(idx + 1).find((h) => h.topic === attempt.topic);
    if (!previousSameTopic) return null;
    return attempt.feedback.overallScore - previousSameTopic.feedback.overallScore;
  };

  const activeAttempt = activeAttemptId ? history.find((h) => h.id === activeAttemptId) ?? null : null;
  const activeDelta = activeAttempt ? getDeltaForAttempt(activeAttempt) : null;

  const progressPct = Math.min(100, (recordDuration / MAX_RECORD_SECONDS) * 100);
  const effectiveDuration = playbackDuration > 0 ? playbackDuration : recordedDuration;
  const seekPct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const scoreTone = feedback ? getScoreTone(feedback.overallScore) : null;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 md:py-10 space-y-7">
      {/* Compact Studio Header */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.07] pb-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/10 border border-indigo-500/25 text-indigo-300 text-[11px] font-semibold tracking-wide uppercase">
            <Sparkles className="w-3 h-3" /> Powered by Gemini 3.8 Flash
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-100 to-indigo-300 bg-clip-text text-transparent">
            AI Speaking &amp; Knowledge Coach
          </h1>
          <p className="text-slate-400 text-xs sm:text-sm max-w-2xl">
            Pick a prompt, speak naturally, and get instant coaching on clarity, filler words, structure, and subject accuracy.
          </p>
        </div>

        {history.length > 0 && (
          <div className="flex items-center gap-3 self-start md:self-end bg-slate-900/70 border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs">
            <div className="text-center">
              <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Reps
              </span>
              <span className="text-sm font-bold text-white">{history.length}</span>
            </div>
            <div className="w-px h-7 bg-white/[0.08]" />
            <div className="text-center">
              <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Best
              </span>
              <span className="text-sm font-bold text-emerald-300">
                {Math.max(...history.map((h) => h.feedback.overallScore))}
              </span>
            </div>
            <div className="w-px h-7 bg-white/[0.08]" />
            <div className="text-center">
              <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Latest
              </span>
              <span className="text-sm font-bold text-indigo-300">
                {history[0].feedback.overallScore}
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Main Two-Column Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-7 items-start">
        {/* Left Sticky Studio Column */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          {/* 1. Topic Selector (Compact 2x2 Grid) */}
          <section className="bg-slate-900/80 backdrop-blur-sm border border-white/[0.08] rounded-2xl p-4 shadow-xl shadow-black/20 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-indigo-300 font-semibold text-xs uppercase tracking-wider">
                <BookOpen className="w-3.5 h-3.5" /> 1. Choose a Prompt
              </div>
              {isCustom && (
                <button
                  onClick={() => setCustomTopic('')}
                  className="text-[11px] text-slate-400 hover:text-slate-200 transition flex items-center gap-1"
                >
                  <X className="w-3 h-3" /> Clear custom
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRESET_TOPICS.map((t) => {
                const active = selectedTopicId === t.id && !isCustom;
                return (
                  <button
                    key={t.id}
                    onClick={() => {
                      setSelectedTopicId(t.id);
                      setCustomTopic('');
                    }}
                    disabled={isRecording}
                    className={`text-left p-2.5 rounded-xl border transition-all disabled:opacity-60 disabled:cursor-not-allowed ${
                      active
                        ? 'bg-indigo-600/20 border-indigo-400/70 text-white shadow-sm shadow-indigo-500/20'
                        : 'bg-slate-950/60 border-white/[0.07] text-slate-300 hover:border-white/[0.16] hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300 uppercase font-mono tracking-wide">
                        {t.domain}
                      </span>
                      <span className="text-[10px] text-slate-400 flex items-center gap-0.5 font-mono">
                        <Clock className="w-2.5 h-2.5" />
                        {t.targetSec}s
                      </span>
                    </div>
                    <p className="text-xs font-semibold leading-snug">{t.shortTitle}</p>
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              maxLength={MAX_TOPIC_LENGTH}
              disabled={isRecording}
              placeholder="Or type a custom prompt (e.g. REST vs GraphQL)..."
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              className="w-full bg-slate-950/80 border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/70 focus:border-indigo-500 disabled:opacity-60"
            />
          </section>

          {/* 2. Audio Capture & Active Prompt Cue */}
          <section
            className={`bg-slate-900/80 backdrop-blur-sm border rounded-2xl p-5 shadow-xl shadow-black/20 space-y-4 transition-colors ${
              isRecording ? 'border-rose-500/50 shadow-rose-950/30' : 'border-white/[0.08]'
            }`}
          >
            <div className="flex items-center justify-between text-xs pb-2.5 border-b border-white/[0.07]">
              <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-indigo-300">
                {isRecording ? (
                  <>
                    <Radio className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
                    <span className="text-rose-300">On Air</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" /> 2. Audio Studio
                  </>
                )}
              </span>
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <span className="text-slate-400 hidden sm:inline">Goal ~{currentTargetSec}s</span>
                <span
                  className={`px-2 py-0.5 rounded-md border ${
                    isRecording && recordDuration >= 100
                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-200'
                      : isRecording
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                      : 'bg-slate-800/80 border-white/[0.08] text-slate-300'
                  }`}
                >
                  {formatTime(recordDuration)} / {formatTime(MAX_RECORD_SECONDS)}
                </span>
              </div>
            </div>

            {/* Always-Visible Active Prompt Cue Card */}
            <div
              className={`p-3.5 rounded-xl border text-left transition-all ${
                isRecording
                  ? 'bg-rose-950/25 border-rose-500/40 ring-1 ring-rose-500/20'
                  : 'bg-slate-950/70 border-white/[0.08]'
              }`}
            >
              <span
                className={`text-[10px] font-bold uppercase tracking-wider block mb-1 ${
                  isRecording ? 'text-rose-300' : 'text-indigo-400'
                }`}
              >
                {isRecording ? 'Speak on this prompt' : 'Active Prompt'}
              </span>
              <p className="text-sm sm:text-[15px] text-white font-semibold leading-snug">
                {currentTopicDisplay}
              </p>
              {currentTopicDescription && (
                <p className="text-xs text-slate-300/90 mt-1 leading-relaxed">
                  {currentTopicDescription}
                </p>
              )}
            </div>

            {/* Progress Bar while recording */}
            {isRecording && (
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    recordDuration >= 105
                      ? 'bg-rose-500'
                      : recordDuration >= currentTargetSec
                      ? 'bg-amber-400'
                      : 'bg-indigo-400'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}

            {/* Mic Button + Live Visualizer */}
            <div className="flex flex-col items-center justify-center pt-2 pb-1 gap-4">
              <div className="relative">
                {isRecording && (
                  <div className="absolute inset-0 rounded-full bg-rose-500/25 animate-pulse-ring pointer-events-none" />
                )}
                <button
                  onClick={isRecording ? stopRecording : startRecording}
                  disabled={analyzing}
                  aria-label={isRecording ? 'Stop recording' : 'Start recording'}
                  className={`relative z-10 w-20 h-20 rounded-full flex flex-col items-center justify-center transition-all shadow-lg disabled:opacity-50 disabled:cursor-not-allowed ${
                    isRecording
                      ? 'bg-rose-600 hover:bg-rose-500 text-white ring-4 ring-rose-500/30 scale-105'
                      : 'bg-gradient-to-b from-indigo-500 to-indigo-600 hover:from-indigo-400 hover:to-indigo-500 text-white hover:scale-105 ring-4 ring-indigo-500/20'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="w-6 h-6 fill-white" />
                      <span className="text-[10px] mt-1 font-bold uppercase tracking-wider">Stop</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-6 h-6" />
                      <span className="text-[10px] mt-1 font-bold uppercase tracking-wider">Record</span>
                    </>
                  )}
                </button>
              </div>

              {/* Live Mic Level Bars */}
              {isRecording ? (
                <div className="flex items-center justify-center gap-1 h-8" aria-hidden="true">
                  {audioLevels.map((lvl, i) => (
                    <span
                      key={i}
                      className="w-1 rounded-full bg-gradient-to-t from-rose-500 to-indigo-300 transition-[height] duration-75"
                      style={{ height: `${Math.max(15, lvl)}%` }}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 text-center">
                  {limitReached && audioUrl
                    ? 'Reached the 2-minute limit. Review or analyze below.'
                    : audioUrl
                    ? 'Take captured! Preview your audio or get AI feedback.'
                    : `Tap Record and aim for ~${currentTargetSec} seconds.`}
                </p>
              )}
            </div>

            {/* Custom Duration-Aware Audio Player (fixes Chromium 0:00 bug) */}
            {audioUrl && !isRecording && (
              <div className="space-y-3 pt-3 border-t border-white/[0.08]">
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
                  onTimeUpdate={(e) => {
                    setCurrentTime(e.currentTarget.currentTime);
                  }}
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) {
                      setPlaybackDuration(dur);
                    }
                    e.currentTarget.playbackRate = PLAYBACK_RATES[playbackRateIdx];
                  }}
                  onDurationChange={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) {
                      setPlaybackDuration(dur);
                    }
                  }}
                />

                <div className="bg-slate-950/80 border border-white/[0.08] rounded-xl px-3 py-2.5 flex items-center gap-3">
                  <button
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'Pause recording' : 'Play recording'}
                    className="w-8 h-8 flex-shrink-0 rounded-full bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-indigo-200 flex items-center justify-center transition"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>

                  <div className="flex-1 min-w-0 flex items-center gap-2">
                    <span className="text-[11px] font-mono text-slate-300 w-9 text-right flex-shrink-0">
                      {formatTime(currentTime)}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, effectiveDuration)}
                      step={0.1}
                      value={Math.min(currentTime, Math.max(1, effectiveDuration))}
                      onChange={handleSeek}
                      aria-label="Seek audio"
                      className="studio-slider flex-1 w-full"
                      style={{
                        background: `linear-gradient(to right, #818cf8 0%, #818cf8 ${seekPct}%, rgba(148,163,184,0.22) ${seekPct}%, rgba(148,163,184,0.22) 100%)`,
                      }}
                    />
                    <span className="text-[11px] font-mono text-slate-400 w-9 flex-shrink-0">
                      {formatTime(effectiveDuration)}
                    </span>
                  </div>

                  <button
                    onClick={cyclePlaybackRate}
                    title="Change playback speed"
                    className="text-[10px] font-mono font-bold px-1.5 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 transition flex-shrink-0"
                  >
                    {PLAYBACK_RATES[playbackRateIdx]}x
                  </button>

                  <button
                    onClick={discardRecording}
                    disabled={analyzing}
                    title="Discard take"
                    aria-label="Discard recording"
                    className="text-slate-400 hover:text-rose-300 transition disabled:opacity-40 flex-shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  onClick={handleAnalyze}
                  disabled={analyzing}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 text-white text-sm rounded-xl font-semibold shadow-lg shadow-indigo-600/25 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {analyzing ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> Analyzing with Gemini...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" /> Get Instant Coaching Feedback
                    </>
                  )}
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 text-xs bg-rose-950/60 border border-rose-500/40 text-rose-200 rounded-xl flex items-start gap-2 text-left">
                <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-400 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </section>
        </div>

        {/* Right Results & History Column */}
        <div ref={feedbackTopRef} className="lg:col-span-7 space-y-5 scroll-mt-6">
          {!feedback && !analyzing && (
            <div className="border border-dashed border-white/[0.12] rounded-2xl flex flex-col items-center justify-center text-center p-8 sm:p-12 bg-slate-900/35 min-h-[380px]">
              <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center mb-4 text-indigo-300">
                <Brain className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-semibold text-slate-200">Ready for your next rep</h3>
              <p className="text-sm text-slate-400 mt-1.5 max-w-md">
                Record a short explanation on the left to receive a detailed breakdown of your delivery, fillers, structure, and accuracy.
              </p>
              <div className="grid grid-cols-3 gap-3 mt-7 w-full max-w-md text-left">
                {[
                  { step: '01', title: 'Pick prompt', sub: 'Preset or custom' },
                  { step: '02', title: 'Speak clearly', sub: 'Aim for 30–60s' },
                  { step: '03', title: 'Review & retry', sub: 'Track your score' },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="bg-slate-950/60 border border-white/[0.07] rounded-xl p-3"
                  >
                    <span className="text-[10px] font-mono font-bold text-indigo-400">
                      {item.step}
                    </span>
                    <p className="text-xs font-semibold text-slate-200 mt-0.5">{item.title}</p>
                    <p className="text-[11px] text-slate-500">{item.sub}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {analyzing && (
            <div className="min-h-[380px] border border-white/[0.08] rounded-2xl flex flex-col items-center justify-center text-center p-8 bg-slate-900/50 space-y-4">
              <div className="relative">
                <div className="w-16 h-16 rounded-full border-4 border-indigo-500/20 border-t-indigo-400 animate-spin" />
                <Sparkles className="w-6 h-6 text-indigo-300 absolute inset-0 m-auto animate-pulse" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-100">Evaluating your delivery…</h3>
                <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                  Checking vocal clarity, filler counts, structure, and factual accuracy against your prompt.
                </p>
              </div>
            </div>
          )}

          {feedback && !analyzing && scoreTone && (
            <div className="space-y-4 animate-fadeIn">
              {/* Overall Performance Banner with SVG Score Ring */}
              <div className="bg-gradient-to-br from-slate-900 via-slate-900/95 to-indigo-950/60 border border-white/[0.1] rounded-2xl p-5 sm:p-6 shadow-xl shadow-black/20 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="flex items-center gap-4">
                  <ScoreRing score={feedback.overallScore} />
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">
                        Overall Performance
                      </span>
                      {activeDelta !== null && (
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            activeDelta > 0
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                              : activeDelta < 0
                              ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                              : 'bg-slate-700/40 border-white/10 text-slate-300'
                          }`}
                        >
                          {activeDelta > 0 ? (
                            <TrendingUp className="w-3 h-3" />
                          ) : activeDelta < 0 ? (
                            <TrendingDown className="w-3 h-3" />
                          ) : null}
                          {activeDelta > 0 ? `+${activeDelta}` : activeDelta} vs previous
                        </span>
                      )}
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold text-white leading-tight">
                      {scoreTone.label}
                    </h2>
                    {activeAttemptTopic && (
                      <p className="text-[11px] text-slate-400">
                        Prompt: <span className="text-slate-300">{activeAttemptTopic}</span>
                      </p>
                    )}
                    {feedback.summary && (
                      <p className="text-xs text-slate-300/90 leading-relaxed max-w-lg pt-0.5">
                        {feedback.summary}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  onClick={startRecording}
                  disabled={isRecording}
                  className="self-start sm:self-center flex-shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-slate-100 transition disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Record Again
                </button>
              </div>

              {/* 4 Metric Cards with Progress Bars */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  {
                    label: 'Clarity',
                    value: `${feedback.clarityScore}%`,
                    pct: feedback.clarityScore,
                    icon: Volume2,
                    iconColor: 'text-sky-400',
                    barColor: getScoreTone(feedback.clarityScore).bar,
                  },
                  {
                    label: 'Fillers',
                    value: `${feedback.fillerWordsCount}`,
                    pct: Math.max(0, 100 - feedback.fillerWordsCount * 15),
                    icon: AlertCircle,
                    iconColor: 'text-amber-400',
                    barColor:
                      feedback.fillerWordsCount === 0
                        ? 'bg-emerald-400'
                        : feedback.fillerWordsCount <= 3
                        ? 'bg-amber-400'
                        : 'bg-rose-400',
                  },
                  {
                    label: 'Structure',
                    value: `${feedback.structureScore}%`,
                    pct: feedback.structureScore,
                    icon: Award,
                    iconColor: 'text-violet-400',
                    barColor: getScoreTone(feedback.structureScore).bar,
                  },
                  {
                    label: 'Accuracy',
                    value: `${feedback.knowledgeScore}%`,
                    pct: feedback.knowledgeScore,
                    icon: Brain,
                    iconColor: 'text-emerald-400',
                    barColor: getScoreTone(feedback.knowledgeScore).bar,
                  },
                ].map((metric) => {
                  const Icon = metric.icon;
                  return (
                    <div
                      key={metric.label}
                      className="bg-slate-900/80 border border-white/[0.08] p-3.5 rounded-xl space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-slate-400 uppercase font-semibold tracking-wide">
                          {metric.label}
                        </span>
                        <Icon className={`w-3.5 h-3.5 ${metric.iconColor}`} />
                      </div>
                      <span className="text-2xl font-bold text-slate-100 block leading-none">
                        {metric.value}
                      </span>
                      <div className="w-full h-1 rounded-full bg-white/[0.07] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${metric.barColor} transition-all duration-500`}
                          style={{ width: `${Math.max(4, Math.min(100, metric.pct))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Filler Words */}
              <div className="bg-slate-900/80 border border-white/[0.08] rounded-xl p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Fillers &amp; Hesitations
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono">
                    Total: {feedback.fillerWordsCount}
                  </span>
                </div>
                {feedback.fillerWordsDetected?.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {feedback.fillerWordsDetected.map((word, i) => (
                      <span
                        key={i}
                        className="text-xs font-medium px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200"
                      >
                        &ldquo;{word}&rdquo;
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" /> No notable filler words detected — clean delivery!
                  </p>
                )}
              </div>

              {/* Strengths & Areas to Polish */}
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="bg-slate-900/80 border border-white/[0.08] rounded-xl p-4">
                  <h4 className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" /> Core Strengths
                  </h4>
                  <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
                    {feedback.strengths?.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <ChevronRight className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="bg-slate-900/80 border border-white/[0.08] rounded-xl p-4">
                  <h4 className="text-[11px] font-bold text-rose-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-400" /> Areas to Polish
                  </h4>
                  <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
                    {feedback.improvements?.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <ChevronRight className="w-3.5 h-3.5 text-rose-400 flex-shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Example Opening */}
              {feedback.exampleOpening && (
                <div className="bg-indigo-950/35 border border-indigo-500/25 rounded-xl p-4 space-y-1.5">
                  <h4 className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5" /> How to Open Next Time
                  </h4>
                  <p className="text-xs sm:text-[13px] text-indigo-100/95 leading-relaxed italic">
                    &ldquo;{feedback.exampleOpening}&rdquo;
                  </p>
                </div>
              )}

              {/* Actionable Next Steps */}
              {feedback.actionableTips?.length > 0 && (
                <div className="bg-slate-900/80 border border-white/[0.08] rounded-xl p-4 space-y-2.5">
                  <h4 className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Actionable Next Steps
                  </h4>
                  <div className="space-y-2">
                    {feedback.actionableTips.map((tip, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2.5 text-xs text-slate-200 bg-slate-950/65 p-3 rounded-lg border border-white/[0.06] leading-relaxed"
                      >
                        <span className="w-5 h-5 flex-shrink-0 rounded-full bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 text-[10px] font-bold flex items-center justify-center mt-0.5">
                          {idx + 1}
                        </span>
                        <span>{tip}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Speech Transcript */}
              {feedback.transcript && (
                <div className="bg-slate-900/60 border border-white/[0.08] rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-bold text-slate-300 text-[11px] uppercase tracking-wider">
                      <MessageSquare className="w-3.5 h-3.5 text-indigo-400" /> Speech Transcript
                    </span>
                    <button
                      onClick={handleCopyTranscript}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 transition"
                    >
                      {copiedTranscript ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-300">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-xs italic text-slate-300 leading-relaxed">
                    &ldquo;{feedback.transcript}&rdquo;
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Recent Attempts History (localStorage) */}
          {history.length > 0 && (
            <section className="bg-slate-900/60 border border-white/[0.08] rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-indigo-400" /> Recent Attempts
                  <span className="text-[10px] font-normal text-slate-500 lowercase">
                    (saved in browser)
                  </span>
                </h3>
                <button
                  onClick={clearHistory}
                  className="text-[11px] text-slate-500 hover:text-rose-300 transition"
                >
                  Clear all
                </button>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {history.slice(0, 6).map((attempt) => {
                  const tone = getScoreTone(attempt.feedback.overallScore);
                  const delta = getDeltaForAttempt(attempt);
                  const isActive = attempt.id === activeAttemptId;
                  return (
                    <div
                      key={attempt.id}
                      className={`py-2.5 first:pt-1 last:pb-0 flex items-center gap-3 rounded-lg transition ${
                        isActive ? 'bg-indigo-500/10 px-2 -mx-2' : ''
                      }`}
                    >
                      <button
                        onClick={() => loadAttempt(attempt)}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left group"
                      >
                        <span
                          className={`w-10 h-9 flex-shrink-0 rounded-lg border text-sm font-bold flex items-center justify-center ${tone.badgeBg}`}
                        >
                          {attempt.feedback.overallScore}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-slate-200 truncate group-hover:text-white transition">
                            {attempt.topic}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                            <span>{formatTime(attempt.durationSec)}</span>
                            <span>•</span>
                            <span>{attempt.feedback.fillerWordsCount} fillers</span>
                            <span>•</span>
                            <span>{formatRelativeDate(attempt.createdAt)}</span>
                          </div>
                        </div>
                        {delta !== null && delta !== 0 && (
                          <span
                            className={`text-[11px] font-mono font-semibold flex-shrink-0 ${
                              delta > 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </span>
                        )}
                      </button>
                      <button
                        onClick={() => deleteAttempt(attempt.id)}
                        title="Remove attempt"
                        aria-label="Remove attempt"
                        className="text-slate-600 hover:text-rose-300 transition p-1 flex-shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
