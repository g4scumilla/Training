import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Camera,
  Check,
  ClipboardCheck,
  ClipboardPaste,
  Copy,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  FolderArchive,
  Image as ImageIcon,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { DEFAULT_DRIVE_FOLDER_ID } from '../data/trainingRoster';
import { getAccessToken } from '../services/auth';
import {
  buildRowFromForm,
  deleteSheetRow,
  updateSheetRow,
} from '../services/googleApi';
import { parsePastedSheetText } from '../services/localStore';
import {
  AiComplianceBrief,
  ConfirmActionState,
  GuardProfile,
  NormalizedTrainingRecord,
  TrainerProfile,
  WorkspaceConfig,
} from '../types/training';
import { DriveImage } from './DriveImage';
import { ExportEmailModal } from './ExportEmailModal';
import { G4SLogo } from './G4SLogo';

type AppSection = 'records' | 'g4s_report' | 'directory' | 'pictures' | 'scripts';

interface RecordsViewProps {
  config: WorkspaceConfig | null;
  isGoogleConnected: boolean;
  onConnectGoogle: () => void;
  records: NormalizedTrainingRecord[];
  recordHeaders: string[];
  guardProfiles: GuardProfile[];
  trainerProfiles: TrainerProfile[];
  guardsCount: number;
  clientsCount: number;
  trainersCount: number;
  topicsCount: number;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onOpenLogModal: () => void;
  requestConfirmation: (action: ConfirmActionState) => void;
  onLocalBulkImportRecords: (rows: string[][], replaceWithHeaders: boolean) => void;
  onLocalUpdateRecord: (rowZeroIndex: number, updatedRow: string[]) => void;
  onLocalDeleteRecord: (rowZeroIndex: number) => void;
  onNavigateSection?: (section: AppSection) => void;
}

function getExpiryState(expiryDate: string): 'overdue' | 'due_soon' | 'valid' | 'none' {
  if (!expiryDate) return 'none';
  const parsed = new Date(expiryDate);
  if (Number.isNaN(parsed.getTime())) return 'none';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((parsed.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return 'overdue';
  if (diffDays <= 30) return 'due_soon';
  return 'valid';
}

export const RecordsView: React.FC<RecordsViewProps> = ({
  config,
  isGoogleConnected,
  onConnectGoogle,
  records,
  recordHeaders,
  guardProfiles,
  trainerProfiles,
  guardsCount,
  clientsCount,
  trainersCount,
  topicsCount,
  loading,
  onRefresh,
  onOpenLogModal,
  requestConfirmation,
  onLocalBulkImportRecords,
  onLocalUpdateRecord,
  onLocalDeleteRecord,
  onNavigateSection,
}) => {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'completed' | 'pending' | 'alerts'>('all');
  const [clientFilter, setClientFilter] = useState('');
  const [guardFilter, setGuardFilter] = useState('');
  const [trainerFilter, setTrainerFilter] = useState('');
  const [topicFilter, setTopicFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [previewRecord, setPreviewRecord] = useState<NormalizedTrainingRecord | null>(null);
  const [editingRecord, setEditingRecord] = useState<NormalizedTrainingRecord | null>(null);
  const [editForm, setEditForm] = useState({
    date: '',
    clock: '',
    guard: '',
    designation: '',
    client: '',
    trainer: '',
    topic: '',
    durationHours: '',
    expiryDate: '',
    status: 'Completed',
    photoUrl: '',
    notes: '',
  });
  const [showPastePanel, setShowPastePanel] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [firstRowHeaders, setFirstRowHeaders] = useState(false);

  const [aiBrief, setAiBrief] = useState<AiComplianceBrief | null>(null);
  const [loadingBrief, setLoadingBrief] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const parsedPasteRows = useMemo(() => parsePastedSheetText(pasteText), [pasteText]);

  const filterOptions = useMemo(() => {
    const uniqueSorted = (vals: string[]) =>
      Array.from(new Set(vals.map((v) => v.trim()).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      );
    return {
      clients: uniqueSorted(records.map((r) => r.client)),
      guards: uniqueSorted(records.map((r) => r.guard)),
      trainers: uniqueSorted(records.map((r) => r.trainer)),
      topics: uniqueSorted(records.map((r) => r.topic)),
    };
  }, [records]);

  const stats = useMemo(() => {
    const linkedPhotos = records.filter((r) => Boolean(r.photoUrl || r.photoFileId)).length;
    const completedCount = records.filter((r) =>
      r.status.toLowerCase().includes('complete')
    ).length;
    const alerts = records.filter((r) => {
      const s = getExpiryState(r.expiryDate);
      return s === 'overdue' || s === 'due_soon';
    }).length;
    const uniqueGuards = new Set(records.map((r) => r.guard.toLowerCase()).filter(Boolean)).size;
    return {
      total: records.length,
      completedCount,
      linkedPhotos,
      alerts,
      uniqueGuards,
    };
  }, [records]);

  const rosterOverview = useMemo(() => {
    const designationCounts = new Map<string, number>();
    const zoneCounts = new Map<string, number>();
    const siteCounts = new Map<string, number>();

    for (const g of guardProfiles) {
      const desig = (g.designation || 'Security Personnel').trim();
      designationCounts.set(desig, (designationCounts.get(desig) || 0) + 1);

      const zonePart = (g.contact || '').split('·')[0].trim();
      if (zonePart) {
        zoneCounts.set(zonePart, (zoneCounts.get(zonePart) || 0) + 1);
      }

      const site = (g.client || '').trim();
      if (site) {
        siteCounts.set(site, (siteCounts.get(site) || 0) + 1);
      }
    }

    const designations = Array.from(designationCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    const zones = Array.from(zoneCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const topSites = Array.from(siteCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    return {
      designations,
      zones,
      topSites,
      maxDesignation: designations[0]?.[1] || 1,
    };
  }, [guardProfiles]);

  const driveFolderUrl = `https://drive.google.com/drive/folders/${
    config?.driveFolderId || DEFAULT_DRIVE_FOLDER_ID
  }`;

  const filteredRecords = useMemo(() => {
    const q = search.toLowerCase().trim();
    return records.filter((rec) => {
      if (filterMode === 'completed' && !rec.status.toLowerCase().includes('complete')) {
        return false;
      }
      if (filterMode === 'pending' && !rec.status.toLowerCase().includes('pending')) {
        return false;
      }
      if (filterMode === 'alerts') {
        const exp = getExpiryState(rec.expiryDate);
        if (exp !== 'overdue' && exp !== 'due_soon') return false;
      }
      if (clientFilter && rec.client !== clientFilter) return false;
      if (guardFilter && rec.guard !== guardFilter) return false;
      if (trainerFilter && rec.trainer !== trainerFilter) return false;
      if (topicFilter && rec.topic !== topicFilter) return false;
      if (dateFrom && rec.date && rec.date < dateFrom) return false;
      if (dateTo && rec.date && rec.date > dateTo) return false;
      if (!q) return true;
      return [
        rec.recordId,
        rec.clock,
        rec.guard,
        rec.designation,
        rec.client,
        rec.trainer,
        rec.topic,
        rec.date,
        rec.notes,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [
    records,
    search,
    filterMode,
    clientFilter,
    guardFilter,
    trainerFilter,
    topicFilter,
    dateFrom,
    dateTo,
  ]);

  const hasActiveFilters = Boolean(
    search ||
      filterMode !== 'all' ||
      clientFilter ||
      guardFilter ||
      trainerFilter ||
      topicFilter ||
      dateFrom ||
      dateTo
  );

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (clientFilter) parts.push(`Client: ${clientFilter}`);
    if (guardFilter) parts.push(`Guard: ${guardFilter}`);
    if (trainerFilter) parts.push(`Trainer: ${trainerFilter}`);
    if (topicFilter) parts.push(`Topic: ${topicFilter}`);
    if (dateFrom || dateTo) parts.push(`Dates: ${dateFrom || '...'} to ${dateTo || '...'}`);
    if (filterMode !== 'all') parts.push(`Status: ${filterMode}`);
    if (search.trim()) parts.push(`Search: "${search.trim()}"`);
    return parts.length > 0 ? parts.join(' · ') : 'All training records';
  }, [clientFilter, guardFilter, trainerFilter, topicFilter, dateFrom, dateTo, filterMode, search]);

  const clearAllFilters = () => {
    setSearch('');
    setFilterMode('all');
    setClientFilter('');
    setGuardFilter('');
    setTrainerFilter('');
    setTopicFilter('');
    setDateFrom('');
    setDateTo('');
  };

  const handleGenerateComplianceBrief = async () => {
    setLoadingBrief(true);
    setBriefError(null);
    try {
      const token = await getAccessToken();
      const requestHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        requestHeaders.Authorization = `Bearer ${token}`;
      }

      const res = await fetch('/api/ai/compliance-brief', {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify({
          todayIso: new Date().toISOString().slice(0, 10),
          records: records.slice(0, 120).map((r) => ({
            date: r.date,
            guard: r.guard,
            client: r.client,
            trainer: r.trainer,
            topic: r.topic,
            expiryDate: r.expiryDate,
            status: r.status,
            hasPhoto: Boolean(r.photoUrl),
          })),
          guards: Array.from(new Set(records.map((r) => r.guard).filter(Boolean))),
          clients: Array.from(new Set(records.map((r) => r.client).filter(Boolean))),
          trainers: Array.from(new Set(records.map((r) => r.trainer).filter(Boolean))),
          topics: Array.from(new Set(records.map((r) => r.topic).filter(Boolean))),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate compliance brief.');
      setAiBrief(data as AiComplianceBrief);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Compliance analysis failed.');
    } finally {
      setLoadingBrief(false);
    }
  };

  const handleImportPasted = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedPasteRows.length === 0) return;
    onLocalBulkImportRecords(parsedPasteRows, firstRowHeaders);
    setPasteText('');
    setShowPastePanel(false);
  };

  const handleCopyEmail = async () => {
    if (!aiBrief?.supervisorEmailDraft) return;
    await navigator.clipboard.writeText(aiBrief.supervisorEmailDraft);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 1800);
  };

  const openEditRecord = (rec: NormalizedTrainingRecord) => {
    setEditingRecord(rec);
    setEditForm({
      date: rec.date,
      clock: rec.clock,
      guard: rec.guard,
      designation: rec.designation,
      client: rec.client,
      trainer: rec.trainer,
      topic: rec.topic,
      durationHours: rec.durationHours,
      expiryDate: rec.expiryDate,
      status: rec.status || 'Completed',
      photoUrl: rec.photoUrl,
      notes: rec.notes,
    });
  };

  const handleSaveEditedRecord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;

    const updatedRow = buildRowFromForm(
      recordHeaders,
      {
        recordId: editingRecord.recordId,
        date: editForm.date.trim(),
        clock: editForm.clock.trim(),
        guard: editForm.guard.trim(),
        designation: editForm.designation.trim(),
        client: editForm.client.trim(),
        trainer: editForm.trainer.trim(),
        topic: editForm.topic.trim(),
        durationHours: editForm.durationHours.trim(),
        expiryDate: editForm.expiryDate.trim(),
        status: editForm.status,
        photoUrl: editForm.photoUrl.trim(),
        notes: editForm.notes.trim(),
      },
      editingRecord.rawRow
    );

    if (!isGoogleConnected || !config) {
      onLocalUpdateRecord(editingRecord.rowIndex - 2, updatedRow);
      setEditingRecord(null);
      return;
    }

    const targetRecord = editingRecord;
    requestConfirmation({
      title: 'Update Training Record in Google Sheets?',
      description: `This will overwrite row ${targetRecord.rowIndex} in "${config.tabMapping.records}" of "${config.spreadsheetTitle}".`,
      targetLabel: `Sheet Row ${targetRecord.rowIndex}`,
      details: [
        `Record ID: ${targetRecord.recordId}`,
        `Date: ${editForm.date || '—'}`,
        `Guard: ${editForm.clock ? `${editForm.clock} · ` : ''}${editForm.guard || '—'}`,
        `Topic: ${editForm.topic || '—'}`,
        `Client: ${editForm.client || '—'}`,
        `Status: ${editForm.status}`,
      ],
      confirmLabel: 'Save Changes',
      onConfirm: async () => {
        await updateSheetRow(
          config.spreadsheetId,
          config.tabMapping.records,
          targetRecord.rowIndex,
          updatedRow
        );
        setEditingRecord(null);
        await onRefresh();
      },
    });
  };

  const handleDeleteRecord = (rec: NormalizedTrainingRecord) => {
    if (!isGoogleConnected || !config) {
      requestConfirmation({
        title: 'Delete Training Record?',
        description: 'This will remove the selected training record from your Local Workspace.',
        targetLabel: 'Record to Delete',
        details: [
          `Date: ${rec.date || '—'}`,
          `Guard: ${rec.clock ? `${rec.clock} · ` : ''}${rec.guard || '—'}`,
          `Topic: ${rec.topic || '—'}`,
        ],
        confirmLabel: 'Delete Record',
        destructive: true,
        onConfirm: async () => {
          onLocalDeleteRecord(rec.rowIndex - 2);
        },
      });
      return;
    }

    requestConfirmation({
      title: 'Delete Training Record from Google Sheets?',
      description: `This will permanently remove row ${rec.rowIndex} from "${config.tabMapping.records}" in "${config.spreadsheetTitle}".`,
      targetLabel: `Sheet Row ${rec.rowIndex}`,
      details: [
        `Record ID: ${rec.recordId}`,
        `Date: ${rec.date || '—'}`,
        `Guard: ${rec.clock ? `${rec.clock} · ` : ''}${rec.guard || '—'}`,
        `Topic: ${rec.topic || '—'}`,
      ],
      confirmLabel: 'Delete Row',
      destructive: true,
      onConfirm: async () => {
        await deleteSheetRow(
          config.spreadsheetId,
          config.tabMapping.records,
          rec.rowIndex
        );
        await onRefresh();
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* G4S Brand & Operations Banner */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="h-1 w-full bg-gradient-to-r from-red-700 via-red-600 to-slate-900" />
        <div className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center min-w-0">
            <div className="flex h-16 w-22 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-2">
              <G4SLogo className="h-full w-full" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-red-700">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>G4S Secure Solutions Bangladesh · Comilla Branch</span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 text-balance">
                Security Personnel Training &amp; Compliance Hub
              </h2>
              <p className="max-w-2xl text-xs sm:text-sm leading-relaxed text-slate-600">
                Two-way training ledger synced with Google Sheets, Drive photo &amp; PDF archive, and instant G4S session reporting.
              </p>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 text-xs text-slate-500 tabular-nums">
                <span>
                  {rosterOverview.zones.length > 0
                    ? `Zones: ${rosterOverview.zones.map(([z]) => z).join(', ')}`
                    : 'Comilla Patrol Zones'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {guardsCount} Personnel across {clientsCount} Posts
                </span>
                <span aria-hidden="true">·</span>
                <span className={isGoogleConnected ? 'text-emerald-700 font-medium' : 'text-slate-600 font-medium'}>
                  {isGoogleConnected && config
                    ? `Connected: ${config.spreadsheetTitle}`
                    : 'Local Workspace Active (Ready to Sync)'}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 shrink-0 sm:min-w-[290px]">
            <button
              type="button"
              onClick={onOpenLogModal}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-2.5 text-xs font-medium text-white hover:bg-red-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              Log Training
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection?.('g4s_report')}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 hover:border-slate-400 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileCheck2 className="h-3.5 w-3.5 text-red-700 shrink-0" />
              G4S Report
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection?.('directory')}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 hover:border-slate-400 hover:bg-slate-50 whitespace-nowrap tabular-nums"
            >
              <Users className="h-3.5 w-3.5 text-slate-600 shrink-0" />
              Roster ({guardsCount})
            </button>
            <a
              href={driveFolderUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 hover:border-slate-400 hover:bg-slate-50 whitespace-nowrap"
            >
              <FolderArchive className="h-3.5 w-3.5 text-slate-600 shrink-0" />
              Drive Folder
              <ExternalLink className="h-3 w-3 text-slate-400 shrink-0" />
            </a>
          </div>
        </div>
      </section>

      {/* Bordered KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500">Logged Sessions</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
              <ClipboardCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {stats.total}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.uniqueGuards} guards trained · {stats.completedCount} completed
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500">Master Directory</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-red-700">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {guardsCount} Guards
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {clientsCount} posts · {trainersCount} trainers · {topicsCount} topics
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500">Photo &amp; PDF Archive</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
              <Camera className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {stats.linkedPhotos}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Evidence linked to Drive folder
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500">Renewal Alerts</p>
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 ${
                stats.alerts > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {stats.alerts > 0 ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
            </span>
          </div>
          <p
            className={`mt-2.5 font-display text-2xl font-bold tabular-nums ${
              stats.alerts > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {stats.alerts}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats.alerts > 0 ? 'Expiring within 30 days or overdue' : 'All logged certifications current'}
          </p>
        </div>
      </div>

      {/* Live Branch Intelligence & Workflow Overview */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Designation & Zone Breakdown */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-red-700 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Personnel by Designation
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigateSection?.('directory')}
                className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline whitespace-nowrap"
              >
                Full Roster
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {rosterOverview.designations.map(([role, count], idx) => {
                const widthPct = Math.max(8, Math.round((count / rosterOverview.maxDesignation) * 100));
                return (
                  <div key={role} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 truncate">{role}</span>
                      <span className="font-mono text-slate-600 tabular-nums">{count}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${
                          idx === 0 ? 'bg-slate-900' : 'bg-red-700'
                        }`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {rosterOverview.zones.length > 0 && (
            <div className="mt-5 grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-100 pt-3.5">
              {rosterOverview.zones.slice(0, 3).map(([zoneName, count]) => (
                <div key={zoneName} className="px-2 first:pl-0 last:pr-0">
                  <p className="text-[11px] text-slate-500 truncate">{zoneName}</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {count} guards
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top Deployed Client Posts & Quick Workflow */}
        <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-slate-700 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Top Deployed Client Posts
                </h3>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {clientsCount} active sites · Comilla Branch
              </span>
            </div>

            <div className="mt-3.5 grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {rosterOverview.topSites.map(([siteName, count]) => (
                <div
                  key={siteName}
                  className="flex items-center justify-between gap-2 border-b border-slate-100 py-2 text-xs"
                >
                  <span className="flex items-center gap-2 min-w-0 text-slate-700">
                    <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className="truncate font-medium" title={siteName}>
                      {siteName}
                    </span>
                  </span>
                  <span className="font-mono text-slate-600 tabular-nums shrink-0">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
            <button
              type="button"
              onClick={onOpenLogModal}
              className="group flex items-start gap-2.5 text-left transition-colors hover:text-red-700"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 group-hover:border-red-200 group-hover:bg-red-50 group-hover:text-red-700">
                <Camera className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-slate-900 group-hover:text-red-700">
                  01. Capture &amp; Log
                </span>
                <span className="block text-[11px] text-slate-500">
                  Search Clock ID &amp; attach photo
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={isGoogleConnected ? () => void onRefresh() : onConnectGoogle}
              className="group flex items-start gap-2.5 text-left transition-colors hover:text-red-700"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 group-hover:border-red-200 group-hover:bg-red-50 group-hover:text-red-700">
                <FileSpreadsheet className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-slate-900 group-hover:text-red-700">
                  02. Two-Way Sync
                </span>
                <span className="block text-[11px] text-slate-500">
                  {isGoogleConnected ? 'Refresh live Sheet rows' : 'Connect Google Sheet anytime'}
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection?.('g4s_report')}
              className="group flex items-start gap-2.5 text-left transition-colors hover:text-red-700"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 group-hover:border-red-200 group-hover:bg-red-50 group-hover:text-red-700">
                <Mail className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-slate-900 group-hover:text-red-700">
                  03. G4S Doc &amp; Mail
                </span>
                <span className="block text-[11px] text-slate-500">
                  Export PDF/Doc &amp; email report
                </span>
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search guard, clock, client, trainer, or topic..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'completed', label: 'Completed' },
                { id: 'pending', label: 'Pending Review' },
                { id: 'alerts', label: 'Renewal Alerts' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 tabular-nums"
          >
            <Mail className="h-3.5 w-3.5 text-red-700" />
            Send Report ({filteredRecords.length})
          </button>

          <button
            type="button"
            onClick={handleGenerateComplianceBrief}
            disabled={loadingBrief || records.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {loadingBrief ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-red-700" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-red-700" />
            )}
            AI Brief
          </button>

          <button
            type="button"
            onClick={onOpenLogModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Training
          </button>
        </div>
      </div>

      {/* Multi-Field Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="mb-2.5 flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
            Filter Training Records
          </span>
          <span className="tabular-nums">{filteredRecords.length} matching records</span>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            aria-label="Filter by client"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">All Clients</option>
            {filterOptions.clients.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={guardFilter}
            onChange={(e) => setGuardFilter(e.target.value)}
            aria-label="Filter by guard"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">All Guards</option>
            {filterOptions.guards.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <select
            value={trainerFilter}
            onChange={(e) => setTrainerFilter(e.target.value)}
            aria-label="Filter by trainer"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">All Trainers</option>
            {filterOptions.trainers.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={topicFilter}
            onChange={(e) => setTopicFilter(e.target.value)}
            aria-label="Filter by topic"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">All Topics</option>
            {filterOptions.topics.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            title="From date"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800"
          />

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="To date"
              title="To date"
              className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800"
            />
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap shrink-0"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {briefError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {briefError}
        </div>
      )}

      {aiBrief && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                AI Training Compliance Brief
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{aiBrief.summary}</p>
            </div>
            <button
              type="button"
              onClick={() => setAiBrief(null)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Dismiss compliance brief"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2 border-t border-slate-200 pt-4">
            <div>
              <h4 className="text-xs font-semibold text-slate-800">Alerts & Gaps</h4>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-600 list-disc pl-4">
                {aiBrief.overdueAlerts.length > 0 ? (
                  aiBrief.overdueAlerts.map((item, i) => <li key={i}>{item}</li>)
                ) : (
                  <li>No immediate overdue alerts detected.</li>
                )}
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-slate-800">Automation Recommendations</h4>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-600 list-disc pl-4">
                {aiBrief.recommendations.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-semibold text-slate-800">Supervisor Email Draft</h4>
              <button
                type="button"
                onClick={handleCopyEmail}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800"
              >
                {copiedEmail ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedEmail ? 'Copied' : 'Copy Email'}
              </button>
            </div>
            <pre className="whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-3 font-sans text-xs text-slate-700">
              {aiBrief.supervisorEmailDraft}
            </pre>
          </div>
        </div>
      )}

      {/* Records Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/60 px-4 py-3 text-xs text-slate-500">
          <span className="inline-flex items-center gap-2">
            <FileSpreadsheet className="h-3.5 w-3.5 text-slate-400" />
            {isGoogleConnected && config ? (
              <>
                Google Sheet Tab:{' '}
                <strong className="font-medium text-slate-800">{config.tabMapping.records}</strong>
              </>
            ) : (
              <>
                Source: <strong className="font-medium text-slate-800">Local Workspace Storage</strong>
              </>
            )}
          </span>
          {isGoogleConnected && config ? (
            <a
              href={`https://docs.google.com/spreadsheets/d/${config.spreadsheetId}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline"
            >
              Open in Google Sheets
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowPastePanel((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
              >
                <ClipboardPaste className="h-3.5 w-3.5 text-red-700" />
                Paste from Sheet
              </button>
              <button
                type="button"
                onClick={onConnectGoogle}
                className="text-xs font-medium text-red-700 hover:underline"
              >
                Connect Google Sheet later
              </button>
            </div>
          )}
        </div>

        {showPastePanel && !isGoogleConnected && (
          <form
            onSubmit={handleImportPasted}
            className="border-b border-slate-200 bg-slate-50 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-800">
                Paste Training Records from Google Sheets ({recordHeaders.join(' | ')})
              </p>
              <button
                type="button"
                onClick={() => setShowPastePanel(false)}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Cancel
              </button>
            </div>
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Copy rows from your Training Records sheet and paste them here..."
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={firstRowHeaders}
                  onChange={(e) => setFirstRowHeaders(e.target.checked)}
                  className="rounded border-slate-300 text-red-700"
                />
                <span>First row contains headers (replaces current rows)</span>
              </label>
              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-500 tabular-nums">
                  {parsedPasteRows.length} row(s)
                </span>
                <button
                  type="submit"
                  disabled={parsedPasteRows.length === 0}
                  className="rounded-md bg-red-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-800 disabled:bg-red-300"
                >
                  Import Rows
                </button>
              </div>
            </div>
          </form>
        )}

        {loading ? (
          <div className="divide-y divide-slate-100">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="h-11 px-4 flex items-center gap-4">
                <div className="h-3 w-20 rounded bg-slate-100 animate-pulse" />
                <div className="h-3 w-36 rounded bg-slate-100 animate-pulse" />
                <div className="h-3 w-28 rounded bg-slate-100 animate-pulse" />
                <div className="h-3 flex-1 rounded bg-slate-100 animate-pulse" />
              </div>
            ))}
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
              <ClipboardCheck className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900">
              {records.length === 0
                ? 'No training sessions logged yet'
                : 'No records match your current filter'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              Log a training session for your 270 Comilla Branch personnel, create a G4S Session Report, or paste rows from Google Sheets.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onOpenLogModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Log First Training Record
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection?.('g4s_report')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-red-700" />
                Build G4S Session Report
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Date</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Clock</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Guard</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Topic</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Client</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Trainer</th>
                  <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Hours</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Expiry</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Status</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Picture</th>
                  <th className="px-3 py-2.5 text-right font-medium whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.map((rec) => {
                  const expState = getExpiryState(rec.expiryDate);
                  return (
                    <tr key={`${rec.rowIndex}-${rec.recordId}`} className="h-10 hover:bg-slate-50">
                      <td className="px-4 py-2 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {rec.date || '—'}
                      </td>
                      <td className="px-4 py-2 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {rec.clock || '—'}
                      </td>
                      <td className="px-4 py-2 font-medium text-slate-900 whitespace-nowrap">
                        {rec.guard || '—'}
                        {rec.designation ? (
                          <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                            · {rec.designation}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2 text-slate-800 max-w-[200px] truncate">
                        {rec.topic || '—'}
                      </td>
                      <td className="px-4 py-2 text-slate-600 whitespace-nowrap">
                        {rec.client || '—'}
                      </td>
                      <td className="px-4 py-2 text-slate-600 whitespace-nowrap">
                        {rec.trainer || '—'}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {rec.durationHours || '—'}
                      </td>
                      <td className="px-4 py-2 font-mono tabular-nums whitespace-nowrap">
                        {rec.expiryDate ? (
                          <span
                            className={
                              expState === 'overdue'
                                ? 'text-red-700 font-medium'
                                : expState === 'due_soon'
                                ? 'text-amber-700 font-medium'
                                : 'text-slate-600'
                            }
                          >
                            {rec.expiryDate}
                            {expState === 'overdue'
                              ? ' (Overdue)'
                              : expState === 'due_soon'
                              ? ' (Due soon)'
                              : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        <span
                          className={
                            rec.status.toLowerCase().includes('complete')
                              ? 'text-emerald-700 font-medium'
                              : rec.status.toLowerCase().includes('pending')
                              ? 'text-amber-700 font-medium'
                              : 'text-slate-700'
                          }
                        >
                          {rec.status}
                        </span>
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        {rec.photoFileId || rec.photoUrl.startsWith('data:image/') ? (
                          <button
                            type="button"
                            onClick={() => setPreviewRecord(rec)}
                            className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                          >
                            <ImageIcon className="h-3.5 w-3.5" />
                            View Photo
                          </button>
                        ) : rec.photoUrl ? (
                          <a
                            href={rec.photoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                          >
                            Link
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-slate-400">None</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditRecord(rec)}
                            className="rounded p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-700"
                            aria-label="Edit record"
                            title="Edit record"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(rec)}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            aria-label="Delete record"
                            title="Delete record"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Photo Preview Modal */}
      {previewRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {previewRecord.guard} · {previewRecord.topic}
                </h3>
                <p className="text-xs text-slate-500">
                  {previewRecord.date} · {previewRecord.client || 'No client'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRecord(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="aspect-[16/10] w-full bg-slate-100">
              <DriveImage
                fileId={previewRecord.photoFileId}
                directUrl={
                  previewRecord.photoUrl.startsWith('data:image/')
                    ? previewRecord.photoUrl
                    : undefined
                }
                alt={`${previewRecord.guard} training photo`}
                className="h-full w-full object-contain"
              />
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs">
              <span className="text-slate-600 truncate">{previewRecord.notes || 'No remarks'}</span>
              {previewRecord.photoUrl && previewRecord.photoUrl.startsWith('https://') && (
                <a
                  href={previewRecord.photoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline shrink-0 ml-4"
                >
                  Open in Drive
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Edit Record Modal */}
      {editingRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-record-title"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 id="edit-record-title" className="text-sm font-semibold text-slate-900">
                  Edit Training Record ({editingRecord.recordId})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {isGoogleConnected
                    ? `Updates Row ${editingRecord.rowIndex} directly in Google Sheets.`
                    : 'Updates this record in your Local Workspace.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close edit dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedRecord} className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Training Date</span>
                  <input
                    type="date"
                    value={editForm.date}
                    onChange={(e) => setEditForm((p) => ({ ...p, date: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Expiry Date</span>
                  <input
                    type="date"
                    value={editForm.expiryDate}
                    onChange={(e) => setEditForm((p) => ({ ...p, expiryDate: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Clock</span>
                  <input
                    type="text"
                    value={editForm.clock}
                    onChange={(e) => setEditForm((p) => ({ ...p, clock: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Guard Name</span>
                  <input
                    type="text"
                    required
                    value={editForm.guard}
                    onChange={(e) => setEditForm((p) => ({ ...p, guard: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Designation</span>
                  <input
                    type="text"
                    value={editForm.designation}
                    onChange={(e) => setEditForm((p) => ({ ...p, designation: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Client / Site</span>
                  <input
                    type="text"
                    value={editForm.client}
                    onChange={(e) => setEditForm((p) => ({ ...p, client: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Trainer</span>
                  <input
                    type="text"
                    value={editForm.trainer}
                    onChange={(e) => setEditForm((p) => ({ ...p, trainer: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Topic / Course</span>
                  <input
                    type="text"
                    required
                    value={editForm.topic}
                    onChange={(e) => setEditForm((p) => ({ ...p, topic: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Hours</span>
                  <input
                    type="text"
                    value={editForm.durationHours}
                    onChange={(e) => setEditForm((p) => ({ ...p, durationHours: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Status</span>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                  >
                    <option value="Completed">Completed</option>
                    <option value="Pending Review">Pending Review</option>
                    <option value="Scheduled">Scheduled</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Photo Link</span>
                <input
                  type="text"
                  value={editForm.photoUrl}
                  onChange={(e) => setEditForm((p) => ({ ...p, photoUrl: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Remarks / Notes</span>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                />
              </label>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setEditingRecord(null)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
                >
                  {isGoogleConnected ? 'Review & Update Sheet' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ExportEmailModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        config={config}
        isGoogleConnected={isGoogleConnected}
        onConnectGoogle={onConnectGoogle}
        records={filteredRecords}
        guards={guardProfiles}
        trainers={trainerProfiles}
        filterSummary={filterSummary}
        requestConfirmation={requestConfirmation}
      />
    </div>
  );
};
