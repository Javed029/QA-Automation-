import React from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Volume2,
  Eye,
  Award,
  FileSpreadsheet,
  ShieldAlert,
  ShieldCheck,
  CheckCheck,
  RotateCcw,
  Film,
  Zap,
} from 'lucide-react';
import { getStatusStyle } from '../utils/formatters';

function ScoreGauge({ label, score, subtitle, rating, color = 'blue' }) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - ((score || 0) / 100) * circumference;

  const colorMap = {
    emerald: { stroke: '#10b981', text: 'text-emerald-400', bg: 'bg-emerald-500/10' },
    amber: { stroke: '#f59e0b', text: 'text-amber-400', bg: 'bg-amber-500/10' },
    rose: { stroke: '#ef4444', text: 'text-rose-400', bg: 'bg-rose-500/10' },
    blue: { stroke: '#3b82f6', text: 'text-blue-400', bg: 'bg-blue-500/10' },
    purple: { stroke: '#a855f7', text: 'text-purple-400', bg: 'bg-purple-500/10' },
    cyan: { stroke: '#06b6d4', text: 'text-cyan-400', bg: 'bg-cyan-500/10' },
  };

  const selectedColor = colorMap[color] || colorMap.blue;

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex items-center gap-4 shadow-lg backdrop-blur-sm">
      <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 80 80">
          <circle cx="40" cy="40" r={radius} stroke="#1e293b" strokeWidth="6" fill="transparent" />
          <circle
            cx="40"
            cy="40"
            r={radius}
            stroke={selectedColor.stroke}
            strokeWidth="6"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            fill="transparent"
            className="transition-all duration-1000 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-lg font-bold text-slate-100 font-mono">{score}%</span>
        </div>
      </div>

      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-slate-300 truncate">{label}</span>
          {rating && (
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${selectedColor.bg} ${selectedColor.text}`}>
              {rating}
            </span>
          )}
        </div>
        <p className="text-[11px] text-slate-400 mt-1 line-clamp-2 leading-relaxed">{subtitle}</p>
      </div>
    </div>
  );
}

export default function AssessmentCards({ assessment, metadata }) {
  if (!assessment) return null;

  const statusStyle = getStatusStyle(assessment.overallStatus);
  const totalIssues = assessment.totalIssues || 0;
  const severity = assessment.severityBreakdown || { critical: 0, warning: 0, minor: 0 };

  return (
    <div className="space-y-4">
      {/* Executive Status Banner */}
      <div
        className={`rounded-2xl border p-5 shadow-xl bg-gradient-to-r ${statusStyle.bannerGradient} ${statusStyle.bg}`}
      >
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-3 rounded-2xl bg-black/40 border border-white/10 shrink-0 shadow-lg">
              {statusStyle.badge === 'APPROVED' ? (
                <CheckCircle2 className="w-7 h-7 text-emerald-400" />
              ) : statusStyle.badge === 'REJECTED' ? (
                <XCircle className="w-7 h-7 text-rose-400" />
              ) : (
                <AlertTriangle className="w-7 h-7 text-amber-400" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`text-xs font-extrabold uppercase px-2.5 py-0.5 rounded-full border tracking-wide ${statusStyle.badgeClass}`}
                >
                  {statusStyle.badge}
                </span>
                {metadata?.videoTitle && (
                  <span className="text-xs text-slate-400 font-mono hidden sm:inline">• {metadata.videoTitle}</span>
                )}
              </div>
              <p className="text-sm font-semibold text-slate-100 mt-1">
                {assessment.statusReason || 'Comprehensive quality verification completed.'}
              </p>
            </div>
          </div>

          {/* Quick Issue Stats Count */}
          <div className="flex items-center gap-2 bg-black/30 p-2 rounded-xl border border-white/10 shrink-0">
            <div className="px-3 py-1 text-center border-r border-slate-700/60">
              <div className="text-sm font-bold text-rose-400 font-mono">{severity.critical || 0}</div>
              <div className="text-[10px] text-slate-400 uppercase font-semibold">Critical</div>
            </div>
            <div className="px-3 py-1 text-center border-r border-slate-700/60">
              <div className="text-sm font-bold text-amber-400 font-mono">{severity.warning || 0}</div>
              <div className="text-[10px] text-slate-400 uppercase font-semibold">Warning</div>
            </div>
            <div className="px-3 py-1 text-center">
              <div className="text-sm font-bold text-sky-400 font-mono">{severity.minor || 0}</div>
              <div className="text-[10px] text-slate-400 uppercase font-semibold">Minor</div>
            </div>
          </div>
        </div>

        {/* Executive Summary Prose */}
        {assessment.executiveSummary && (
          <div className="mt-4 pt-3.5 border-t border-white/10 text-xs text-slate-300 leading-relaxed bg-black/20 p-3 rounded-xl">
            <span className="font-semibold text-slate-200">Executive Summary: </span>
            {assessment.executiveSummary}
          </div>
        )}
      </div>

      {/* Grounded DSP Audio Telemetry Ribbon */}
      {metadata?.dsp?.available && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 px-4 shadow-lg flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="flex h-2.5 w-2.5 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-200">FFmpeg DSP Signal Engine</span>
              <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                Active
              </span>
            </div>
            <span className="text-slate-500 text-[11px] hidden md:inline">• Silence & Loudness (EBU R128)</span>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Mean / LUFS:</span>
              <span className="text-slate-200 font-bold">{metadata.dsp.volume?.meanVolumeDb ?? metadata.dsp.meanVolumeDb ?? 'N/A'} dBFS</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Peak:</span>
              <span className={`font-bold ${metadata.dsp.volume?.isClipping || metadata.dsp.isClipping ? 'text-rose-400' : 'text-emerald-400'}`}>
                {metadata.dsp.volume?.maxVolumeDb ?? metadata.dsp.maxVolumeDb ?? 'N/A'} dBFS
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Dead Air:</span>
              <span className="text-amber-400 font-bold">
                {metadata.dsp.silences?.length ?? metadata.dsp.silencesDetectedCount ?? 0} ({metadata.dsp.totalDeadAirSeconds ?? 0}s)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Audio-Video Synchronization Telemetry Ribbon */}
      {metadata?.avSync?.available && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 px-4 shadow-lg flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="flex h-2.5 w-2.5 relative">
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-cyan-500"></span>
            </span>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-200">Stream-Level AV Synchronization</span>
              <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                {metadata.avSync.isSynchronized ? 'Aligned' : 'Offset Detected'}
              </span>
            </div>
            <span className="text-slate-500 text-[11px] hidden md:inline">• Track Lengths & Time Bases</span>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Duration Delta:</span>
              <span className={`font-bold ${metadata.avSync.durationDelta > 0.5 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {metadata.avSync.durationDelta ?? 0}s
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Sync Score:</span>
              <span className="text-cyan-400 font-bold">{metadata.avSync.syncScore ?? 100}%</span>
            </div>
          </div>
        </div>
      )}

      {/* Video OCR & Scene Scan Ribbon */}
      {metadata?.ocr?.available && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 px-4 shadow-lg flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="flex h-2.5 w-2.5 relative">
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-indigo-500"></span>
            </span>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-200">Scene OCR & Keyframe Scanner</span>
              <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                Active
              </span>
            </div>
            <span className="text-slate-500 text-[11px] hidden md:inline">• On-Screen Graphics & Lower-Thirds</span>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Keyframes:</span>
              <span className="text-slate-200 font-bold">{metadata.ocr.keyframesScanned ?? 0}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Graphics Found:</span>
              <span className="text-indigo-400 font-bold">{metadata.ocr.graphicsFound ?? 0}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Discrepancies:</span>
              <span className={`font-bold ${(metadata.ocr.discrepanciesDetected || 0) > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {metadata.ocr.discrepanciesDetected ?? 0}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Human-in-the-Loop QA Sign-Off Status */}
      {assessment.triageStats && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 px-4 shadow-lg flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-1.5 rounded-xl border flex items-center justify-center ${
                assessment.triageStats.isFullySignedOff
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
              }`}
            >
              {assessment.triageStats.isFullySignedOff ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <ShieldAlert className="w-4 h-4" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-100">
                  {assessment.triageStats.isFullySignedOff
                    ? 'QA Review Complete & Signed Off'
                    : 'Human-in-the-Loop QA Triage In Progress'}
                </span>
                <span
                  className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${
                    assessment.triageStats.isFullySignedOff
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  }`}
                >
                  {assessment.triageStats.isFullySignedOff ? 'SIGNED OFF' : 'REVIEWING'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {assessment.triageStats.total - assessment.triageStats.unreviewed} of{' '}
                {assessment.triageStats.total} issues triaged ({assessment.triageStats.completionPercentage ?? 0}% complete)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3.5 text-xs font-mono">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Approved:</span>
              <span className="text-emerald-400 font-bold">
                {assessment.triageStats.approvedIntentional + assessment.triageStats.dismissed}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Must Fix:</span>
              <span className="text-rose-400 font-bold">{assessment.triageStats.confirmed}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Pending:</span>
              <span className="text-amber-400 font-bold">{assessment.triageStats.unreviewed}</span>
            </div>
          </div>
        </div>
      )}

      {/* 5 Dimensional Radial Gauges */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <ScoreGauge
          label="Overall Accuracy"
          score={assessment.overallAccuracyPercentage || 0}
          subtitle="Weighted composite across speech, pacing, video, and sync."
          color={
            assessment.overallAccuracyPercentage >= 90
              ? 'emerald'
              : assessment.overallAccuracyPercentage >= 75
              ? 'amber'
              : 'rose'
          }
        />

        <ScoreGauge
          label="Script Adherence"
          score={assessment.scriptAdherencePercentage || 0}
          subtitle="Word-for-word spoken dialogue matching rate."
          color={
            assessment.scriptAdherencePercentage >= 90
              ? 'emerald'
              : assessment.scriptAdherencePercentage >= 75
              ? 'blue'
              : 'rose'
          }
        />

        <ScoreGauge
          label="Audio Quality"
          score={assessment.audioQualityScore || 0}
          rating={assessment.audioQualityRating || 'Good'}
          subtitle={assessment.audioQualityNotes || 'Clarity, silences, and loudness.'}
          color="purple"
        />

        <ScoreGauge
          label="Visual Consistency"
          score={assessment.visualConsistencyScore || 0}
          rating={assessment.visualConsistencyRating || 'Fair'}
          subtitle={assessment.visualConsistencyNotes || 'Scene fidelity and storyboard adherence.'}
          color="amber"
        />

        <ScoreGauge
          label="AV Synchronization"
          score={assessment.synchronizationScore ?? 100}
          rating={assessment.synchronizationRating || 'Good'}
          subtitle="Track length delta and latency drift alignment."
          color="cyan"
        />
      </div>
    </div>
  );
}
