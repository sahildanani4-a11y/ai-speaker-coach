'use client';

import React, { useState, useRef, useEffect } from 'react';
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
  MessageSquare
} from 'lucide-react';

interface CoachingFeedback {
  transcript: string;
  overallScore: number;
  clarityScore: number;
  fillerWordsCount: number;
  fillerWordsDetected: string[];
  structureScore: number;
  knowledgeScore: number;
  strengths: string[];
  improvements: string[];
  actionableTips: string[];
}

const MAX_RECORD_SECONDS = 120;
const MIN_RECORD_SECONDS = 2;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MIN_AUDIO_BYTES = 1024;
const MAX_TOPIC_LENGTH = 300;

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

const PRESET_TOPICS = [
  {
    id: 'dns',
    title: 'Explain DNS in 60 Seconds',
    description: 'Summarize how Domain Name System translates web addresses for non-engineers.',
    domain: 'Computer Systems'
  },
  {
    id: 'pitch',
    title: 'Elevator Pitch for an AI Startup',
    description: 'Persuade investors why your productivity product deserves a $500K pre-seed check.',
    domain: 'Business & Pitching'
  },
  {
    id: 'quantum',
    title: 'Quantum Computing to a 10-Year Old',
    description: 'Use vivid analogies to explain qubits and superposition simply and accurately.',
    domain: 'Science & Physics'
  },
  {
    id: 'conflict',
    title: 'Resolving Workplace Disagreements',
    description: 'Use the STAR technique to describe navigating a tough cross-team dispute.',
    domain: 'Behavioral Interview'
  }
];

export default function SpeakingCoachPage() {
  const [selectedTopic, setSelectedTopic] = useState(PRESET_TOPICS[0].title);
  const [customTopic, setCustomTopic] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordDuration, setRecordDuration] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [feedback, setFeedback] = useState<CoachingFeedback | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const isStartingRef = useRef(false);
  const isMountedRef = useRef(true);

  const revokeCurrentAudioUrl = () => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  };

  const stopStreamTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    setIsRecording(false);
    stopStreamTracks();
  };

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
            // Ignore errors while tearing down on unmount.
          }
        }
        mediaRecorderRef.current = null;
      }
      stopStreamTracks();
      revokeCurrentAudioUrl();
    };
  }, []);

  useEffect(() => {
    if (isRecording) {
      timerRef.current = setInterval(() => {
        setRecordDuration((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORD_SECONDS) {
            return MAX_RECORD_SECONDS;
          }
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
  }, [isRecording, recordDuration]);

  const currentTopicDisplay = customTopic.trim() ? customTopic.trim() : selectedTopic;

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
    setFeedback(null);
    setLimitReached(false);
    revokeCurrentAudioUrl();
    setAudioUrl(null);
    setAudioBlob(null);
    setRecordDuration(0);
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
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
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

    if (recordDuration < MIN_RECORD_SECONDS || audioBlob.size < MIN_AUDIO_BYTES) {
      setErrorMsg('Please record at least 2 seconds of audio before requesting feedback.');
      return;
    }

    if (audioBlob.size > MAX_AUDIO_BYTES) {
      setErrorMsg('Recording exceeds the 4 MB upload limit. Please record a shorter response.');
      return;
    }

    setAnalyzing(true);
    setErrorMsg(null);

    try {
      const formData = new FormData();
      const extension = getExtensionFromMimeType(audioBlob.type);
      formData.append('audio', audioBlob, `response.${extension}`);
      formData.append('topic', currentTopicDisplay.slice(0, MAX_TOPIC_LENGTH));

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

      setFeedback(data);
    } catch (err) {
      console.error(err);
      setErrorMsg(err instanceof Error ? err.message : 'Error communicating with coach service.');
    } finally {
      if (isMountedRef.current) {
        setAnalyzing(false);
      }
    }
  };

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remaining = secs % 60;
    return `${mins}:${remaining < 10 ? '0' : ''}${remaining}`;
  };

  return (
    <main className="max-w-6xl mx-auto px-4 py-10 md:py-14 space-y-8">
      {/* Header */}
      <header className="text-center space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-semibold tracking-wide uppercase">
          <Sparkles className="w-3.5 h-3.5" /> Powered by Gemini 3.8 Flash
        </div>
        <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-200 to-indigo-300 bg-clip-text text-transparent">
          AI Speaking & Knowledge Coach
        </h1>
        <p className="text-slate-400 text-sm md:text-base max-w-2xl mx-auto">
          Practice speaking on technical, business, and interview prompts. Get instant feedback on your fluency, filler words, message structure, and domain accuracy.
        </p>
      </header>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Topics and Recording Studio */}
        <div className="lg:col-span-5 space-y-6">
          {/* Topic Picker */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex items-center gap-2 text-indigo-400 font-medium text-sm">
              <BookOpen className="w-4 h-4" /> 1. Select a Topic
            </div>

            <div className="grid gap-2.5">
              {PRESET_TOPICS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setSelectedTopic(t.title);
                    setCustomTopic('');
                  }}
                  className={`text-left p-3.5 rounded-xl border text-sm transition-all ${
                    selectedTopic === t.title && !customTopic
                      ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-sm ring-1 ring-indigo-500/40'
                      : 'bg-slate-950/60 border-slate-800/80 text-slate-300 hover:border-slate-700 hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold mb-1">
                    <span>{t.title}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400 uppercase font-mono tracking-wider">
                      {t.domain}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 line-clamp-2">{t.description}</p>
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-800">
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Or write your own custom challenge:
              </label>
              <input
                type="text"
                maxLength={MAX_TOPIC_LENGTH}
                placeholder="e.g. Explain how REST APIs differ from GraphQL..."
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Recording Console */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl text-center space-y-6">
            <div className="flex items-center justify-between text-xs text-slate-400 font-medium pb-2 border-b border-slate-800">
              <span className="flex items-center gap-1.5">
                <Mic className="w-4 h-4 text-indigo-400" /> 2. Audio Capture
              </span>
              <span className="font-mono bg-slate-800 px-2 py-0.5 rounded text-slate-300">
                {formatTime(recordDuration)} / {formatTime(MAX_RECORD_SECONDS)}
              </span>
            </div>

            {/* Topic Reminder */}
            <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800/80 text-left">
              <span className="text-[11px] font-semibold text-indigo-400 uppercase tracking-wider block mb-0.5">
                Active Prompt
              </span>
              <p className="text-sm text-slate-200 font-medium">{currentTopicDisplay}</p>
            </div>

            {/* Visualizer / Mic Button */}
            <div className="flex flex-col items-center justify-center py-4">
              <div className="relative">
                {isRecording && (
                  <div className="absolute inset-0 rounded-full bg-red-500/20 animate-pulse-ring pointer-events-none" />
                )}
                <button
                  onClick={isRecording ? stopRecording : startRecording}
                  disabled={analyzing}
                  className={`relative z-10 w-24 h-24 rounded-full flex flex-col items-center justify-center transition-all shadow-lg disabled:opacity-50 disabled:cursor-not-allowed ${
                    isRecording
                      ? 'bg-red-600 hover:bg-red-700 text-white ring-4 ring-red-500/30 scale-105'
                      : 'bg-indigo-600 hover:bg-indigo-500 text-white hover:scale-105 ring-4 ring-indigo-500/20'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="w-7 h-7 fill-white" />
                      <span className="text-[10px] mt-1 font-semibold uppercase tracking-wider">Stop</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-7 h-7" />
                      <span className="text-[10px] mt-1 font-semibold uppercase tracking-wider">Record</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-xs text-slate-400 mt-4">
                {isRecording
                  ? 'Recording in progress... Click stop when finished.'
                  : limitReached && audioUrl
                  ? 'Reached the 2-minute limit. Listen or submit for AI critique.'
                  : audioUrl
                  ? 'Response recorded! Listen or submit for AI critique.'
                  : 'Tap Record and speak for 30–60 seconds (max 2 minutes).'}
              </p>
            </div>

            {/* Audio Playback & Action */}
            {audioUrl && !isRecording && (
              <div className="space-y-4 pt-2 border-t border-slate-800">
                <audio controls src={audioUrl} className="w-full h-10 rounded-lg accent-indigo-500" />
                <button
                  onClick={handleAnalyze}
                  disabled={analyzing}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 text-white rounded-xl font-semibold shadow-lg shadow-indigo-600/30 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {analyzing ? (
                    <>
                      <RefreshCw className="w-5 h-5 animate-spin" /> Analyzing with Gemini...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-5 h-5" /> Get Instant Coaching Feedback
                    </>
                  )}
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 text-xs bg-red-950/60 border border-red-800/80 text-red-300 rounded-lg flex items-center gap-2 text-left">
                <AlertCircle className="w-4 h-4 flex-shrink-0 text-red-400" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: AI Coaching Results */}
        <div className="lg:col-span-7">
          {!feedback && !analyzing && (
            <div className="h-full min-h-[460px] border border-dashed border-slate-800 rounded-2xl flex flex-col items-center justify-center text-center p-8 bg-slate-900/30">
              <div className="w-14 h-14 rounded-full bg-slate-800/80 flex items-center justify-center mb-4 text-slate-400">
                <Brain className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-semibold text-slate-300 mb-1">No Active Assessment</h3>
              <p className="text-sm text-slate-500 max-w-sm">
                Select a speaking prompt on the left, record your spoken explanation, and click Get Feedback to see granular scoring.
              </p>
            </div>
          )}

          {analyzing && (
            <div className="h-full min-h-[460px] border border-slate-800 rounded-2xl flex flex-col items-center justify-center text-center p-8 bg-slate-900/40 space-y-4">
              <div className="relative">
                <div className="w-16 h-16 rounded-full border-4 border-indigo-500/20 border-t-indigo-500 animate-spin" />
                <Sparkles className="w-6 h-6 text-indigo-400 absolute inset-0 m-auto animate-pulse" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-200">Evaluating Your Delivery...</h3>
                <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                  Gemini is inspecting filler pauses, articulation, conceptual precision, and logical flow.
                </p>
              </div>
            </div>
          )}

          {feedback && !analyzing && (
            <div className="space-y-6 animate-fadeIn">
              {/* Overall Score Banner */}
              <div className="bg-gradient-to-r from-indigo-950/80 to-slate-900 border border-indigo-800/50 rounded-2xl p-6 shadow-xl flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold text-indigo-400 uppercase tracking-wider block">
                    Overall Performance
                  </span>
                  <h2 className="text-2xl font-bold text-white mt-0.5">
                    {feedback.overallScore >= 85
                      ? 'Excellent Delivery' : feedback.overallScore >= 70
                      ? 'Solid Presentation'
                      : 'Room for Polish'}
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Filler words detected: <span className="text-indigo-300 font-semibold">{feedback.fillerWordsCount}</span>
                  </p>
                </div>
                <div className="flex flex-col items-center justify-center w-20 h-20 rounded-2xl bg-indigo-600/20 border border-indigo-500/30">
                  <span className="text-3xl font-extrabold text-indigo-300">{feedback.overallScore}</span>
                  <span className="text-[10px] text-indigo-400/80 uppercase font-bold tracking-wider">/ 100</span>
                </div>
              </div>

              {/* 4 Score Metric Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl text-center">
                  <Volume2 className="w-4 h-4 mx-auto text-sky-400 mb-1.5" />
                  <span className="text-[11px] text-slate-400 uppercase font-semibold block">Clarity</span>
                  <span className="text-xl font-bold text-slate-100">{feedback.clarityScore}%</span>
                </div>
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl text-center">
                  <AlertCircle className="w-4 h-4 mx-auto text-amber-400 mb-1.5" />
                  <span className="text-[11px] text-slate-400 uppercase font-semibold block">Filler Count</span>
                  <span className="text-xl font-bold text-slate-100">{feedback.fillerWordsCount}</span>
                </div>
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl text-center">
                  <Award className="w-4 h-4 mx-auto text-violet-400 mb-1.5" />
                  <span className="text-[11px] text-slate-400 uppercase font-semibold block">Structure</span>
                  <span className="text-xl font-bold text-slate-100">{feedback.structureScore}%</span>
                </div>
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl text-center">
                  <Brain className="w-4 h-4 mx-auto text-emerald-400 mb-1.5" />
                  <span className="text-[11px] text-slate-400 uppercase font-semibold block">Accuracy</span>
                  <span className="text-xl font-bold text-slate-100">{feedback.knowledgeScore}%</span>
                </div>
              </div>

              {/* Detected Filler Words */}
              {feedback.fillerWordsDetected?.length > 0 && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-2">
                    Noted Fillers & Hesitations
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {feedback.fillerWordsDetected.map((word, i) => (
                      <span
                        key={i}
                        className="text-xs font-medium px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300"
                      >
                        &ldquo;{word}&rdquo;
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Strengths & Improvements */}
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <h4 className="text-xs font-semibold text-emerald-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" /> Core Strengths
                  </h4>
                  <ul className="space-y-2 text-xs text-slate-300">
                    {feedback.strengths?.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <ChevronRight className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <h4 className="text-xs font-semibold text-rose-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-400" /> Areas to Polish
                  </h4>
                  <ul className="space-y-2 text-xs text-slate-300">
                    {feedback.improvements?.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <ChevronRight className="w-3.5 h-3.5 text-rose-400 flex-shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Actionable Tips */}
              {feedback.actionableTips?.length > 0 && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <h4 className="text-xs font-semibold text-indigo-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Coach's Next Action Step
                  </h4>
                  <div className="space-y-2">
                    {feedback.actionableTips.map((tip, idx) => (
                      <p key={idx} className="text-xs text-slate-300 bg-slate-950/70 p-2.5 rounded-lg border border-slate-800/80">
                        {tip}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {/* Transcribed Speech */}
              {feedback.transcript && (
                <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-4 text-xs text-slate-400 space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-300 text-xs uppercase tracking-wider">
                    <MessageSquare className="w-3.5 h-3.5 text-indigo-400" /> Speech Transcript
                  </div>
                  <p className="italic text-slate-300 leading-relaxed">&ldquo;{feedback.transcript}&rdquo;</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
