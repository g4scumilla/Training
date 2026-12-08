import React, { useState } from 'react';
import { Check, Copy, Loader2, Sparkles } from 'lucide-react';
import { getAccessToken } from '../services/auth';
import { AiAppsScriptResult, WorkspaceConfig } from '../types/training';
import { APPS_SCRIPT_PRESETS } from '../utils/appsScriptTemplates';

interface AppsScriptViewProps {
  config: WorkspaceConfig | null;
  headersByTab: Record<string, string[]>;
}

export const AppsScriptView: React.FC<AppsScriptViewProps> = ({
  config,
  headersByTab,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState(APPS_SCRIPT_PRESETS[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [goalPrompt, setGoalPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [customResult, setCustomResult] = useState<AiAppsScriptResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activePreset =
    APPS_SCRIPT_PRESETS.find((p) => p.id === selectedPresetId) || APPS_SCRIPT_PRESETS[0];
  const presetCode = activePreset.buildCode(config);

  const copyText = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleGenerateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalPrompt.trim()) return;
    setGenerating(true);
    setError(null);
    try {
      const token = await getAccessToken();
      const requestHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        requestHeaders.Authorization = `Bearer ${token}`;
      }

      const res = await fetch('/api/ai/apps-script', {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify({
          goal: goalPrompt,
          spreadsheetId: config?.spreadsheetId || '',
          spreadsheetTitle: config?.spreadsheetTitle || 'Training Workbook',
          folderId: config?.driveFolderId || '',
          folderName: config?.driveFolderName || 'Training Photos',
          tabMapping: config?.tabMapping || {
            records: 'Training_Records',
            guards: 'Guards',
            clients: 'Clients',
            trainers: 'Trainers',
            topics: 'Topics',
          },
          headers: headersByTab,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate Apps Script.');
      setCustomResult(data as AiAppsScriptResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Apps Script generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* AI Custom Script Generator */}
      <form
        onSubmit={handleGenerateCustom}
        className="rounded-lg border border-slate-200 bg-white p-5 space-y-3"
      >
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Generate Custom Google Apps Script with AI
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Describe an automation rule and get ready-to-paste `.gs` code using your exact spreadsheet ID, tabs, and Drive folder.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            value={goalPrompt}
            onChange={(e) => setGoalPrompt(e.target.value)}
            placeholder="e.g., When a row is marked Completed, create a PDF certificate in Drive and email the client..."
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
          />
          <button
            type="submit"
            disabled={generating || !goalPrompt.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-300 whitespace-nowrap shrink-0"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {generating ? 'Generating...' : 'Generate Script'}
          </button>
        </div>

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {customResult && (
          <div className="mt-4 space-y-2.5 border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  {customResult.functionName} · {customResult.triggerType}
                </p>
                <p className="text-xs text-slate-600">{customResult.explanation}</p>
              </div>
              <button
                type="button"
                onClick={() => copyText('custom', customResult.scriptCode)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {copiedId === 'custom' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedId === 'custom' ? 'Copied' : 'Copy Code'}
              </button>
            </div>
            <pre className="max-h-80 overflow-auto rounded-md border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
              {customResult.scriptCode}
            </pre>
          </div>
        )}
      </form>

      {/* Parameterized Preset Scripts */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-4 space-y-2">
          {APPS_SCRIPT_PRESETS.map((preset) => {
            const active = preset.id === activePreset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setSelectedPresetId(preset.id)}
                className={`w-full rounded-lg border p-4 text-left transition-colors ${
                  active
                    ? 'border-blue-700 bg-white shadow-sm'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <p className="text-xs font-semibold text-slate-900">{preset.title}</p>
                <p className="mt-1 text-[11px] font-mono text-blue-700">{preset.trigger}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{preset.summary}</p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-900">{activePreset.title}</h3>
              <p className="text-[11px] text-slate-500">
                Paste into Extensions → Apps Script inside "{config?.spreadsheetTitle || 'your Google Sheet'}"
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText(activePreset.id, presetCode)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copiedId === activePreset.id ? (
                <Check className="h-3.5 w-3.5 text-emerald-700" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedId === activePreset.id ? 'Copied' : 'Copy Script'}
            </button>
          </div>
          <pre className="max-h-[460px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
            {presetCode}
          </pre>
        </div>
      </div>
    </div>
  );
};
