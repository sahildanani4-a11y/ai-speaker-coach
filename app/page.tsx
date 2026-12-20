'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic,
  Square,
  ArrowRight,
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
  index: string;
  title: string;
  description: string;
  domain: string;
  targetSec: number;
}

const PRESET_TOPICS: PresetTopic[] = [
  {
    id: 'dns',
    index: '01',
    title: 'Explain DNS in 60 Seconds',
    description:
      'Summarize how the Domain Name System translates human-readable web addresses into IP addresses for non-engineers.',
    domain: 'SYSTEMS',
    targetSec: 60,
  },
  {
    id: 'pitch',
    index: '02',
    title: 'Elevator Pitch for an AI Startup',
    description:
      'Persuade investors why your productivity product deserves a $500K pre-seed check.',
    domain: 'PITCHING',
    targetSec: 60,
  },
  {
    id: 'quantum',
    index: '03',
    title: 'Quantum Computing to a 10-Year-Old',
    description:
      'Use vivid everyday analogies to explain qubits and superposition simply and accurately.',
    domain: 'SCIENCE',
    targetSec: 60,
  },
  {
    id: 'conflict',
    index: '04',
    title: 'Resolving Workplace Disagreements',
    description:
      'Use the STAR technique to describe navigating a tough cross-team dispute.',
    domain: 'INTERVIEW',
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
const WAVE_BAR_COUNT = 22;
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
  return `${mins < 10 ? '0' : ''}${mins}:${remaining < 10 ? '0' : ''}${remaining}`;
}

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getScoreTone(score: number) {
  if (score >= 80) {
    return {
      label: 'Commanding delivery.',
      stroke: '#4CC38A',
      text: 'text-[#4CC38A]',
      bar: '#4CC38A',
      chip: 'border-[#4CC38A]/30 bg-[#4CC38A]/10 text-[#4CC38A]',
    };
  }
  if (score >= 60) {
    return {
      label: 'Sharp & composed.',
      stroke: '#F0A854',
      text: 'text-[#F0A854]',
      bar: '#F0A854',
      chip: 'border-[#F0A854]/30 bg-[#F0A854]/10 text-[#F0A854]',
    };
  }
  if (score >= 40) {
    return {
      label: 'Taking clear shape.',
      stroke: '#E59A4B',
      text: 'text-[#E59A4B]',
      bar: '#E59A4B',
      chip: 'border-[#E59A4B]/30 bg-[#E59A4B]/10 text-[#E59A4B]',
    };
  }
  return {
    label: 'Room for polish.',
    stroke: '#E56868',
    text: 'text-[#E56868]',
    bar: '#E56868',
    chip: 'border-[#E56868]/30 bg-[#E56868]/10 text-[#E56868]',
  };
}

function ScoreArc({ score }: { score: number }) {
  const size = 96;
  const strokeWidth = 5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;
  const tone = getScoreTone(clamped);

  return (
    <div className="relative flex-shrink-0 w-24 h-24 flex items-center justify-center">
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(244,241,234,0.1)"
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
          style={{ transition: 'stroke-dashoffset 0.8s cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-2xl font-medium tracking-tight text-alabaster leading-none">
          {clamped}
        </span>
        <span className="font-mono text-[9px] text-stone-dim uppercase tracking-[0.16em] mt-1">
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
  const [audioLevels, setAudioLevels] = useState<number[]>(() => Array(WAVE_BAR_COUNT).fill(8));
  const [analyzing, setAnalyzing] = useState(false);
  const [feedback, setFeedback] = useState<CoachingFeedback | null>(null);
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [activeAttemptTopic, setActiveAttemptTopic] = useState<string | null>(null);
  const [history, setHistory] = useState<PracticeAttempt[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  // Custom tape-deck audio player state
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
  const critiqueStageRef = useRef<HTMLDivElement | null>(null);

  const selectedPreset = PRESET_TOPICS.find((t) => t.id === selectedTopicId) ?? PRESET_TOPICS[0];
  const isCustom = customTopic.trim().length > 0;
  const currentTopicDisplay = isCustom ? customTopic.trim() : selectedPreset.title;
  const currentTopicDescription = isCustom ? '' : selectedPreset.description;
  const currentTargetSec = isCustom ? 60 : selectedPreset.targetSec;

  // Load history cleanly after mount to prevent hydration mismatches
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        setHistory(parsed.slice(0, MAX_HISTORY_ITEMS) as PracticeAttempt[]);
      }
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const persistHistory = useCallback((next: PracticeAttempt[]) => {
    setHistory(next);
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota/private-mode errors.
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
      setAudioLevels(Array(WAVE_BAR_COUNT).fill(8));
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
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.7;
      source.connect(analyser);

      audioContextRef.current = ctx;
      analyserRef.current = analyser;

      const data = new Uint8Array(analyser.frequencyBinCount);
      const half = Math.floor(WAVE_BAR_COUNT / 2);

      const tick = () => {
        if (!analyserRef.current || !isMountedRef.current) return;
        analyserRef.current.getByteFrequencyData(data);

        // Build symmetrical center-weighted broadcast VU meter
        const rawHalf: number[] = [];
        const step = Math.max(1, Math.floor((data.length * 0.65) / half));
        for (let i = 0; i < half; i++) {
          let sum = 0;
          for (let j = 0; j < step; j++) {
            sum += data[Math.min(data.length - 1, i * step + j)] || 0;
          }
          const avg = sum / step;
          rawHalf.push(Math.max(10, Math.min(100, Math.round((avg / 185) * 100))));
        }

        const mirrored = [...rawHalf.slice().reverse(), ...rawHalf];
        setAudioLevels(mirrored);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Visualizer is decorative; never block recording.
    }
  };

  const startRecording = async () => {
    if (analyzing || isStartingRef.current || isRecording) return;

    if (
      typeof window === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg(
        'Audio recording is not supported in this browser. Try Chrome, Edge, Firefox, or Safari.'
      );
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
          setErrorMsg('Recording was empty or too short. Please speak for at least 2 seconds.');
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
      startAudioMonitoring(stream);
    } catch (err) {
      console.error(err);
      stopStreamTracks();
      if (isMountedRef.current) {
        setErrorMsg('Microphone access denied or audio device not found. Enable permissions and retry.');
      }
    } finally {
      isStartingRef.current = false;
    }
  };

  const handleAnalyze = async () => {
    if (!audioBlob || analyzing) return;

    if (recordedDuration < MIN_RECORD_SECONDS || audioBlob.size < MIN_AUDIO_BYTES) {
      setErrorMsg('Please record at least 2 seconds before requesting feedback.');
      return;
    }

    if (audioBlob.size > MAX_AUDIO_BYTES) {
      setErrorMsg('Recording exceeds the 4 MB upload limit. Please record a shorter take.');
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
            ? 'Recording is too large for upload. Keep takes under 2 minutes.'
            : res.status === 429
            ? 'Rate limit reached. Wait a moment and try again.'
            : `Unable to analyze audio (HTTP ${res.status}).`;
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
          critiqueStageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  // Audio player handlers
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
    critiqueStageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const deleteAttempt = (id: string) => {
    persistHistory(history.filter((item) => item.id !== id));
    if (activeAttemptId === id) {
      setActiveAttemptId(null);
    }
  };

  const clearHistory = () => {
    persistHistory([]);
    setActiveAttemptId(null);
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

  const progressPct = Math.min(100, (recordDuration / MAX_RECORD_SECONDS) * 100);
  const effectiveDuration = playbackDuration > 0 ? playbackDuration : recordedDuration;
  const seekPct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const scoreTone = feedback ? getScoreTone(feedback.overallScore) : null;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Editorial Masthead */}
      <header className="border-b border-white/[0.07]">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-2 h-2 rounded-full flex-shrink-0 transition-colors ${
                isRecording ? 'bg-tally animate-pulse' : 'bg-copper'
              }`}
            />
            <span className="font-serif text-2xl tracking-[-0.02em] text-alabaster leading-none">
              Articulate
            </span>
            <span className="hidden sm:inline-block h-3.5 w-px bg-white/[0.12]" />
            <span className="hidden sm:inline-block font-mono text-[10px] tracking-[0.16em] uppercase text-stone-dim truncate">
              Speaking &amp; Knowledge Studio
            </span>
          </div>

          <div className="flex items-center gap-5 sm:gap-6 flex-shrink-0">
            {history.length > 0 && (
              <div className="hidden md:flex items-center gap-5 font-mono text-[11px]">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-stone-dim text-[9px] tracking-[0.14em] uppercase">Reps</span>
                  <span className="text-alabaster font-medium">{history.length}</span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-stone-dim text-[9px] tracking-[0.14em] uppercase">Best</span>
                  <span className="text-[#4CC38A] font-medium">
                    {Math.max(...history.map((h) => h.feedback.overallScore))}
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-stone-dim text-[9px] tracking-[0.14em] uppercase">Last</span>
                  <span className="text-copper-soft font-medium">
                    {history[0].feedback.overallScore}
                  </span>
                </div>
              </div>
            )}
            <span className="font-mono text-[10px] tracking-[0.14em] uppercase text-stone-muted border border-white/[0.09] bg-surface-1 px-2.5 py-1 rounded-md">
              Gemini 3.8 Flash
            </span>
          </div>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-5 sm:px-8 py-8 lg:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* LEFT RAIL: Microphone Desk (Sticky on desktop) */}
          <aside className="lg:col-span-5 lg:sticky lg:top-8 space-y-6">
            {/* Editorial Prompt Index — Hairline rows instead of card soup */}
            <section className="space-y-2">
              <div className="flex items-center justify-between px-1 pb-1">
                <span className="font-mono text-[10px] tracking-[0.18em] uppercase text-stone-dim">
                  [ 01 // Select Prompt ]
                </span>
                {isCustom && (
                  <button
                    onClick={() => setCustomTopic('')}
                    className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-copper hover:text-copper-soft transition"
                  >
                    <X className="w-3 h-3" /> Reset
                  </button>
                )}
              </div>

              <div className="border-t border-white/[0.08] divide-y divide-white/[0.06]">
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
                      className={`w-full group flex items-center gap-3.5 py-3 px-2.5 text-left transition-colors relative disabled:opacity-50 disabled:cursor-not-allowed ${
                        active ? 'bg-surface-1/90' : 'hover:bg-white/[0.025]'
                      }`}
                    >
                      <span
                        className={`absolute left-0 top-2 bottom-2 w-[2px] rounded-full transition-opacity ${
                          active ? 'bg-copper opacity-100' : 'opacity-0'
                        }`}
                      />
                      <span
                        className={`font-mono text-[11px] w-6 flex-shrink-0 transition-colors ${
                          active ? 'text-copper' : 'text-stone-dim group-hover:text-stone-muted'
                        }`}
                      >
                        {t.index}
                      </span>
                      <span
                        className={`flex-1 text-[13px] font-medium leading-snug transition-colors ${
                          active ? 'text-alabaster' : 'text-stone-muted group-hover:text-alabaster'
                        }`}
                      >
                        {t.title}
                      </span>
                      <span className="font-mono text-[10px] tracking-[0.08em] text-stone-dim flex-shrink-0">
                        {t.targetSec}s
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Minimal Underline Custom Prompt Input */}
              <div className="pt-2 px-1">
                <input
                  type="text"
                  maxLength={MAX_TOPIC_LENGTH}
                  disabled={isRecording}
                  placeholder="Or write a custom prompt — e.g. REST vs GraphQL…"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  className="w-full bg-transparent border-b border-white/[0.12] focus:border-copper py-2 text-[13px] text-alabaster placeholder-stone-dim focus:outline-none transition-colors disabled:opacity-50"
                />
              </div>
            </section>

            {/* Acoustic Recorder Deck */}
            <section
              className={`rounded-2xl bg-surface-1 border transition-colors duration-300 overflow-hidden ${
                isRecording
                  ? 'border-tally/50 shadow-[0_0_60px_-20px_rgba(229,72,77,0.35)]'
                  : 'border-white/[0.08]'
              }`}
            >
              {/* Deck Telemetry Strip */}
              <div className="flex items-center justify-between px-5 py-3 border-b border-white/[0.06] bg-surface-2/50">
                <span className="inline-flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] uppercase">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isRecording ? 'bg-tally animate-pulse' : 'bg-stone-dim'
                    }`}
                  />
                  <span className={isRecording ? 'text-tally' : 'text-stone-muted'}>
                    {isRecording ? 'On Air · Recording' : 'Standby · Mic Deck'}
                  </span>
                </span>
                <span className="font-mono text-xs tabular-nums">
                  <span className={isRecording ? 'text-alabaster' : 'text-stone-muted'}>
                    {formatTime(recordDuration)}
                  </span>
                  <span className="text-stone-dim"> / {formatTime(MAX_RECORD_SECONDS)}</span>
                </span>
              </div>

              {/* Elapsed Recording Hairline */}
              <div className="w-full h-[2px] bg-white/[0.04]">
                <div
                  className={`h-full transition-all duration-300 ${
                    !isRecording
                      ? 'w-0 bg-copper'
                      : recordDuration >= 105
                      ? 'bg-tally'
                      : recordDuration >= currentTargetSec
                      ? 'bg-copper'
                      : 'bg-alabaster'
                  }`}
                  style={{ width: isRecording ? `${progressPct}%` : '0%' }}
                />
              </div>

              <div className="p-5 sm:p-6 space-y-6">
                {/* Cue Sheet — Big Editorial Serif Prompt */}
                <div
                  className={`rounded-xl p-4 border transition-colors ${
                    isRecording
                      ? 'bg-tally/[0.06] border-tally/25'
                      : 'bg-surface-2/60 border-white/[0.06]'
                  }`}
                >
                  <span
                    className={`block font-mono text-[9px] tracking-[0.18em] uppercase mb-1.5 ${
                      isRecording ? 'text-tally' : 'text-copper'
                    }`}
                  >
                    {isRecording ? 'Active Cue — Speak Now' : `Cue Sheet · Target ${currentTargetSec}s`}
                  </span>
                  <p className="font-serif text-[22px] sm:text-2xl text-alabaster leading-[1.15] tracking-[-0.01em]">
                    {currentTopicDisplay}
                  </p>
                  {currentTopicDescription && (
                    <p className="text-xs text-stone-muted mt-2 leading-relaxed">
                      {currentTopicDescription}
                    </p>
                  )}
                </div>

                {/* Tactile Studio Mic Centerpiece + Symmetrical VU Meter */}
                <div className="flex flex-col items-center justify-center gap-5 py-1">
                  <div className="relative flex items-center justify-center">
                    <div
                      className={`absolute w-28 h-28 rounded-full border transition-colors ${
                        isRecording
                          ? 'border-tally/35 animate-pulse-ring'
                          : 'border-white/[0.06]'
                      }`}
                    />
                    <button
                      onClick={isRecording ? stopRecording : startRecording}
                      disabled={analyzing}
                      aria-label={isRecording ? 'Stop recording' : 'Start recording'}
                      className={`relative z-10 w-20 h-20 rounded-full flex items-center justify-center transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed ${
                        isRecording
                          ? 'bg-tally hover:bg-[#d63e43] text-white scale-105 shadow-[0_0_28px_rgba(229,72,77,0.45)]'
                          : 'bg-alabaster hover:bg-white text-obsidian hover:scale-105 shadow-[0_8px_30px_rgba(0,0,0,0.45)]'
                      }`}
                    >
                      {isRecording ? (
                        <Square className="w-6 h-6 fill-white" />
                      ) : (
                        <Mic className="w-6 h-6" strokeWidth={1.85} />
                      )}
                    </button>
                  </div>

                  {/* Symmetrical Live VU Meter */}
                  <div className="w-full flex flex-col items-center gap-2">
                    <div
                      className="flex items-center justify-center gap-[3px] h-7 w-full max-w-[260px]"
                      aria-hidden="true"
                    >
                      {audioLevels.map((lvl, i) => (
                        <span
                          key={i}
                          className={`w-[3px] rounded-full transition-[height,background-color] duration-75 ${
                            isRecording
                              ? lvl > 65
                                ? 'bg-tally'
                                : 'bg-copper'
                              : 'bg-white/[0.12]'
                          }`}
                          style={{
                            height: isRecording ? `${Math.max(14, lvl)}%` : '14%',
                          }}
                        />
                      ))}
                    </div>
                    <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-stone-dim">
                      {isRecording
                        ? 'Tap square to finish take'
                        : limitReached && audioUrl
                        ? '2-minute cap reached — review take'
                        : audioUrl
                        ? 'Take captured — ready to analyze'
                        : 'Tap mic to start speaking'}
                    </span>
                  </div>
                </div>

                {/* Custom Tape Deck Playback + Analyze CTA */}
                {audioUrl && !isRecording && (
                  <div className="space-y-3 pt-4 border-t border-white/[0.06] animate-reveal">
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

                    <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-surface-2 border border-white/[0.07]">
                      <button
                        onClick={togglePlay}
                        aria-label={isPlaying ? 'Pause recording' : 'Play recording'}
                        className="w-7 h-7 flex-shrink-0 rounded-full bg-alabaster text-obsidian hover:bg-white flex items-center justify-center transition"
                      >
                        {isPlaying ? (
                          <Pause className="w-3 h-3 fill-obsidian" />
                        ) : (
                          <Play className="w-3 h-3 fill-obsidian ml-0.5" />
                        )}
                      </button>

                      <span className="font-mono text-[11px] tabular-nums text-alabaster w-10 flex-shrink-0">
                        {formatTime(currentTime)}
                      </span>

                      <input
                        type="range"
                        min={0}
                        max={Math.max(1, effectiveDuration)}
                        step={0.1}
                        value={Math.min(currentTime, Math.max(1, effectiveDuration))}
                        onChange={handleSeek}
                        aria-label="Seek recording"
                        className="studio-slider flex-1 w-full"
                        style={{
                          background: `linear-gradient(to right, #E59A4B 0%, #E59A4B ${seekPct}%, rgba(244,241,234,0.14) ${seekPct}%, rgba(244,241,234,0.14) 100%)`,
                        }}
                      />

                      <span className="font-mono text-[11px] tabular-nums text-stone-dim w-10 text-right flex-shrink-0">
                        {formatTime(effectiveDuration)}
                      </span>

                      <button
                        onClick={cyclePlaybackRate}
                        title="Playback speed"
                        className="font-mono text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-stone-muted hover:text-alabaster transition flex-shrink-0"
                      >
                        {PLAYBACK_RATES[playbackRateIdx]}×
                      </button>

                      <button
                        onClick={discardRecording}
                        disabled={analyzing}
                        title="Discard take"
                        aria-label="Discard recording"
                        className="text-stone-dim hover:text-tally transition disabled:opacity-40 flex-shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      onClick={handleAnalyze}
                      disabled={analyzing}
                      className="w-full h-11 rounded-xl bg-alabaster hover:bg-white text-obsidian font-medium text-sm flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed group"
                    >
                      {analyzing ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Analyzing delivery…</span>
                        </>
                      ) : (
                        <>
                          <span>Analyze Delivery</span>
                          <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                        </>
                      )}
                    </button>
                  </div>
                )}

                {errorMsg && (
                  <div className="p-3 text-xs rounded-xl bg-tally/10 border border-tally/30 text-[#F5A8A8] flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 text-tally mt-0.5" />
                    <span className="leading-relaxed">{errorMsg}</span>
                  </div>
                )}
              </div>
            </section>
          </aside>

          {/* RIGHT STAGE: Editorial Critique Sheet */}
          <section ref={critiqueStageRef} className="lg:col-span-7 space-y-8 scroll-mt-8">
            {/* Empty State — Calm Editorial Canvas */}
            {!feedback && !analyzing && (
              <div className="rounded-2xl border border-white/[0.08] bg-surface-1/50 p-8 sm:p-12 lg:min-h-[520px] flex flex-col justify-between">
                <div className="space-y-4 max-w-lg">
                  <span className="font-mono text-[10px] tracking-[0.18em] uppercase text-copper">
                    [ 02 // Critique Sheet ]
                  </span>
                  <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] text-alabaster leading-[1.03] tracking-[-0.025em]">
                    Step up to the mic,{' '}
                    <span className="italic text-stone-muted">think out loud.</span>
                  </h1>
                  <p className="text-sm text-stone-muted leading-relaxed pt-1">
                    Speak naturally for 30–60 seconds on any prompt. You&apos;ll get an honest, executive-grade breakdown of clarity, filler habits, narrative structure, and factual accuracy.
                  </p>
                </div>

                <div className="mt-12 pt-6 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-3 gap-6">
                  {[
                    {
                      num: '01',
                      title: 'Choose a cue',
                      desc: 'Pick a preset prompt or enter your own topic.',
                    },
                    {
                      num: '02',
                      title: 'Record your take',
                      desc: 'Live levels confirm your mic. Up to 2 minutes.',
                    },
                    {
                      num: '03',
                      title: 'Sharpen & repeat',
                      desc: 'Compare scores across reps in your session log.',
                    },
                  ].map((step) => (
                    <div key={step.num} className="space-y-1.5">
                      <span className="font-mono text-[10px] tracking-[0.16em] text-copper">
                        {step.num}
                      </span>
                      <p className="text-sm font-medium text-alabaster">{step.title}</p>
                      <p className="text-xs text-stone-dim leading-relaxed">{step.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Analyzing State — Acoustic Pulse */}
            {analyzing && (
              <div className="rounded-2xl border border-white/[0.08] bg-surface-1/60 p-10 lg:min-h-[520px] flex flex-col items-center justify-center text-center gap-6">
                <div className="flex items-center gap-1.5 h-10" aria-hidden="true">
                  {[0, 0.14, 0.28, 0.42, 0.28, 0.14, 0].map((delay, idx) => (
                    <span
                      key={idx}
                      className="w-1 h-full rounded-full bg-copper animate-eq-wave"
                      style={{ animationDelay: `${delay}s` }}
                    />
                  ))}
                </div>
                <div className="space-y-2">
                  <h2 className="font-serif italic text-3xl text-alabaster">
                    Listening carefully…
                  </h2>
                  <p className="text-xs text-stone-muted max-w-xs mx-auto leading-relaxed">
                    Scoring clarity, counting true fillers, checking structure, and verifying facts against your prompt.
                  </p>
                </div>
              </div>
            )}

            {/* Active Critique Report — Magazine Layout */}
            {feedback && !analyzing && scoreTone && (
              <article className="space-y-7 animate-reveal">
                {/* Verdict Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-7 border-b border-white/[0.08]">
                  <div className="flex items-center gap-5">
                    <ScoreArc score={feedback.overallScore} />
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-[10px] tracking-[0.16em] uppercase text-stone-dim">
                          Assessment
                        </span>
                        {activeDelta !== null && (
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                              activeDelta > 0
                                ? 'border-[#4CC38A]/30 bg-[#4CC38A]/10 text-[#4CC38A]'
                                : activeDelta < 0
                                ? 'border-[#E56868]/30 bg-[#E56868]/10 text-[#E56868]'
                                : 'border-white/10 bg-white/[0.05] text-stone-muted'
                            }`}
                          >
                            {activeDelta > 0 ? (
                              <TrendingUp className="w-3 h-3" />
                            ) : activeDelta < 0 ? (
                              <TrendingDown className="w-3 h-3" />
                            ) : null}
                            {activeDelta > 0 ? `+${activeDelta}` : activeDelta} vs last
                          </span>
                        )}
                      </div>
                      <h2 className="font-serif italic text-3xl sm:text-4xl text-alabaster leading-none tracking-[-0.02em]">
                        {scoreTone.label}
                      </h2>
                      {activeAttemptTopic && (
                        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-stone-dim pt-1">
                          {activeAttemptTopic}
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={startRecording}
                    disabled={isRecording}
                    className="self-start sm:self-center flex-shrink-0 inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] px-3.5 py-2 rounded-lg border border-white/[0.12] hover:border-copper/60 text-alabaster hover:text-copper-soft bg-surface-1 transition disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> New Take
                  </button>
                </div>

                {/* Executive Summary */}
                {feedback.summary && (
                  <p className="text-[15px] text-alabaster/90 leading-relaxed max-w-2xl">
                    {feedback.summary}
                  </p>
                )}

                {/* Unified 4-Column Hairline Telemetry Strip */}
                <div className="rounded-xl border border-white/[0.08] bg-surface-1 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07] overflow-hidden">
                  {[
                    {
                      label: 'Clarity',
                      display: `${feedback.clarityScore}`,
                      suffix: '%',
                      pct: feedback.clarityScore,
                      color: getScoreTone(feedback.clarityScore).bar,
                    },
                    {
                      label: 'Fillers',
                      display: `${feedback.fillerWordsCount}`,
                      suffix: '',
                      pct: Math.max(0, 100 - feedback.fillerWordsCount * 14),
                      color:
                        feedback.fillerWordsCount === 0
                          ? '#4CC38A'
                          : feedback.fillerWordsCount <= 3
                          ? '#F0A854'
                          : '#E56868',
                    },
                    {
                      label: 'Structure',
                      display: `${feedback.structureScore}`,
                      suffix: '%',
                      pct: feedback.structureScore,
                      color: getScoreTone(feedback.structureScore).bar,
                    },
                    {
                      label: 'Accuracy',
                      display: `${feedback.knowledgeScore}`,
                      suffix: '%',
                      pct: feedback.knowledgeScore,
                      color: getScoreTone(feedback.knowledgeScore).bar,
                    },
                  ].map((m) => (
                    <div key={m.label} className="p-4 sm:p-5 space-y-2.5">
                      <span className="block font-mono text-[10px] tracking-[0.16em] uppercase text-stone-dim">
                        {m.label}
                      </span>
                      <div className="font-mono text-2xl sm:text-[28px] font-medium text-alabaster tracking-tight leading-none">
                        {m.display}
                        {m.suffix && (
                          <span className="text-sm text-stone-dim font-normal ml-0.5">
                            {m.suffix}
                          </span>
                        )}
                      </div>
                      <div className="w-full h-[2px] bg-white/[0.07] rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-700"
                          style={{
                            width: `${Math.max(5, Math.min(100, m.pct))}%`,
                            backgroundColor: m.color,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Fillers Band */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 py-4 border-y border-white/[0.07]">
                  <span className="font-mono text-[10px] tracking-[0.16em] uppercase text-stone-dim sm:w-36 flex-shrink-0">
                    Filler Habits ({feedback.fillerWordsCount})
                  </span>
                  {feedback.fillerWordsDetected?.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {feedback.fillerWordsDetected.map((word, i) => (
                        <span
                          key={i}
                          className="font-mono text-xs px-2.5 py-1 rounded-md border border-copper/25 bg-copper/[0.08] text-copper-soft"
                        >
                          &ldquo;{word}&rdquo;
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#4CC38A]">
                      <Check className="w-3.5 h-3.5" /> Clean delivery — no notable filler habits.
                    </span>
                  )}
                </div>

                {/* Strengths vs Improvements — Open Two-Column Editorial Grid */}
                <div className="grid sm:grid-cols-2 gap-8">
                  <div className="space-y-3">
                    <h3 className="font-mono text-[10px] tracking-[0.18em] uppercase text-[#4CC38A] flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A]" />
                      What Worked
                    </h3>
                    <ul className="space-y-2.5 text-[13px] text-alabaster/85 leading-relaxed">
                      {feedback.strengths?.map((item, idx) => (
                        <li key={idx} className="pl-3.5 relative">
                          <span className="absolute left-0 top-2 w-1 h-1 rounded-full bg-[#4CC38A]/60" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-3 sm:border-l sm:border-white/[0.07] sm:pl-8">
                    <h3 className="font-mono text-[10px] tracking-[0.18em] uppercase text-[#E56868] flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#E56868]" />
                      To Sharpen
                    </h3>
                    <ul className="space-y-2.5 text-[13px] text-alabaster/85 leading-relaxed">
                      {feedback.improvements?.map((item, idx) => (
                        <li key={idx} className="pl-3.5 relative">
                          <span className="absolute left-0 top-2 w-1 h-1 rounded-full bg-[#E56868]/60" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Director's Cue — Italic Serif Blockquote */}
                {feedback.exampleOpening && (
                  <blockquote className="border-l-2 border-copper pl-5 py-1 space-y-2">
                    <span className="block font-mono text-[10px] tracking-[0.18em] uppercase text-copper">
                      Suggested Opening Line
                    </span>
                    <p className="font-serif italic text-xl sm:text-[23px] text-alabaster leading-snug tracking-[-0.01em]">
                      &ldquo;{feedback.exampleOpening}&rdquo;
                    </p>
                  </blockquote>
                )}

                {/* Actionable Next Steps — Numbered Editorial List */}
                {feedback.actionableTips?.length > 0 && (
                  <div className="space-y-3 pt-2">
                    <h3 className="font-mono text-[10px] tracking-[0.18em] uppercase text-stone-dim">
                      Next Rep Drills
                    </h3>
                    <div className="border-t border-white/[0.08] divide-y divide-white/[0.06]">
                      {feedback.actionableTips.map((tip, idx) => (
                        <div key={idx} className="flex items-start gap-4 py-3.5">
                          <span className="font-mono text-[11px] text-copper pt-0.5 flex-shrink-0">
                            0{idx + 1}
                          </span>
                          <p className="text-[13px] text-alabaster/90 leading-relaxed">{tip}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Archival Transcript */}
                {feedback.transcript && (
                  <div className="rounded-xl border border-white/[0.07] bg-surface-1/70 p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] tracking-[0.18em] uppercase text-stone-dim">
                        Transcript
                      </span>
                      <button
                        onClick={handleCopyTranscript}
                        className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-stone-muted hover:text-alabaster transition"
                      >
                        {copiedTranscript ? (
                          <>
                            <Check className="w-3 h-3 text-[#4CC38A]" />
                            <span className="text-[#4CC38A]">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-[13px] text-stone-muted leading-relaxed">
                      &ldquo;{feedback.transcript}&rdquo;
                    </p>
                  </div>
                )}
              </article>
            )}

            {/* Session Log (Recent Attempts in localStorage) */}
            {history.length > 0 && (
              <section className="pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] tracking-[0.18em] uppercase text-stone-dim">
                    [ Session Log · {history.length} ]
                  </span>
                  <button
                    onClick={clearHistory}
                    className="font-mono text-[10px] tracking-[0.12em] uppercase text-stone-dim hover:text-tally transition"
                  >
                    Clear
                  </button>
                </div>

                <div className="border-t border-white/[0.08] divide-y divide-white/[0.06]">
                  {history.slice(0, 6).map((attempt) => {
                    const tone = getScoreTone(attempt.feedback.overallScore);
                    const delta = getDeltaForAttempt(attempt);
                    const isActive = attempt.id === activeAttemptId;
                    return (
                      <div
                        key={attempt.id}
                        className={`flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-lg transition-colors ${
                          isActive ? 'bg-surface-1' : 'hover:bg-white/[0.02]'
                        }`}
                      >
                        <button
                          onClick={() => loadAttempt(attempt)}
                          className="flex-1 min-w-0 flex items-center gap-3.5 text-left group"
                        >
                          <span
                            className={`font-mono text-xs font-medium w-9 h-7 rounded border flex items-center justify-center flex-shrink-0 ${tone.chip}`}
                          >
                            {attempt.feedback.overallScore}
                          </span>
                          <span className="text-[13px] font-medium text-alabaster/90 truncate flex-1 group-hover:text-alabaster transition">
                            {attempt.topic}
                          </span>
                          <span className="hidden sm:inline font-mono text-[10px] text-stone-dim flex-shrink-0">
                            {formatTime(attempt.durationSec)} · {attempt.feedback.fillerWordsCount}f
                          </span>
                          <span className="font-mono text-[10px] text-stone-dim w-14 text-right flex-shrink-0">
                            {formatRelativeDate(attempt.createdAt)}
                          </span>
                          {delta !== null && delta !== 0 && (
                            <span
                              className={`font-mono text-[10px] font-medium w-9 text-right flex-shrink-0 ${
                                delta > 0 ? 'text-[#4CC38A]' : 'text-[#E56868]'
                              }`}
                            >
                              {delta > 0 ? `+${delta}` : delta}
                            </span>
                          )}
                          <ArrowUpRight className="w-3.5 h-3.5 text-stone-dim group-hover:text-copper flex-shrink-0 transition" />
                        </button>
                        <button
                          onClick={() => deleteAttempt(attempt.id)}
                          title="Delete attempt"
                          aria-label="Delete attempt"
                          className="text-stone-dim/60 hover:text-tally p-1 transition flex-shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
