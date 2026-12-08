import React, { useState } from 'react';
import {
  Search,
  Filter,
  Play,
  Repeat,
  AlertCircle,
  CheckCircle,
  HelpCircle,
  ArrowRight,
  Sparkles,
  Volume2,
  Eye,
  Clock,
  Check,
  X,
  AlertOctagon,
  ThumbsUp,
  Undo2,
  MessageSquare,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';
import { getSeverityStyle, getCategoryBadge } from '../utils/formatters';

export default function IssueList({
  issues = [],
  activeIssue,
  onSelectIssue,
  onReplaySegment,
  currentTime,
  onUpdateIssueTriage,
  onBulkApproveMinor,
}) {
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedSeverity, setSelectedSeverity] = useState('all');
  const [triageFilter, setTriageFilter] = useState('all'); // all | pending | must_fix | resolved
  const [searchQuery, setSearchQuery] = useState('');
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [noteText, setNoteText] = useState('');

  // Triage counts
  const pendingCount = issues.filter((i) => !i.triageStatus || i.triageStatus === 'unreviewed').length;
  const mustFixCount = issues.filter((i) => i.triageStatus === 'confirmed').length;
  const resolvedCount = issues.filter(
    (i) => i.triageStatus === 'approved_intentional' || i.triageStatus === 'dismissed'
  ).length;

  // Extract unique categories present in the issues
  const categories = ['all', ...Array.from(new Set(issues.map((i) => i.category).filter(Boolean)))];

  // Filtering logic
  const filteredIssues = issues.filter((iss) => {
    // Triage filter
    if (triageFilter === 'pending' && iss.triageStatus && iss.triageStatus !== 'unreviewed') return false;
    if (triageFilter === 'must_fix' && iss.triageStatus !== 'confirmed') return false;
    if (triageFilter === 'resolved' && iss.triageStatus !== 'approved_intentional' && iss.triageStatus !== 'dismissed')
      return false;

    // Category & Severity
    if (selectedCategory !== 'all' && iss.category !== selectedCategory) return false;
    if (selectedSeverity !== 'all' && (iss.severity || '').toLowerCase() !== selectedSeverity) return false;

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = (iss.title || '').toLowerCase().includes(q);
      const matchDesc = (iss.description || '').toLowerCase().includes(q);
      const matchExpected = (iss.expectedContent || '').toLowerCase().includes(q);
      const matchActual = (iss.actualContent || '').toLowerCase().includes(q);
      const matchCat = (iss.categoryLabel || iss.category || '').toLowerCase().includes(q);
      const matchNote = (iss.triageNote || '').toLowerCase().includes(q);
      if (!matchTitle && !matchDesc && !matchExpected && !matchActual && !matchCat && !matchNote) return false;
    }
    return true;
  });

  const handleStartEditNote = (iss, e) => {
    e.stopPropagation();
    setEditingNoteId(iss.id);
    setNoteText(iss.triageNote || '');
  };

  const handleSaveNote = (issueId, e) => {
    e.stopPropagation();
    if (onUpdateIssueTriage) {
      const iss = issues.find((i) => i.id === issueId);
      onUpdateIssueTriage(issueId, iss?.triageStatus || 'unreviewed', noteText);
    }
    setEditingNoteId(null);
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl shadow-xl p-5 space-y-4 backdrop-blur-sm">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center font-bold">
            2
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <span>Second-by-Second Verification & Triage</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-800 text-[11px] font-mono text-slate-300">
                {filteredIssues.length} of {issues.length}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Interactive human sign-off: Approve creative ad-libs, confirm defects, or dismiss false positives
            </p>
          </div>
        </div>

        {/* Quick Bulk Action */}
        {pendingCount > 0 && (
          <button
            type="button"
            onClick={onBulkApproveMinor}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-300 border border-emerald-500/30 transition shrink-0 shadow-sm"
            title="Approve all minor/ad-lib variations at once to boost score"
          >
            <ThumbsUp className="w-3.5 h-3.5 text-emerald-400" />
            <span>Approve All Minor Variations</span>
          </button>
        )}
      </div>

      {/* Triage Status Pills Filter */}
      <div className="flex items-center gap-2 flex-wrap border-b border-slate-800/60 pb-3">
        <span className="text-xs font-semibold text-slate-400 mr-1 flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
          <span>Triage Filter:</span>
        </span>
        <button
          type="button"
          onClick={() => setTriageFilter('all')}
          className={`px-3 py-1 rounded-xl text-xs font-medium transition ${
            triageFilter === 'all'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800'
          }`}
        >
          All ({issues.length})
        </button>
        <button
          type="button"
          onClick={() => setTriageFilter('pending')}
          className={`px-3 py-1 rounded-xl text-xs font-medium transition ${
            triageFilter === 'pending'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800'
          }`}
        >
          Pending Review ({pendingCount})
        </button>
        <button
          type="button"
          onClick={() => setTriageFilter('must_fix')}
          className={`px-3 py-1 rounded-xl text-xs font-medium transition ${
            triageFilter === 'must_fix'
              ? 'bg-rose-600 text-white shadow-sm'
              : 'bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800'
          }`}
        >
          Must Fix ({mustFixCount})
        </button>
        <button
          type="button"
          onClick={() => setTriageFilter('resolved')}
          className={`px-3 py-1 rounded-xl text-xs font-medium transition ${
            triageFilter === 'resolved'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800'
          }`}
        >
          Resolved / Approved ({resolvedCount})
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Search Input */}
        <div className="relative sm:col-span-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="Search dialogue, timestamp..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
          />
        </div>

        {/* Severity Filter Pills */}
        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
          {['all', 'critical', 'warning', 'minor'].map((sev) => (
            <button
              key={sev}
              onClick={() => setSelectedSeverity(sev)}
              className={`flex-1 py-1 rounded-lg font-medium capitalize transition text-xs ${
                selectedSeverity === sev
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              {sev}
            </button>
          ))}
        </div>

        {/* Category Dropdown */}
        <div className="relative">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-blue-500 transition capitalize"
          >
            <option value="all">All Issue Categories ({issues.length})</option>
            {categories
              .filter((c) => c !== 'all')
              .map((cat) => {
                const count = issues.filter((i) => i.category === cat).length;
                const badge = getCategoryBadge(cat);
                return (
                  <option key={cat} value={cat}>
                    {badge.label} ({count})
                  </option>
                );
              })}
          </select>
        </div>
      </div>

      {/* Issues List Container */}
      <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
        {filteredIssues.length === 0 ? (
          <div className="text-center py-12 bg-slate-950/40 rounded-xl border border-slate-800/60 p-6 space-y-2">
            <CheckCircle className="w-8 h-8 text-emerald-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-300">No issues matching criteria</p>
            <p className="text-xs text-slate-500">All discrepancies in this view have been resolved or filtered.</p>
          </div>
        ) : (
          filteredIssues.map((iss) => {
            const isSelected = activeIssue && activeIssue.id === iss.id;
            const sevStyle = getSeverityStyle(iss.severity);
            const catBadge = getCategoryBadge(iss.category);
            const isResolved = iss.triageStatus === 'approved_intentional' || iss.triageStatus === 'dismissed';
            const isConfirmedFix = iss.triageStatus === 'confirmed';

            // Is video currently in this timestamp range?
            const isCurrentlyPlayingThis =
              currentTime >= iss.startSeconds && currentTime <= iss.endSeconds;

            return (
              <div
                key={iss.id}
                onClick={() => onSelectIssue(iss)}
                className={`p-4 rounded-xl border transition-all cursor-pointer relative ${
                  isResolved
                    ? 'bg-slate-950/40 border-slate-800/60 opacity-75 hover:opacity-100'
                    : isConfirmedFix
                    ? 'bg-rose-950/20 border-rose-500/40 ring-1 ring-rose-500/20'
                    : isSelected
                    ? 'bg-slate-800/90 border-blue-500 shadow-lg shadow-blue-500/10 ring-1 ring-blue-500/30'
                    : isCurrentlyPlayingThis
                    ? 'bg-slate-800/60 border-amber-500/50'
                    : 'bg-slate-950/50 hover:bg-slate-800/40 border-slate-800'
                }`}
              >
                {/* Top Row: Timestamp, Category, Severity & Action Buttons */}
                <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Timestamp Pill - Click to Seek */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectIssue(iss);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 border border-blue-500/30 font-mono text-xs font-bold transition group"
                      title="Click to jump video to this exact timestamp"
                    >
                      <Play className="w-3 h-3 fill-blue-400 group-hover:scale-110 transition-transform" />
                      <span>
                        {iss.startTimestamp} – {iss.endTimestamp}
                      </span>
                    </button>

                    {/* Category Badge */}
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${catBadge.color}`}
                    >
                      {iss.categoryLabel || catBadge.label}
                    </span>

                    {/* Severity Badge */}
                    <span
                      className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded border ${
                        isResolved ? 'bg-slate-800 text-slate-400 border-slate-700' : sevStyle.badge
                      }`}
                    >
                      {iss.severity}
                    </span>

                    {/* Ground Truth Source Badges */}
                    {iss.source === 'deterministic_dsp' && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                        ⚡ DSP Silence
                      </span>
                    )}
                    {iss.source === 'deterministic_speech_alignment' && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 flex items-center gap-1">
                        ⚡ Forced Alignment
                      </span>
                    )}
                    {iss.source === 'deterministic_video_cv' && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                        ⚡ Video CV
                      </span>
                    )}
                    {iss.source === 'deterministic_av_sync' && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-300 border border-teal-500/30 flex items-center gap-1">
                        ⚡ AV Sync
                      </span>
                    )}
                    {iss.source === 'scene_ocr_verification' && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 flex items-center gap-1">
                        ⚡ Video OCR
                      </span>
                    )}

                    {/* Timestamp Provenance Indicator */}
                    {iss.timestampProvenance === 'verified_forced_alignment' && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                        ✓ Verified Timestamps
                      </span>
                    )}
                    {iss.timestampProvenance === 'estimated' && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                        ~ Estimated Timestamps
                      </span>
                    )}

                    {/* Triage Status Chip */}
                    {iss.triageStatus === 'approved_intentional' && (
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 flex items-center gap-1">
                        <Check className="w-3 h-3" />
                        <span>Approved Ad-Lib</span>
                      </span>
                    )}
                    {iss.triageStatus === 'dismissed' && (
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 flex items-center gap-1">
                        <X className="w-3 h-3" />
                        <span>Dismissed</span>
                      </span>
                    )}
                    {iss.triageStatus === 'confirmed' && (
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/40 flex items-center gap-1">
                        <AlertOctagon className="w-3 h-3" />
                        <span>Must Fix</span>
                      </span>
                    )}
                  </div>

                  {/* Quick Action: Replay Segment */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onReplaySegment(iss);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 transition active:scale-95"
                      title="Loop playback of this specific issue segment"
                    >
                      <Repeat className="w-3 h-3 text-indigo-400" />
                      <span>Replay</span>
                    </button>
                  </div>
                </div>

                {/* Issue Title & Description */}
                <h3
                  className={`text-xs font-bold ${
                    isResolved ? 'line-through text-slate-400' : 'text-slate-100'
                  }`}
                >
                  {iss.title || iss.description}
                </h3>
                {iss.title && iss.description && iss.title !== iss.description && (
                  <p className="text-xs text-slate-300 mt-1 leading-relaxed">{iss.description}</p>
                )}

                {/* Side-by-Side Comparison: Script Expectation vs Video Observation */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-3 pt-2 border-t border-slate-800/80 text-xs">
                  {/* Expected Content */}
                  <div className="p-2.5 rounded-lg bg-emerald-950/20 border border-emerald-900/40 space-y-1">
                    <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-400 uppercase tracking-wider">
                      <CheckCircle className="w-3 h-3" />
                      <span>Expected According to Script</span>
                    </div>
                    <p className="text-slate-300 font-mono text-[11px] leading-relaxed">
                      {iss.expectedContent || 'Script text specified for this segment.'}
                    </p>
                  </div>

                  {/* Actual Video Observation */}
                  <div className="p-2.5 rounded-lg bg-rose-950/20 border border-rose-900/40 space-y-1">
                    <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-400 uppercase tracking-wider">
                      <AlertCircle className="w-3 h-3" />
                      <span>Actual Video Observation</span>
                    </div>
                    <p className="text-slate-300 font-mono text-[11px] leading-relaxed">
                      {iss.actualContent || 'Discrepancy detected in video audio/frames.'}
                    </p>
                  </div>
                </div>

                {/* Suggested Action / Remediation */}
                {iss.suggestedCorrection && (
                  <div className="mt-2.5 p-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] flex items-start gap-2 text-slate-300">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-slate-200">Recommended Fix: </span>
                      <span>{iss.suggestedCorrection}</span>
                    </div>
                  </div>
                )}

                {/* Measured Evidence Inspection */}
                {iss.evidence && Object.keys(iss.evidence).length > 0 && (
                  <div className="mt-2.5 p-2 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] font-mono text-slate-300 flex items-start gap-1.5 overflow-x-auto">
                    <span className="text-slate-500 font-semibold uppercase text-[10px] shrink-0">Evidence:</span>
                    <span className="text-slate-400">
                      {Object.entries(iss.evidence)
                        .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
                        .join(' | ')}
                    </span>
                  </div>
                )}

                {/* Reviewer Note Display (if present) */}
                {iss.triageNote && editingNoteId !== iss.id && (
                  <div className="mt-2 p-2 rounded-lg bg-indigo-950/30 border border-indigo-900/40 text-[11px] flex items-start justify-between gap-2 text-indigo-300">
                    <div className="flex items-start gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold text-indigo-200">QA Note: </span>
                        <span>{iss.triageNote}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleStartEditNote(iss, e)}
                      className="text-[10px] text-indigo-400 hover:text-indigo-200 underline"
                    >
                      Edit
                    </button>
                  </div>
                )}

                {/* Note Editor Inline */}
                {editingNoteId === iss.id && (
                  <div
                    className="mt-2 p-2.5 rounded-lg bg-slate-950 border border-slate-700 space-y-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label className="text-[11px] font-semibold text-slate-300 block">
                      QA Sign-Off Note / Justification:
                    </label>
                    <input
                      type="text"
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="e.g., Approved on-set by client / Harmless colloquialism..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingNoteId(null);
                        }}
                        className="px-2.5 py-1 text-[11px] text-slate-400 hover:text-slate-200"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleSaveNote(iss.id, e)}
                        className="px-3 py-1 text-[11px] font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition"
                      >
                        Save Note
                      </button>
                    </div>
                  </div>
                )}

                {/* Phase 2.3 Interactive Human-in-the-Loop Triage Actions */}
                <div
                  className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between flex-wrap gap-2 text-xs"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-semibold text-slate-400 mr-1">Triage:</span>

                    {/* Approve Intentional Button */}
                    <button
                      type="button"
                      onClick={() => onUpdateIssueTriage && onUpdateIssueTriage(iss.id, 'approved_intentional')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition active:scale-95 ${
                        iss.triageStatus === 'approved_intentional'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/25'
                      }`}
                      title="Approve as intentional creative choice or ad-lib (removes score penalty)"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve Ad-Lib</span>
                    </button>

                    {/* Must Fix Button */}
                    <button
                      type="button"
                      onClick={() => onUpdateIssueTriage && onUpdateIssueTriage(iss.id, 'confirmed')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition active:scale-95 ${
                        iss.triageStatus === 'confirmed'
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/25'
                      }`}
                      title="Confirm this defect as must-fix for video editors"
                    >
                      <AlertOctagon className="w-3.5 h-3.5" />
                      <span>Must Fix</span>
                    </button>

                    {/* Dismiss Button */}
                    <button
                      type="button"
                      onClick={() => onUpdateIssueTriage && onUpdateIssueTriage(iss.id, 'dismissed')}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition active:scale-95 ${
                        iss.triageStatus === 'dismissed'
                          ? 'bg-slate-700 text-white'
                          : 'bg-slate-800/60 hover:bg-slate-800 text-slate-400 border border-slate-700/60'
                      }`}
                      title="Dismiss as false positive or acceptable variation"
                    >
                      <X className="w-3 h-3" />
                      <span>Dismiss</span>
                    </button>

                    {/* Undo / Reset Triage */}
                    {iss.triageStatus && iss.triageStatus !== 'unreviewed' && (
                      <button
                        type="button"
                        onClick={() => onUpdateIssueTriage && onUpdateIssueTriage(iss.id, 'unreviewed')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition"
                        title="Reset triage status to unreviewed"
                      >
                        <Undo2 className="w-3 h-3 text-slate-400" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>

                  {/* Add Note Button */}
                  {editingNoteId !== iss.id && (
                    <button
                      type="button"
                      onClick={(e) => handleStartEditNote(iss, e)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 transition"
                    >
                      <MessageSquare className="w-3 h-3 text-slate-400" />
                      <span>{iss.triageNote ? 'Edit Note' : 'Add Note'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
