import React, { useState } from 'react';
import { X, Film, Check, Download, Info, Sliders, ExternalLink } from 'lucide-react';
import {
  exportPremiereMarkers,
  exportResolveEdl,
  exportFinalCutProXml,
} from '../utils/nleExport';

const NLE_OPTIONS = [
  {
    id: 'premiere',
    name: 'Adobe Premiere Pro',
    extension: '.csv',
    badge: 'Premiere Markers CSV',
    description: 'Generates standard SMPTE marker log. Import into Premiere via File > Import or Window > Markers.',
    color: 'from-blue-600/20 to-indigo-600/20 border-blue-500/30 text-blue-400',
  },
  {
    id: 'resolve',
    name: 'DaVinci Resolve',
    extension: '.edl',
    badge: 'CMX 3600 EDL Markers',
    description: 'Generates color-coded timeline markers (Red=Critical, Yellow=Warning, Cyan=Minor). Import via Timeline > Import > Timeline Markers from EDL.',
    color: 'from-amber-600/20 to-orange-600/20 border-amber-500/30 text-amber-400',
  },
  {
    id: 'finalcut',
    name: 'Apple Final Cut Pro',
    extension: '.fcpxml',
    badge: 'FCPXML v1.9',
    description: 'Generates structured FCPXML timeline with attached to-do chapter markers and issue notes. Import via File > Import > XML.',
    color: 'from-purple-600/20 to-pink-600/20 border-purple-500/30 text-purple-400',
  },
];

const FRAMERATES = [
  { value: 24, label: '24 fps (Cinema)' },
  { value: 25, label: '25 fps (PAL / UK / EU)' },
  { value: 29.97, label: '29.97 fps (NTSC Drop)' },
  { value: 30, label: '30 fps (Web / Corporate / Default)' },
  { value: 60, label: '60 fps (High Frame Rate)' },
];

export default function NleExportModal({ isOpen, onClose, issues = [], videoTitle = 'AutoQA_Video' }) {
  const [selectedNle, setSelectedNle] = useState('premiere');
  const [selectedFps, setSelectedFps] = useState(30);
  const [filterSeverity, setFilterSeverity] = useState('active_only'); // active_only | critical_warning | all

  if (!isOpen) return null;

  const targetIssues = issues.filter((iss) => {
    const isResolved = iss.triageStatus === 'approved_intentional' || iss.triageStatus === 'dismissed';
    if (filterSeverity === 'active_only') {
      return !isResolved;
    }
    if (filterSeverity === 'critical_warning') {
      const sev = (iss.severity || '').toLowerCase();
      return !isResolved && (sev === 'critical' || sev === 'warning');
    }
    return true;
  });

  const handleExport = () => {
    if (selectedNle === 'premiere') {
      exportPremiereMarkers(targetIssues, videoTitle, selectedFps);
    } else if (selectedNle === 'resolve') {
      exportResolveEdl(targetIssues, videoTitle, selectedFps);
    } else if (selectedNle === 'finalcut') {
      exportFinalCutProXml(targetIssues, videoTitle, selectedFps);
    }
    onClose();
  };

  const currentNleInfo = NLE_OPTIONS.find((n) => n.id === selectedNle) || NLE_OPTIONS[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div
        className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <span>Export to Video Editing NLE</span>
                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/30">
                  Phase 2.2
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                Directly import QA flags onto your editing sequence
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-xl transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Target NLE Selector */}
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-2">
              Select Your Video Editor
            </label>
            <div className="grid grid-cols-1 gap-2.5">
              {NLE_OPTIONS.map((nle) => {
                const isSelected = selectedNle === nle.id;
                return (
                  <button
                    key={nle.id}
                    type="button"
                    onClick={() => setSelectedNle(nle.id)}
                    className={`p-3.5 rounded-2xl border text-left transition-all flex items-start justify-between gap-3 ${
                      isSelected
                        ? `bg-gradient-to-r ${nle.color} border-current shadow-lg ring-1 ring-current`
                        : 'bg-slate-950/60 border-slate-800 hover:bg-slate-800/40 text-slate-400'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-100">{nle.name}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-black/40 border border-white/10 text-slate-300">
                          {nle.extension}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">{nle.description}</p>
                    </div>
                    {isSelected && (
                      <div className="p-1 rounded-full bg-blue-500 text-white shrink-0 mt-0.5">
                        <Check className="w-3.5 h-3.5" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sequence Frame Rate (FPS) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-blue-400" />
                <span>Sequence Frame Rate</span>
              </label>
              <select
                value={selectedFps}
                onChange={(e) => setSelectedFps(parseFloat(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 font-mono"
              >
                {FRAMERATES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Severity Filter */}
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">
                Include Issues
              </label>
              <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setFilterSeverity('active_only')}
                  className={`flex-1 py-1 rounded-lg font-medium transition ${
                    filterSeverity === 'active_only'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Only export issues that have not been approved or dismissed"
                >
                  Active Only ({issues.filter((i) => i.triageStatus !== 'approved_intentional' && i.triageStatus !== 'dismissed').length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterSeverity('critical_warning')}
                  className={`flex-1 py-1 rounded-lg font-medium transition ${
                    filterSeverity === 'critical_warning'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Must Fix ({issues.filter((i) => i.triageStatus !== 'approved_intentional' && i.triageStatus !== 'dismissed' && ['critical', 'warning'].includes((i.severity || '').toLowerCase())).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterSeverity('all')}
                  className={`flex-1 py-1 rounded-lg font-medium transition ${
                    filterSeverity === 'all'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All ({issues.length})
                </button>
              </div>
            </div>
          </div>

          {/* Quick Import Instructions Info Box */}
          <div className="bg-slate-950/80 border border-slate-800/80 rounded-2xl p-3.5 text-xs text-slate-300 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-200">
              <Info className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>How to import into {currentNleInfo.name}:</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed pl-6">
              {selectedNle === 'premiere' && (
                <>Open your sequence in Premiere Pro. Go to <strong>Window &gt; Markers</strong>, click the markers panel menu, and choose <strong>Import Markers</strong> (or drag the downloaded CSV onto your timeline).</>
              )}
              {selectedNle === 'resolve' && (
                <>Right-click your timeline in DaVinci Resolve, select <strong>Timelines &gt; Import &gt; Timeline Markers from EDL...</strong>, and select the downloaded <code>.edl</code> file. Markers will appear color-coded directly on clips.</>
              )}
              {selectedNle === 'finalcut' && (
                <>In Final Cut Pro, choose <strong>File &gt; Import &gt; XML...</strong> and select the downloaded <code>.fcpxml</code> file. A new event with chapter markers and issue notes will be created automatically.</>
              )}
            </p>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 px-5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-400 font-mono">
            {targetIssues.length} markers ready for export
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition active:scale-95"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download {currentNleInfo.extension}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
