import React, { useState, useEffect } from 'react';
import Header from './components/Header';
import ApiKeyModal from './components/ApiKeyModal';
import UploadPanel from './components/UploadPanel';
import VideoPlayer from './components/VideoPlayer';
import AssessmentCards from './components/AssessmentCards';
import IssueList from './components/IssueList';
import TimelineView from './components/TimelineView';
import ErrorSummaryView from './components/ErrorSummaryView';
import RecommendationsView from './components/RecommendationsView';
import ScriptDiffView from './components/ScriptDiffView';
import NleExportModal from './components/NleExportModal';

import confetti from 'canvas-confetti';
import { recalculateAssessment } from './utils/scoreCalculator';
import { exportReportToPDF } from './utils/pdfGenerator';
import { SAMPLE_SCRIPT, SAMPLE_ANALYSIS_REPORT, createSyntheticDemoVideoBlob } from './utils/sampleDemo';
import {
  ListChecks,
  Clock,
  PieChart,
  Sparkles,
  FileText,
  FileDown,
  Download,
  Share2,
  RefreshCw,
  CheckCircle2,
  Film,
  AlertCircle,
  X,
} from 'lucide-react';

export default function App() {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('autoqa_gemini_api_key') || '');
  const [isApiKeyModalOpen, setIsApiKeyModalOpen] = useState(false);

  // Inputs
  const [videoFile, setVideoFile] = useState(null);
  const [videoUrl, setVideoUrl] = useState(null);
  const [scriptText, setScriptText] = useState('');
  const [scriptFile, setScriptFile] = useState(null);
  const [model, setModel] = useState('gemini-2.5-flash');
  const [strictness, setStrictness] = useState('balanced');

  // Video Player state
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(150);
  const [activeIssue, setActiveIssue] = useState(null);
  const [loopSegment, setLoopSegment] = useState(null);

  // Analysis state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStep, setAnalysisStep] = useState('');
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [analysisError, setAnalysisError] = useState(null);
  const [currentJobId, setCurrentJobId] = useState(null);
  const [report, setReport] = useState(null);
  const [originalAssessment, setOriginalAssessment] = useState(null);
  const [activeTab, setActiveTab] = useState('issues'); // issues | timeline | summary | recommendations | script
  const [isDemoLoading, setIsDemoLoading] = useState(false);
  const [isNleModalOpen, setIsNleModalOpen] = useState(false);

  // Save API key
  const handleSaveApiKey = (newKey) => {
    setApiKey(newKey);
    localStorage.setItem('autoqa_gemini_api_key', newKey);
  };

  // Quick Load Sample Demo
  const handleLoadSampleDemo = async () => {
    setIsDemoLoading(true);
    try {
      setScriptText(SAMPLE_SCRIPT);
      const initialAss = recalculateAssessment(SAMPLE_ANALYSIS_REPORT.assessment, SAMPLE_ANALYSIS_REPORT.issues);
      setOriginalAssessment(SAMPLE_ANALYSIS_REPORT.assessment);
      setReport({
        ...SAMPLE_ANALYSIS_REPORT,
        assessment: initialAss,
      });
      setActiveTab('issues');
      setActiveIssue(SAMPLE_ANALYSIS_REPORT.issues[0]);

      // If user hasn't uploaded a video yet, create the synthetic video stream
      if (!videoUrl) {
        const demoVideoBlobUrl = await createSyntheticDemoVideoBlob();
        setVideoUrl(demoVideoBlobUrl);
      }
    } catch (err) {
      console.error('Error generating demo video:', err);
      // Fallback: report is still loaded
    } finally {
      setIsDemoLoading(false);
    }
  };

  // Phase 2.3 Interactive Human-in-the-Loop Triage Handler
  const handleUpdateIssueTriage = (issueId, newStatus, note) => {
    if (!report || !report.issues) return;

    const updatedIssues = report.issues.map((iss) => {
      if (iss.id === issueId) {
        return {
          ...iss,
          triageStatus: newStatus,
          triageNote: note !== undefined ? note : iss.triageNote,
        };
      }
      return iss;
    });

    const origAssess = originalAssessment || report.assessment;
    const updatedAssessment = recalculateAssessment(origAssess, updatedIssues);

    // If verdict becomes APPROVED, trigger confetti celebration!
    if (updatedAssessment.overallStatus === 'Approved' && report.assessment.overallStatus !== 'Approved') {
      confetti({
        particleCount: 120,
        spread: 80,
        origin: { y: 0.5 },
      });
    }

    setReport({
      ...report,
      assessment: updatedAssessment,
      issues: updatedIssues,
    });
  };

  // Phase 2.3 Bulk Approve Minor Variations
  const handleBulkApproveMinor = () => {
    if (!report || !report.issues) return;

    const updatedIssues = report.issues.map((iss) => {
      if ((iss.severity || '').toLowerCase() === 'minor' && (!iss.triageStatus || iss.triageStatus === 'unreviewed')) {
        return {
          ...iss,
          triageStatus: 'approved_intentional',
          triageNote: 'Bulk approved as harmless minor variation',
        };
      }
      return iss;
    });

    const origAssess = originalAssessment || report.assessment;
    const updatedAssessment = recalculateAssessment(origAssess, updatedIssues);

    if (updatedAssessment.overallStatus === 'Approved' && report.assessment.overallStatus !== 'Approved') {
      confetti({
        particleCount: 120,
        spread: 80,
        origin: { y: 0.5 },
      });
    }

    setReport({
      ...report,
      assessment: updatedAssessment,
      issues: updatedIssues,
    });
  };

  // Video file selection update
  useEffect(() => {
    if (videoFile) {
      const url = URL.createObjectURL(videoFile);
      setVideoUrl(url);
      return () => URL.revokeObjectURL(url);
    }
  }, [videoFile]);

  // Apply verification report to state
  const applyAnalysisResult = (data) => {
    const reportData = data.report;
    const initialAss = recalculateAssessment(reportData.assessment, reportData.issues);
    setOriginalAssessment(reportData.assessment);
    setReport({
      ...reportData,
      assessment: initialAss,
    });
    if (data.videoUrl) {
      setVideoUrl(data.videoUrl);
    }
    if (data.scriptText) {
      setScriptText(data.scriptText);
    }
    if (reportData?.issues && reportData.issues.length > 0) {
      setActiveIssue(reportData.issues[0]);
    }
    setActiveTab('issues');
  };

  // Polling fallback when SSE disconnects
  const pollJobStatus = async (jobId) => {
    const maxAttempts = 120; // 8 minutes polling
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise((r) => setTimeout(r, 4000));
      const res = await fetch(`/api/jobs/${jobId}/status`);
      if (!res.ok) continue;
      const job = await res.json();
      if (job.status === 'processing') {
        if (job.message) setAnalysisStep(job.message);
        if (typeof job.progress === 'number') setAnalysisProgress(job.progress);
      } else if (job.status === 'completed' && job.report) {
        setAnalysisProgress(100);
        applyAnalysisResult({
          report: job.report,
          videoUrl: job.videoUrl,
          scriptText: job.scriptText,
        });
        return;
      } else if (job.status === 'failed') {
        throw new Error(job.error || 'Job processing failed');
      }
    }
    throw new Error('Analysis timed out waiting for results');
  };

  // Main Analysis Trigger (Phase 2.4 Asynchronous SSE Pipeline)
  const handleAnalyze = async () => {
    if (!videoFile) {
      alert('Please select or upload a video file first.');
      return;
    }
    if (!scriptText.trim() && !scriptFile) {
      alert('Please provide the original script (text or document).');
      return;
    }

    setAnalysisError(null);
    setIsAnalyzing(true);
    setAnalysisProgress(5);
    setAnalysisStep('Uploading video and script to AutoQA server...');

    let eventSource = null;

    try {
      const formData = new FormData();
      formData.append('video', videoFile);
      if (scriptFile) {
        formData.append('scriptFile', scriptFile);
      } else {
        formData.append('scriptText', scriptText);
      }
      formData.append('model', model);
      formData.append('strictness', strictness);
      if (apiKey) formData.append('apiKey', apiKey);

      // Phase 2.4: Attempt Async Queue + SSE first
      const response = await fetch('/api/analyze-async', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        // Fallback to synchronous endpoint if async is not available
        setAnalysisStep('Processing multimodal video frames & speech with Gemini...');
        const syncRes = await fetch('/api/analyze', {
          method: 'POST',
          body: formData,
        });
        const syncData = await syncRes.json();
        if (!syncRes.ok || !syncData.success) {
          const err = new Error(syncData.error || 'Failed to complete video verification analysis');
          err.code = syncRes.status;
          throw err;
        }
        applyAnalysisResult(syncData);
        return;
      }

      const asyncData = await response.json();
      const jobId = asyncData.jobId;
      setCurrentJobId(jobId);

      setAnalysisStep('Connecting to real-time verification pipeline...');
      setAnalysisProgress(10);

      // Subscribe to Server-Sent Events (SSE)
      await new Promise((resolve, reject) => {
        eventSource = new EventSource(`/api/jobs/${jobId}/events`);

        eventSource.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);

            if (data.type === 'progress') {
              if (data.message) setAnalysisStep(data.message);
              if (typeof data.progress === 'number') setAnalysisProgress(data.progress);
            } else if (data.type === 'complete') {
              setAnalysisProgress(100);
              setAnalysisStep('Verification complete! Rendering report...');
              applyAnalysisResult(data);
              eventSource.close();
              resolve();
            } else if (data.type === 'error') {
              eventSource.close();
              const err = new Error(data.error || 'Verification pipeline encountered an error');
              err.code = data.errorCode || (data.error?.includes('503') ? 503 : 500);
              err.canRetry = data.canRetry !== false;
              reject(err);
            }
          } catch (parseErr) {
            console.warn('Error parsing SSE event:', parseErr);
          }
        };

        eventSource.onerror = (err) => {
          console.warn('SSE connection error, falling back to polling...', err);
          eventSource.close();
          pollJobStatus(jobId)
            .then(resolve)
            .catch(reject);
        };
      });
    } catch (error) {
      console.error('Analysis failed:', error);
      const is503 = error.code === 503 || error.message?.includes('503') || error.message?.includes('high demand') || error.message?.includes('UNAVAILABLE');
      setAnalysisError({
        message: error.message || 'Verification analysis failed',
        code: error.code || (is503 ? 503 : 500),
        canRetry: error.canRetry !== false,
        is503,
      });
    } finally {
      if (eventSource) eventSource.close();
      setIsAnalyzing(false);
      setAnalysisStep('');
      setAnalysisProgress(0);
    }
  };

  // Phase 2.5 Job Retry Handler without re-uploading file
  const handleRetryAnalysis = async () => {
    if (!currentJobId) {
      return handleAnalyze();
    }

    setAnalysisError(null);
    setIsAnalyzing(true);
    setAnalysisProgress(10);
    setAnalysisStep('Initiating verification pipeline retry...');

    try {
      const retryRes = await fetch(`/api/jobs/${currentJobId}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey, model, strictness }),
      });

      if (!retryRes.ok) {
        const errData = await retryRes.json();
        if (errData.canRetry === false) {
          // Media was purged from server, fallback to full re-upload
          return handleAnalyze();
        }
        const err = new Error(errData.error || 'Failed to retry job');
        err.code = retryRes.status;
        throw err;
      }

      const retryData = await retryRes.json();
      if (retryData.alreadyCompleted && retryData.report) {
        applyAnalysisResult(retryData);
        setIsAnalyzing(false);
        return;
      }

      // Reconnect to SSE for the retried job
      await new Promise((resolve, reject) => {
        const eventSource = new EventSource(`/api/jobs/${currentJobId}/events`);

        eventSource.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'progress') {
              if (data.message) setAnalysisStep(data.message);
              if (typeof data.progress === 'number') setAnalysisProgress(data.progress);
            } else if (data.type === 'complete') {
              setAnalysisProgress(100);
              applyAnalysisResult(data);
              eventSource.close();
              resolve();
            } else if (data.type === 'error') {
              eventSource.close();
              const err = new Error(data.error || 'Retry pipeline encountered an error');
              err.code = data.errorCode || 500;
              reject(err);
            }
          } catch (e) {
            console.warn('Error parsing SSE event in retry:', e);
          }
        };

        eventSource.onerror = () => {
          eventSource.close();
          pollJobStatus(currentJobId)
            .then(resolve)
            .catch(reject);
        };
      });
    } catch (err) {
      console.error('Retry failed:', err);
      const is503 = err.code === 503 || err.message?.includes('503') || err.message?.includes('high demand') || err.message?.includes('UNAVAILABLE');
      setAnalysisError({
        message: err.message,
        code: err.code || (is503 ? 503 : 500),
        canRetry: true,
        is503,
      });
    } finally {
      setIsAnalyzing(false);
      setAnalysisStep('');
      setAnalysisProgress(0);
    }
  };

  // Export handlers
  const handleExportPDF = () => {
    if (report) {
      exportReportToPDF(report, scriptText);
    }
  };

  const handleExportJSON = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.metadata?.videoTitle || 'AutoQA_Report'}_Analysis.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCSV = () => {
    if (!report || !report.issues) return;
    const headers = [
      'Timestamp',
      'Category',
      'Severity',
      'Triage Status',
      'QA Reviewer Note',
      'Title',
      'Description',
      'Expected Content',
      'Actual Content',
      'Correction',
    ];
    const rows = report.issues.map((i) => [
      `"${i.startTimestamp} - ${i.endTimestamp}"`,
      `"${i.categoryLabel || i.category}"`,
      `"${i.severity}"`,
      `"${i.triageStatus || 'unreviewed'}"`,
      `"${(i.triageNote || '').replace(/"/g, '""')}"`,
      `"${(i.title || '').replace(/"/g, '""')}"`,
      `"${(i.description || '').replace(/"/g, '""')}"`,
      `"${(i.expectedContent || '').replace(/"/g, '""')}"`,
      `"${(i.actualContent || '').replace(/"/g, '""')}"`,
      `"${(i.suggestedCorrection || '').replace(/"/g, '""')}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.metadata?.videoTitle || 'AutoQA_Report'}_QA_Audit_Sheet.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSelectIssue = (iss) => {
    setActiveIssue(iss);
    setCurrentTime(iss.startSeconds || 0);
  };

  const handleReplaySegment = (iss) => {
    setActiveIssue(iss);
    setLoopSegment({
      startSeconds: iss.startSeconds || 0,
      endSeconds: iss.endSeconds || (iss.startSeconds || 0) + 4,
    });
    setCurrentTime(iss.startSeconds || 0);
  };

  const tabs = [
    { id: 'issues', label: 'Issues & Inspector', icon: ListChecks, count: report?.issues?.length },
    { id: 'timeline', label: 'Timeline Breakdown', icon: Clock, count: report?.timelineSections?.length },
    { id: 'summary', label: 'Category Summary', icon: PieChart },
    { id: 'recommendations', label: 'Recommendations', icon: Sparkles, count: report?.recommendations?.length },
    { id: 'script', label: 'Script Diff View', icon: FileText },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      {/* Top Header */}
      <Header
        onOpenApiKeyModal={() => setIsApiKeyModalOpen(true)}
        onLoadSampleDemo={handleLoadSampleDemo}
        hasReport={!!report}
        onExportPDF={handleExportPDF}
        isDemoLoading={isDemoLoading}
      />

      {/* API Key Modal */}
      <ApiKeyModal
        isOpen={isApiKeyModalOpen}
        onClose={() => setIsApiKeyModalOpen(false)}
        apiKey={apiKey}
        onSaveApiKey={handleSaveApiKey}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 lg:px-8 py-6 space-y-6">
        {/* Top Section: Upload Inputs & Parameters */}
        <UploadPanel
          onAnalyze={handleAnalyze}
          isAnalyzing={isAnalyzing}
          analysisStep={analysisStep}
          analysisProgress={analysisProgress}
          videoFile={videoFile}
          setVideoFile={setVideoFile}
          scriptText={scriptText}
          setScriptText={setScriptText}
          scriptFile={scriptFile}
          setScriptFile={setScriptFile}
          model={model}
          setModel={setModel}
          strictness={strictness}
          setStrictness={setStrictness}
        />

        {/* Phase 2.5 Resilient Error & Retry Banner */}
        {analysisError && (
          <div className="bg-red-950/40 border border-red-500/40 rounded-2xl p-4 shadow-xl backdrop-blur-sm space-y-3 animate-in fade-in duration-200">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-red-500/20 border border-red-500/30 rounded-xl text-red-400 mt-0.5">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-red-200">
                      {analysisError.is503
                        ? 'AI Model Temporarily Unavailable (HTTP 503)'
                        : 'Media Quality Analysis Error'}
                    </h3>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30">
                      {analysisError.code || 503}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
                    {analysisError.message}
                  </p>
                  {analysisError.is503 && (
                    <p className="text-[11px] text-slate-400 pt-0.5">
                      Spikes in demand on Google Gemini are usually temporary. AutoQA automatically retried with exponential backoff. You can retry immediately without re-uploading, or select a different model in settings.
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAnalysisError(null)}
                className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-800/60 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2.5 pt-1 pl-11">
              <button
                type="button"
                onClick={handleRetryAnalysis}
                disabled={isAnalyzing}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white shadow-lg shadow-red-600/20 transition active:scale-[0.98] disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
                <span>{isAnalyzing ? 'Retrying Analysis...' : 'Retry Verification Now'}</span>
              </button>

              <button
                type="button"
                onClick={() => setAnalysisError(null)}
                className="text-xs font-medium px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Video Player & Interactive Scrubber */}
        {(videoUrl || report) && (
          <div className="space-y-4">
            <VideoPlayer
              videoUrl={videoUrl}
              issues={report?.issues || []}
              currentTime={currentTime}
              onTimeUpdate={setCurrentTime}
              activeIssue={activeIssue}
              onSelectIssue={handleSelectIssue}
              duration={duration}
              setDuration={setDuration}
              loopSegment={loopSegment}
              setLoopSegment={setLoopSegment}
            />
          </div>
        )}

        {/* Assessment Dashboard Section */}
        {report && (
          <div className="space-y-5 animate-in fade-in duration-300">
            {/* Executive Assessment Banner & Circular Gauges */}
            <AssessmentCards assessment={report.assessment} metadata={report.metadata} />

            {/* Navigation Tab Bar & Export Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                        isActive
                          ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                      {tab.count !== undefined && (
                        <span
                          className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                            isActive ? 'bg-blue-800 text-blue-100' : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Data Export Quick Action Buttons */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => setIsNleModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 transition shadow-sm"
                  title="Export timeline markers for Adobe Premiere, DaVinci Resolve, or Final Cut Pro"
                >
                  <Film className="w-3.5 h-3.5 text-indigo-400" />
                  <span>NLE Markers</span>
                </button>

                <button
                  onClick={handleExportCSV}
                  className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
                  title="Download issue log in CSV format"
                >
                  <Download className="w-3 h-3 text-emerald-400" />
                  <span>CSV</span>
                </button>

                <button
                  onClick={handleExportJSON}
                  className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
                  title="Download full report JSON"
                >
                  <Download className="w-3 h-3 text-cyan-400" />
                  <span>JSON</span>
                </button>

                <button
                  onClick={handleExportPDF}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-600/20 transition"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>PDF Report</span>
                </button>
              </div>
            </div>

            {/* Active Tab View Rendering */}
            <div>
              {activeTab === 'issues' && (
                <IssueList
                  issues={report.issues || []}
                  activeIssue={activeIssue}
                  onSelectIssue={handleSelectIssue}
                  onReplaySegment={handleReplaySegment}
                  currentTime={currentTime}
                  onUpdateIssueTriage={handleUpdateIssueTriage}
                  onBulkApproveMinor={handleBulkApproveMinor}
                />
              )}

              {activeTab === 'timeline' && (
                <TimelineView
                  timelineSections={report.timelineSections || []}
                  onSeekToTime={(seconds) => {
                    setCurrentTime(seconds);
                    window.scrollTo({ top: 380, behavior: 'smooth' });
                  }}
                  currentTime={currentTime}
                />
              )}

              {activeTab === 'summary' && (
                <ErrorSummaryView
                  categorySummary={report.categorySummary}
                  issues={report.issues || []}
                  onFilterByCategory={(cat) => {
                    setActiveTab('issues');
                  }}
                />
              )}

              {activeTab === 'recommendations' && (
                <RecommendationsView recommendations={report.recommendations || []} />
              )}

              {activeTab === 'script' && (
                <ScriptDiffView
                  scriptText={scriptText}
                  issues={report.issues || []}
                  onSeekToTime={(seconds) => {
                    setCurrentTime(seconds);
                    window.scrollTo({ top: 380, behavior: 'smooth' });
                  }}
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* NLE Timeline Markers Export Modal */}
      <NleExportModal
        isOpen={isNleModalOpen}
        onClose={() => setIsNleModalOpen(false)}
        issues={report?.issues || []}
        videoTitle={report?.metadata?.videoTitle || 'AutoQA_Video'}
      />

      {/* Footer */}
      <footer className="border-t border-slate-900 bg-slate-950 py-6 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p>AutoQA — Automated AI Video & Script Verification Engine</p>
          <p className="text-[11px] text-slate-600 font-mono">
            Powered by Google Gemini Multimodal APIs (Audio + Video Frame Alignment)
          </p>
        </div>
      </footer>
    </div>
  );
}
