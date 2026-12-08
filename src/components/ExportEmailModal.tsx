import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Mail,
  X,
} from 'lucide-react';
import { DEFAULT_DRIVE_FOLDER_ID } from '../data/trainingRoster';
import {
  createFormattedTrainingDoc,
  createG4STrainingDoc,
  EmailAttachmentPayload,
  exportGoogleDocBinary,
  REPORT_COLUMN_LABELS,
  sendTrainingReportEmail,
  uploadBlobToDrive,
} from '../services/googleApi';
import {
  exportCustomTableDocLocal,
  exportCustomTablePdfLocal,
  exportG4SDocLocal,
  exportG4SPdfLocal,
} from '../utils/localExport';
import {
  ConfirmActionState,
  G4SSessionReportData,
  GuardProfile,
  NormalizedTrainingRecord,
  ReportColumnKey,
  ReportFormatConfig,
  TrainerProfile,
  WorkspaceConfig,
} from '../types/training';

interface ExportEmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: WorkspaceConfig | null;
  isGoogleConnected: boolean;
  onConnectGoogle?: () => void;
  records: NormalizedTrainingRecord[];
  guards?: GuardProfile[];
  trainers?: TrainerProfile[];
  filterSummary: string;
  requestConfirmation: (action: ConfirmActionState) => void;
}

const FORMAT_STORAGE_KEY = 'guardtrack_report_format_v1';

const ALL_COLUMNS: ReportColumnKey[] = [
  'date',
  'clock',
  'guard',
  'designation',
  'client',
  'trainer',
  'topic',
  'durationHours',
  'expiryDate',
  'status',
  'photoUrl',
  'notes',
  'recordId',
];

const DEFAULT_FORMAT: ReportFormatConfig = {
  title: 'G4S Security Personnel Training',
  subtitle: '',
  introText:
    'Please find below the filtered training compliance records and verification links.',
  footerText: 'Prepared with G4S Training Operations.',
  columns: ['date', 'clock', 'guard', 'designation', 'client', 'trainer', 'topic', 'status'],
  customInstructions: '',
};

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function getPreviewCell(rec: NormalizedTrainingRecord, col: ReportColumnKey): string {
  switch (col) {
    case 'recordId':
      return rec.recordId || '—';
    case 'date':
      return rec.date || '—';
    case 'clock':
      return rec.clock || '—';
    case 'guard':
      return rec.guard || '—';
    case 'designation':
      return rec.designation || '—';
    case 'client':
      return rec.client || '—';
    case 'trainer':
      return rec.trainer || '—';
    case 'topic':
      return rec.topic || '—';
    case 'durationHours':
      return rec.durationHours || '—';
    case 'expiryDate':
      return rec.expiryDate || '—';
    case 'status':
      return rec.status || '—';
    case 'photoUrl':
      return rec.photoUrl ? 'Drive Link' : '—';
    case 'notes':
      return rec.notes || '—';
  }
}

function openMailtoDraft(params: { to: string; cc?: string; subject: string; body: string }) {
  const safeTo = params.to
    .split(',')
    .map((s) => encodeURIComponent(s.trim()))
    .filter(Boolean)
    .join(',');
  const query = new URLSearchParams();
  if (params.cc) query.set('cc', params.cc);
  if (params.subject) query.set('subject', params.subject);
  if (params.body) query.set('body', params.body);
  const a = document.createElement('a');
  a.href = `mailto:${safeTo}?${query.toString().replace(/\+/g, '%20')}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export const ExportEmailModal: React.FC<ExportEmailModalProps> = ({
  isOpen,
  onClose,
  config,
  isGoogleConnected,
  onConnectGoogle,
  records,
  guards = [],
  trainers = [],
  filterSummary,
  requestConfirmation,
}) => {
  const [templateMode, setTemplateMode] = useState<'g4s' | 'custom'>('g4s');
  const [format, setFormat] = useState<ReportFormatConfig>(() => {
    try {
      const saved = localStorage.getItem(FORMAT_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_FORMAT, ...(JSON.parse(saved) as Partial<ReportFormatConfig>) };
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_FORMAT;
  });

  const [recipientTo, setRecipientTo] = useState('');
  const [recipientCc, setRecipientCc] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [attachPdf, setAttachPdf] = useState(true);
  const [attachDocx, setAttachDocx] = useState(true);
  const [includeDocLink, setIncludeDocLink] = useState(true);

  const [lastResult, setLastResult] = useState<{
    docUrl: string;
    sentTo?: string;
    message?: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const g4sPayload: G4SSessionReportData = useMemo(() => {
    const uniqueTrainers = Array.from(
      new Set(
        records
          .flatMap((r) => r.trainer.split(','))
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );
    const trainerRows = uniqueTrainers.map((name, idx) => {
      const matched = trainers.find(
        (tr) => tr.name.toLowerCase().trim() === name.toLowerCase().trim()
      );
      return {
        id: `tr-${idx}`,
        name,
        designation: matched?.designation || 'Trainer',
        remarks: matched?.specialty || '',
      };
    });

    const uniqueTopics = Array.from(
      new Set(
        records
          .flatMap((r) => r.topic.split(','))
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );

    const uniqueClients = Array.from(
      new Set(records.map((r) => r.client.trim()).filter(Boolean))
    );
    const uniqueDates = Array.from(
      new Set(records.map((r) => r.date.trim()).filter(Boolean))
    );

    const attendees = records.map((rec, idx) => {
      const guardProfile = guards.find(
        (g) =>
          (rec.clock && g.clock.toLowerCase() === rec.clock.toLowerCase()) ||
          (rec.guard && g.name.toLowerCase() === rec.guard.toLowerCase())
      );
      return {
        id: `att-${rec.rowIndex}-${idx}`,
        clock: rec.clock || guardProfile?.clock || '—',
        name: rec.guard || guardProfile?.name || '—',
        designation: rec.designation || guardProfile?.designation || 'Security Guard',
        remarks: rec.notes || rec.status || 'Attended',
      };
    });

    return {
      headerTitle: format.title || 'G4S Security Personnel Training',
      date:
        uniqueDates.length === 1
          ? uniqueDates[0]
          : uniqueDates.length > 1
          ? `${uniqueDates[uniqueDates.length - 1]} – ${uniqueDates[0]}`
          : new Date().toISOString().slice(0, 10),
      client: uniqueClients.join(', '),
      location: '',
      trainers: trainerRows,
      topics: uniqueTopics,
      attendees,
      footerNote: format.footerText,
    };
  }, [records, guards, trainers, format.title, format.footerText]);

  useEffect(() => {
    if (isOpen) {
      setLastResult(null);
      setError(null);
      setFormat((prev) => ({
        ...prev,
        subtitle: prev.subtitle || filterSummary,
      }));
      setEmailSubject(
        `${
          templateMode === 'g4s'
            ? 'G4S Security Personnel Training'
            : format.title || 'Training Records Report'
        } (${records.length} records)`
      );
      setEmailBody(
        [
          'Hello,',
          '',
          `Attached is the training records report (${filterSummary}, ${records.length} record${records.length === 1 ? '' : 's'}).`,
          '',
          'Regards,',
        ].join('\n')
      );
    }
  }, [isOpen, filterSummary, records.length, templateMode]);

  useEffect(() => {
    try {
      localStorage.setItem(FORMAT_STORAGE_KEY, JSON.stringify(format));
    } catch {
      // Ignore storage errors
    }
  }, [format]);

  if (!isOpen) return null;

  const toggleColumn = (col: ReportColumnKey) => {
    setFormat((prev) => {
      const exists = prev.columns.includes(col);
      if (exists && prev.columns.length === 1) return prev;
      return {
        ...prev,
        columns: exists
          ? prev.columns.filter((c) => c !== col)
          : [...prev.columns, col],
      };
    });
  };

  const safeFileSlug =
    (templateMode === 'g4s' ? 'g4s-security-personnel-training' : format.title || 'training-report')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'training-report';

  const createSelectedGoogleDoc = async () => {
    const folderId = config?.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
    if (templateMode === 'g4s') {
      return await createG4STrainingDoc(g4sPayload, folderId);
    }
    return await createFormattedTrainingDoc(format, records, folderId);
  };

  const runLocalDownload = async (downloadType: 'doc_only' | 'pdf' | 'docx' | 'both') => {
    if (downloadType === 'pdf' || downloadType === 'both') {
      if (templateMode === 'g4s') {
        await exportG4SPdfLocal(g4sPayload, safeFileSlug);
      } else {
        await exportCustomTablePdfLocal(format, records, safeFileSlug);
      }
    }
    if (downloadType === 'doc_only' || downloadType === 'docx' || downloadType === 'both') {
      if (templateMode === 'g4s') {
        await exportG4SDocLocal(g4sPayload, safeFileSlug);
      } else {
        exportCustomTableDocLocal(format, records, safeFileSlug);
      }
    }
  };

  const handleGenerateDocAndDownload = async (downloadType: 'doc_only' | 'pdf' | 'docx' | 'both') => {
    setError(null);
    if (records.length === 0) {
      setError('No filtered training records to export.');
      return;
    }

    if (!isGoogleConnected) {
      try {
        await runLocalDownload(downloadType);
        setLastResult({
          docUrl: '',
          message:
            downloadType === 'doc_only'
              ? 'Downloaded Word Document (.doc) to your computer.'
              : downloadType === 'pdf'
              ? 'Downloaded PDF (.pdf) to your computer.'
              : 'Downloaded PDF (.pdf) and Word Document (.doc) to your computer.',
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to export local report.');
      }
      return;
    }

    requestConfirmation({
      title: 'Create Formatted Google Doc & Export?',
      description: `This will create a new Google Doc in your Drive containing ${records.length} filtered training record(s)${
        downloadType === 'doc_only' ? '.' : ` and download the ${downloadType.toUpperCase()} file(s).`
      }`,
      targetLabel: 'Report Summary',
      details: [
        `Template: ${templateMode === 'g4s' ? 'G4S Security Personnel Training (with Logo)' : 'Custom Column Table'}`,
        `Filter: ${filterSummary}`,
        `Records Included: ${records.length}`,
      ],
      confirmLabel: 'Create & Export',
      onConfirm: async () => {
        const { documentId, docUrl } = await createSelectedGoogleDoc();

        if (downloadType === 'pdf' || downloadType === 'both') {
          const pdfBlob = await exportGoogleDocBinary(documentId, 'application/pdf');
          await uploadBlobToDrive(
            pdfBlob,
            `${safeFileSlug}.pdf`,
            'application/pdf',
            config?.driveFolderId || DEFAULT_DRIVE_FOLDER_ID
          );
          downloadBlob(pdfBlob, `${safeFileSlug}.pdf`);
        }
        if (downloadType === 'docx' || downloadType === 'both') {
          const docxBlob = await exportGoogleDocBinary(
            documentId,
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          );
          downloadBlob(docxBlob, `${safeFileSlug}.docx`);
        }

        setLastResult({
          docUrl,
          message:
            downloadType === 'doc_only'
              ? 'Google Doc created in your Drive.'
              : 'Google Doc created and exported file(s) downloaded.',
        });
      },
    });
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (records.length === 0) {
      setError('No filtered training records to send.');
      return;
    }
    if (!recipientTo.trim()) {
      setError('Enter at least one recipient email address.');
      return;
    }
    if (!attachPdf && !attachDocx && (!isGoogleConnected || !includeDocLink)) {
      setError('Select at least one output format (PDF or Document).');
      return;
    }

    if (!isGoogleConnected) {
      try {
        if (attachPdf && attachDocx) {
          await runLocalDownload('both');
        } else if (attachPdf) {
          await runLocalDownload('pdf');
        } else if (attachDocx) {
          await runLocalDownload('doc_only');
        }

        openMailtoDraft({
          to: recipientTo.trim(),
          cc: recipientCc.trim() || undefined,
          subject: emailSubject.trim() || format.title,
          body: `${emailBody.trim()}\n\n(Attach the downloaded ${safeFileSlug} files before sending.)`,
        });

        setLastResult({
          docUrl: '',
          message: 'Files downloaded and email draft opened in your mail client. Connect Google anytime for 1-click Gmail sending.',
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to prepare local email files.');
      }
      return;
    }

    const selectedFormats = [
      attachPdf ? 'PDF (.pdf)' : '',
      attachDocx ? 'Word Doc (.docx)' : '',
      includeDocLink ? 'Google Doc link' : '',
    ].filter(Boolean);

    requestConfirmation({
      title: 'Create Report & Send Email via Gmail?',
      description: `This will generate a Google Doc for ${records.length} filtered training record(s) and send an email from your Gmail account.`,
      targetLabel: 'Email Delivery Details',
      details: [
        `Template: ${templateMode === 'g4s' ? 'G4S Security Personnel Training (with Logo)' : 'Custom Table'}`,
        `To: ${recipientTo.trim()}`,
        ...(recipientCc.trim() ? [`Cc: ${recipientCc.trim()}`] : []),
        `Subject: ${emailSubject.trim() || format.title}`,
        `Formats: ${selectedFormats.join(' + ')}`,
        `Records Included: ${records.length}`,
      ],
      confirmLabel: 'Create & Send Email',
      onConfirm: async () => {
        const { documentId, docUrl } = await createSelectedGoogleDoc();

        const attachments: EmailAttachmentPayload[] = [];
        if (attachPdf) {
          const pdfBlob = await exportGoogleDocBinary(documentId, 'application/pdf');
          await uploadBlobToDrive(
            pdfBlob,
            `${safeFileSlug}.pdf`,
            'application/pdf',
            config?.driveFolderId || DEFAULT_DRIVE_FOLDER_ID
          );
          attachments.push({
            filename: `${safeFileSlug}.pdf`,
            mimeType: 'application/pdf',
            blob: pdfBlob,
          });
        }
        if (attachDocx) {
          const docxBlob = await exportGoogleDocBinary(
            documentId,
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          );
          attachments.push({
            filename: `${safeFileSlug}.docx`,
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            blob: docxBlob,
          });
        }

        const finalBody = includeDocLink
          ? `${emailBody.trim()}\n\nGoogle Doc Link: ${docUrl}`
          : emailBody.trim();

        await sendTrainingReportEmail({
          to: recipientTo.trim(),
          cc: recipientCc.trim() || undefined,
          subject: emailSubject.trim() || format.title,
          bodyText: finalBody,
          attachments,
        });

        setLastResult({
          docUrl,
          sentTo: recipientTo.trim(),
          message: `Email sent to ${recipientTo.trim()} with ${selectedFormats.join(' and ')}.`,
        });
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-email-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="export-email-title" className="text-base font-semibold text-slate-900">
              Export & Email Training Report (PDF & Google Doc)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {records.length} filtered record{records.length === 1 ? '' : 's'} · {filterSummary}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close export and email dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}

          {lastResult && (
            <div className="flex flex-col gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>{lastResult.message}</span>
              </div>
              {lastResult.docUrl && (
                <a
                  href={lastResult.docUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-emerald-800 underline shrink-0"
                >
                  Open Google Doc
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left: Format Selector & Preview */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1 w-fit">
                <button
                  type="button"
                  onClick={() => setTemplateMode('g4s')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    templateMode === 'g4s'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  G4S Security Personnel Format
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateMode('custom')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    templateMode === 'custom'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Custom Column Table
                </button>
              </div>

              {templateMode === 'custom' && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">Report Title</span>
                      <input
                        type="text"
                        value={format.title}
                        onChange={(e) => setFormat((p) => ({ ...p, title: e.target.value }))}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">Subtitle</span>
                      <input
                        type="text"
                        value={format.subtitle}
                        onChange={(e) => setFormat((p) => ({ ...p, subtitle: e.target.value }))}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      />
                    </label>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-slate-700">
                      Included Table Columns
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_COLUMNS.map((col) => {
                        const active = format.columns.includes(col);
                        return (
                          <button
                            key={col}
                            type="button"
                            onClick={() => toggleColumn(col)}
                            className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              active
                                ? 'border-blue-700 bg-blue-50 text-blue-800'
                                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {REPORT_COLUMN_LABELS[col]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Preview Card */}
              <div className="rounded-md border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Document Preview ({records.length} rows)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleGenerateDocAndDownload('doc_only')}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FileText className="h-3 w-3" />
                      {isGoogleConnected ? 'Save Google Doc' : 'Word Doc (.doc)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGenerateDocAndDownload('pdf')}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3 w-3" />
                      Download PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGenerateDocAndDownload('both')}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3 w-3" />
                      {isGoogleConnected ? 'PDF + Word (.docx)' : 'PDF + Doc'}
                    </button>
                  </div>
                </div>

                {templateMode === 'g4s' ? (
                  <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-[11px] space-y-3">
                    <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-2.5">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {g4sPayload.headerTitle}
                        </p>
                        <p className="text-slate-600 mt-0.5">
                          Date: {g4sPayload.date}
                          {g4sPayload.client ? ` · Client: ${g4sPayload.client}` : ''}
                        </p>
                      </div>
                      <img
                        src={`${import.meta.env.BASE_URL}assets/aistudio/G4S_One-Company_Logo_180x136_e4cbde37.png`}
                        alt="G4S Logo"
                        className="h-9 w-auto object-contain shrink-0"
                      />
                    </div>

                    <div>
                      <p className="font-semibold text-slate-800 mb-1">Trainers</p>
                      <div className="overflow-x-auto bg-white border border-slate-200 rounded">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                              <th className="px-2 py-1 font-semibold w-8">SL</th>
                              <th className="px-2 py-1 font-semibold">Trainer Name</th>
                              <th className="px-2 py-1 font-semibold">Designation</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {g4sPayload.trainers.length === 0 ? (
                              <tr>
                                <td colSpan={3} className="px-2 py-1 text-slate-400">
                                  No trainer listed in filtered rows
                                </td>
                              </tr>
                            ) : (
                              g4sPayload.trainers.map((tr, idx) => (
                                <tr key={tr.id}>
                                  <td className="px-2 py-1 font-mono tabular-nums">{idx + 1}</td>
                                  <td className="px-2 py-1">{tr.name}</td>
                                  <td className="px-2 py-1">{tr.designation}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div>
                      <p className="font-semibold text-slate-800 mb-1">Training Topics</p>
                      <p className="text-slate-700">
                        {g4sPayload.topics.length > 0
                          ? g4sPayload.topics.join(' · ')
                          : '—'}
                      </p>
                    </div>

                    <div>
                      <p className="font-semibold text-slate-800 mb-1">
                        Attendees List (first {Math.min(5, g4sPayload.attendees.length)} of{' '}
                        {g4sPayload.attendees.length})
                      </p>
                      <div className="overflow-x-auto bg-white border border-slate-200 rounded">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                              <th className="px-2 py-1 font-semibold w-8">SL</th>
                              <th className="px-2 py-1 font-semibold">Clock</th>
                              <th className="px-2 py-1 font-semibold">Name</th>
                              <th className="px-2 py-1 font-semibold">Designation</th>
                              <th className="px-2 py-1 font-semibold">Remarks</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {g4sPayload.attendees.slice(0, 5).map((att, idx) => (
                              <tr key={att.id}>
                                <td className="px-2 py-1 font-mono tabular-nums">{idx + 1}</td>
                                <td className="px-2 py-1 font-mono">{att.clock}</td>
                                <td className="px-2 py-1">{att.name}</td>
                                <td className="px-2 py-1">{att.designation}</td>
                                <td className="px-2 py-1">{att.remarks}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded border border-slate-200 bg-slate-50 p-3 text-[11px] space-y-2">
                    <p className="text-sm font-semibold text-slate-900">{format.title}</p>
                    {format.subtitle && <p className="text-slate-600">{format.subtitle}</p>}
                    <div className="overflow-x-auto bg-white border border-slate-200 rounded">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                            {format.columns.map((col) => (
                              <th key={col} className="px-2 py-1.5 font-semibold whitespace-nowrap">
                                {REPORT_COLUMN_LABELS[col]}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {records.slice(0, 5).map((rec) => (
                            <tr key={rec.rowIndex}>
                              {format.columns.map((col) => (
                                <td key={col} className="px-2 py-1.5 text-slate-700 whitespace-nowrap">
                                  {getPreviewCell(rec, col)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Send via Gmail */}
            <form
              onSubmit={handleSendEmail}
              className="lg:col-span-5 rounded-md border border-slate-200 bg-white p-4 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-slate-900">
                  {isGoogleConnected ? 'Send Report via Gmail' : 'Prepare Email & Attachments'}
                </h3>

                {!isGoogleConnected && (
                  <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                    Direct Gmail sending unlocks when you connect Google later. Below, you can download the PDF & Word files and open an email draft.
                  </p>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">To (Email)</span>
                  <input
                    type="text"
                    required
                    value={recipientTo}
                    onChange={(e) => setRecipientTo(e.target.value)}
                    placeholder="client@example.com, manager@example.com"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Cc (Optional)</span>
                  <input
                    type="text"
                    value={recipientCc}
                    onChange={(e) => setRecipientCc(e.target.value)}
                    placeholder="supervisor@example.com"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Subject</span>
                  <input
                    type="text"
                    required
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </label>

                <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
                  <span className="block text-xs font-medium text-slate-700">
                    Formats to Include
                  </span>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={attachPdf}
                      onChange={(e) => setAttachPdf(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    <span>PDF file (.pdf)</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={attachDocx}
                      onChange={(e) => setAttachDocx(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    <span>{isGoogleConnected ? 'Word Document (.docx)' : 'Word Document (.doc)'}</span>
                  </label>
                  {isGoogleConnected && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeDocLink}
                        onChange={(e) => setIncludeDocLink(e.target.checked)}
                        className="rounded border-slate-300 text-blue-700"
                      />
                      <span>Include Google Doc link in email body</span>
                    </label>
                  )}
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Message</span>
                  <textarea
                    rows={4}
                    value={emailBody}
                    onChange={(e) => setEmailBody(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={records.length === 0}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-300"
                >
                  <Mail className="h-3.5 w-3.5" />
                  {isGoogleConnected
                    ? 'Review & Send Email (PDF + Doc)'
                    : 'Download Files & Open Mail Draft'}
                </button>
                {!isGoogleConnected && onConnectGoogle && (
                  <button
                    type="button"
                    onClick={onConnectGoogle}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Connect Google Account for Direct Gmail
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
