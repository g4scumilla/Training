import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Mail,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { DEFAULT_DRIVE_FOLDER_ID } from '../data/trainingRoster';
import {
  batchAppendSheetRows,
  buildRowFromForm,
  createG4STrainingDoc,
  EmailAttachmentPayload,
  exportGoogleDocBinary,
  sendTrainingReportEmail,
  uploadBlobToDrive,
} from '../services/googleApi';
import { exportG4SDocLocal, exportG4SPdfLocal } from '../utils/localExport';
import {
  ConfirmActionState,
  G4SAttendeeRow,
  G4SSessionReportData,
  G4STrainerRow,
  GuardProfile,
  TrainerProfile,
  WorkspaceConfig,
} from '../types/training';

interface G4SReportBuilderViewProps {
  config: WorkspaceConfig | null;
  isGoogleConnected: boolean;
  onConnectGoogle: () => void;
  recordHeaders: string[];
  guards: GuardProfile[];
  clients: string[];
  trainers: TrainerProfile[];
  topics: string[];
  requestConfirmation: (action: ConfirmActionState) => void;
  onSyncSheet: () => Promise<void>;
  onLocalAppendRecords: (rows: string[][]) => void;
}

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

export const G4SReportBuilderView: React.FC<G4SReportBuilderViewProps> = ({
  config,
  isGoogleConnected,
  onConnectGoogle,
  recordHeaders,
  guards,
  clients,
  trainers,
  topics,
  requestConfirmation,
  onSyncSheet,
  onLocalAppendRecords,
}) => {
  const [headerTitle, setHeaderTitle] = useState('G4S Security Personnel Training');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [client, setClient] = useState('');
  const [location, setLocation] = useState('');
  const [footerNote, setFooterNote] = useState('Prepared with G4S Training Operations.');

  // Dynamic Trainers Table (supports 2, 3, or more trainers)
  const [selectedTrainers, setSelectedTrainers] = useState<G4STrainerRow[]>([
    { id: 'tr-1', name: '', designation: '', remarks: '' },
  ]);
  const [trainerSearch, setTrainerSearch] = useState('');

  // Search & Selection of Training Topics from Sheet
  const [topicSearch, setTopicSearch] = useState('');
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [customTopic, setCustomTopic] = useState('');

  // Attendees by Entering Clocks
  const [clockInput, setClockInput] = useState('');
  const [guardQuickSearch, setGuardQuickSearch] = useState('');
  const [attendees, setAttendees] = useState<G4SAttendeeRow[]>([]);

  // Gmail & Export state
  const [recipientTo, setRecipientTo] = useState('');
  const [recipientCc, setRecipientCc] = useState('');
  const [emailSubject, setEmailSubject] = useState('G4S Security Personnel Training Report');
  const [emailBody, setEmailBody] = useState(
    'Hello,\n\nPlease find attached the G4S Security Personnel Training report in PDF and Document format.\n\nRegards,'
  );
  const [attachPdf, setAttachPdf] = useState(true);
  const [attachDocx, setAttachDocx] = useState(true);
  const [includeDocLink, setIncludeDocLink] = useState(true);

  const [statusBanner, setStatusBanner] = useState<{
    message: string;
    docUrl?: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredSheetTrainers = useMemo(() => {
    const q = trainerSearch.toLowerCase().trim();
    if (!q) return trainers;
    return trainers.filter((t) =>
      `${t.name} ${t.designation} ${t.specialty}`.toLowerCase().includes(q)
    );
  }, [trainers, trainerSearch]);

  const filteredSheetTopics = useMemo(() => {
    const q = topicSearch.toLowerCase().trim();
    if (!q) return topics;
    return topics.filter((t) => t.toLowerCase().includes(q));
  }, [topics, topicSearch]);

  const filteredQuickGuards = useMemo(() => {
    const q = guardQuickSearch.toLowerCase().trim();
    if (!q) return guards.slice(0, 12);
    return guards
      .filter((g) => `${g.clock} ${g.name} ${g.designation} ${g.client}`.toLowerCase().includes(q))
      .slice(0, 15);
  }, [guards, guardQuickSearch]);

  const handleAddTrainerFromSheet = (t: TrainerProfile) => {
    setSelectedTrainers((prev) => {
      // Fill first empty row if available
      const emptyIdx = prev.findIndex((row) => !row.name.trim());
      if (emptyIdx >= 0) {
        const next = [...prev];
        next[emptyIdx] = {
          ...next[emptyIdx],
          name: t.name,
          designation: t.designation || 'Trainer',
        };
        return next;
      }
      return [
        ...prev,
        {
          id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: t.name,
          designation: t.designation || 'Trainer',
          remarks: '',
        },
      ];
    });
  };

  const handleAddEmptyTrainerRow = () => {
    setSelectedTrainers((prev) => [
      ...prev,
      {
        id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        designation: '',
        remarks: '',
      },
    ]);
  };

  const toggleTopic = (topicName: string) => {
    setSelectedTopics((prev) =>
      prev.includes(topicName)
        ? prev.filter((t) => t !== topicName)
        : [...prev, topicName]
    );
  };

  const handleAddCustomTopic = () => {
    const clean = customTopic.trim();
    if (!clean) return;
    if (!selectedTopics.includes(clean)) {
      setSelectedTopics((prev) => [...prev, clean]);
    }
    setCustomTopic('');
  };

  const addAttendeeByClockToken = (rawToken: string) => {
    const token = rawToken.trim();
    if (!token) return;

    const match = guards.find(
      (g) =>
        g.clock.toLowerCase() === token.toLowerCase() ||
        g.name.toLowerCase() === token.toLowerCase()
    );

    setAttendees((prev) => {
      const alreadyExists = prev.some(
        (a) => a.clock && match?.clock && a.clock.toLowerCase() === match.clock.toLowerCase()
      );
      if (alreadyExists) return prev;
      return [
        ...prev,
        {
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          clock: match?.clock || token,
          name: match?.name || '',
          designation: match?.designation || 'Security Guard',
          remarks: 'Attended',
        },
      ];
    });
  };

  const handleAddClocksSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const tokens = clockInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    tokens.forEach(addAttendeeByClockToken);
    setClockInput('');
  };

  const handlePickGuardProfile = (g: GuardProfile) => {
    setAttendees((prev) => {
      const exists = prev.some(
        (a) =>
          (g.clock && a.clock.toLowerCase() === g.clock.toLowerCase()) ||
          a.name.toLowerCase() === g.name.toLowerCase()
      );
      if (exists) return prev;
      return [
        ...prev,
        {
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          clock: g.clock || '—',
          name: g.name,
          designation: g.designation || 'Security Guard',
          remarks: 'Attended',
        },
      ];
    });
  };

  const buildReportPayload = (): G4SSessionReportData => ({
    headerTitle: headerTitle.trim() || 'G4S Security Personnel Training',
    date,
    client: client.trim(),
    location: location.trim(),
    trainers: selectedTrainers.filter((t) => t.name.trim() || t.designation.trim()),
    topics: selectedTopics,
    attendees,
    footerNote,
  });

  const handleSaveAttendeesToSheet = () => {
    setError(null);
    const validAttendees = attendees.filter((a) => a.clock.trim() || a.name.trim());
    if (validAttendees.length === 0) {
      setError('Add at least one attendee by entering Clock numbers first.');
      return;
    }

    const trainerSummary = selectedTrainers
      .map((t) => t.name.trim())
      .filter(Boolean)
      .join(', ');
    const topicSummary = selectedTopics.join(', ') || 'General Training';

    const buildRows = () => {
      const baseTs = Date.now().toString().slice(-5);
      return validAttendees.map((att, i) =>
        buildRowFromForm(recordHeaders, {
          recordId: `TR-${baseTs}-${i + 1}`,
          date,
          clock: att.clock,
          guard: att.name,
          designation: att.designation,
          client: client.trim(),
          trainer: trainerSummary,
          topic: topicSummary,
          durationHours: '',
          expiryDate: '',
          status: 'Completed',
          photoUrl: '',
          notes: att.remarks,
        })
      );
    };

    if (!isGoogleConnected || !config) {
      const rows = buildRows();
      onLocalAppendRecords(rows);
      setStatusBanner({
        message: `Saved ${validAttendees.length} attendee record(s) to Local Training Records.`,
      });
      return;
    }

    requestConfirmation({
      title: `Save ${validAttendees.length} Attendee(s) to Google Sheets?`,
      description: `This will append ${validAttendees.length} training record row(s) into "${config.tabMapping.records}" in "${config.spreadsheetTitle}".`,
      targetLabel: 'Session Details',
      details: [
        `Date: ${date}`,
        `Client: ${client || '—'}`,
        `Trainers: ${trainerSummary || '—'}`,
        `Topics: ${topicSummary}`,
        ...validAttendees.map(
          (a, i) => `${i + 1}. Clock ${a.clock} · ${a.name || 'Unnamed'} (${a.designation})`
        ),
      ],
      confirmLabel: 'Append to Sheet',
      onConfirm: async () => {
        const rows = buildRows();
        await batchAppendSheetRows(config.spreadsheetId, config.tabMapping.records, rows);
        await onSyncSheet();
        setStatusBanner({
          message: `Saved ${validAttendees.length} attendee record(s) to "${config.tabMapping.records}".`,
        });
      },
    });
  };

  const handleExportG4SDoc = async (mode: 'doc' | 'pdf' | 'both') => {
    setError(null);
    const payload = buildReportPayload();
    if (payload.attendees.length === 0) {
      setError('Enter at least one Clock number in the Attendees list before exporting.');
      return;
    }

    const slug = `g4s-training-${date || 'report'}`;

    if (!isGoogleConnected || !config) {
      try {
        if (mode === 'pdf' || mode === 'both') {
          await exportG4SPdfLocal(payload, slug);
        }
        if (mode === 'doc' || mode === 'both') {
          await exportG4SDocLocal(payload, slug);
        }
        setStatusBanner({
          message:
            mode === 'doc'
              ? 'Downloaded G4S Training Word Document (.doc) with logo.'
              : mode === 'pdf'
              ? 'Downloaded G4S Training PDF (.pdf) with logo.'
              : 'Downloaded G4S Training PDF and Word Document (.doc) with logo.',
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to export G4S report.');
      }
      return;
    }

    requestConfirmation({
      title: 'Generate G4S Security Personnel Training Report?',
      description:
        'This will create a formatted Google Doc with the G4S logo at top right, Trainers table, Topics, and Attendees list.',
      targetLabel: 'Report Contents',
      details: [
        `Header: ${payload.headerTitle}`,
        `Trainers: ${payload.trainers.map((t) => t.name).filter(Boolean).join(', ') || 'None'}`,
        `Topics: ${payload.topics.join(', ') || 'None'}`,
        `Attendees: ${payload.attendees.length} guard(s)`,
      ],
      confirmLabel: mode === 'doc' ? 'Create Google Doc' : 'Create & Download',
      onConfirm: async () => {
        const targetFolderId = config.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
        const { documentId, docUrl } = await createG4STrainingDoc(payload, targetFolderId);
        if (mode === 'pdf' || mode === 'both') {
          const pdfBlob = await exportGoogleDocBinary(documentId, 'application/pdf');
          await uploadBlobToDrive(pdfBlob, `${slug}.pdf`, 'application/pdf', targetFolderId);
          downloadBlob(pdfBlob, `${slug}.pdf`);
        }
        if (mode === 'both') {
          const docxBlob = await exportGoogleDocBinary(
            documentId,
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          );
          downloadBlob(docxBlob, `${slug}.docx`);
        }
        setStatusBanner({
          message:
            mode === 'doc'
              ? 'G4S Training Google Doc created in Drive.'
              : 'G4S Training Google Doc created and exported.',
          docUrl,
        });
      },
    });
  };

  const handleSendG4SEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const payload = buildReportPayload();
    if (payload.attendees.length === 0) {
      setError('Enter at least one Clock number in the Attendees list before sending.');
      return;
    }
    if (!recipientTo.trim()) {
      setError('Enter at least one recipient email address.');
      return;
    }
    if (!attachPdf && !attachDocx && (!isGoogleConnected || !includeDocLink)) {
      setError('Select PDF or Word Document.');
      return;
    }

    const slug = `g4s-training-${date || 'report'}`;

    if (!isGoogleConnected || !config) {
      try {
        if (attachPdf) {
          await exportG4SPdfLocal(payload, slug);
        }
        if (attachDocx) {
          await exportG4SDocLocal(payload, slug);
        }
        openMailtoDraft({
          to: recipientTo.trim(),
          cc: recipientCc.trim() || undefined,
          subject: emailSubject.trim() || payload.headerTitle,
          body: `${emailBody.trim()}\n\n(Attach the downloaded ${slug} files before sending.)`,
        });
        setStatusBanner({
          message:
            'G4S PDF/Word files downloaded and email draft opened. Connect Google anytime for direct Gmail delivery.',
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to prepare local G4S report.');
      }
      return;
    }

    const formats = [
      attachPdf ? 'PDF (.pdf)' : '',
      attachDocx ? 'Word Doc (.docx)' : '',
      includeDocLink ? 'Google Doc link' : '',
    ].filter(Boolean);

    requestConfirmation({
      title: 'Create G4S Report & Send via Gmail?',
      description:
        'This will generate the G4S Security Personnel Training Google Doc (with top-right logo) and send it via Gmail.',
      targetLabel: 'Email Delivery',
      details: [
        `To: ${recipientTo.trim()}`,
        ...(recipientCc.trim() ? [`Cc: ${recipientCc.trim()}`] : []),
        `Subject: ${emailSubject.trim()}`,
        `Formats: ${formats.join(' + ')}`,
        `Trainers: ${payload.trainers.length} · Topics: ${payload.topics.length} · Attendees: ${payload.attendees.length}`,
      ],
      confirmLabel: 'Create & Send Email',
      onConfirm: async () => {
        const targetFolderId = config.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
        const { documentId, docUrl } = await createG4STrainingDoc(payload, targetFolderId);
        const attachments: EmailAttachmentPayload[] = [];
        if (attachPdf) {
          const pdfBlob = await exportGoogleDocBinary(documentId, 'application/pdf');
          await uploadBlobToDrive(pdfBlob, `${slug}.pdf`, 'application/pdf', targetFolderId);
          attachments.push({
            filename: `${slug}.pdf`,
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
            filename: `${slug}.docx`,
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            blob: docxBlob,
          });
        }

        const bodyText = includeDocLink
          ? `${emailBody.trim()}\n\nGoogle Doc Link: ${docUrl}`
          : emailBody.trim();

        await sendTrainingReportEmail({
          to: recipientTo.trim(),
          cc: recipientCc.trim() || undefined,
          subject: emailSubject.trim() || payload.headerTitle,
          bodyText,
          attachments,
        });

        setStatusBanner({
          message: `G4S Training Report sent to ${recipientTo.trim()} (${formats.join(' + ')}).`,
          docUrl,
        });
      },
    });
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {statusBanner && (
        <div className="flex flex-col gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
            <span>{statusBanner.message}</span>
          </div>
          {statusBanner.docUrl && (
            <a
              href={statusBanner.docUrl}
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

      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left 7 cols: Interactive G4S Session & Format Builder */}
        <div className="xl:col-span-7 space-y-5">
          {/* 1. Header & Session Info */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex-1 space-y-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-500">Report Header</span>
                  <input
                    type="text"
                    value={headerTitle}
                    onChange={(e) => setHeaderTitle(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-900"
                  />
                </label>
              </div>
              <img
                src={`${import.meta.env.BASE_URL}assets/aistudio/G4S_One-Company_Logo_180x136_e4cbde37.png`}
                alt="G4S An Allied Universal Company Logo"
                className="h-14 w-auto object-contain shrink-0"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Training Date</span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Client / Site</span>
                <input
                  type="text"
                  list="g4s-clients-list"
                  value={client}
                  onChange={(e) => setClient(e.target.value)}
                  placeholder="Select or type client..."
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                />
                <datalist id="g4s-clients-list">
                  {Array.from(new Set(clients)).map((c, idx) => (
                    <option key={`${c}-${idx}`} value={c} />
                  ))}
                </datalist>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Location / Venue</span>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Training room or site..."
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                />
              </label>
            </div>
          </section>

          {/* 2. Trainers Table (Dynamic — add 2, 3, or more trainers) */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Trainers Table ({selectedTrainers.filter((t) => t.name.trim()).length})
                </h3>
                <p className="text-xs text-slate-500">
                  Pick trainers from your Sheet or add as many trainer rows as needed.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddEmptyTrainerRow}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Trainer Row
              </button>
            </div>

            {trainers.length > 0 && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={trainerSearch}
                    onChange={(e) => setTrainerSearch(e.target.value)}
                    placeholder="Search Trainers tab to add..."
                    className="w-full rounded border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {filteredSheetTrainers.map((t) => (
                    <button
                      key={t.rowIndex}
                      type="button"
                      onClick={() => handleAddTrainerFromSheet(t)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] text-slate-800 hover:border-blue-700 hover:text-blue-800"
                    >
                      <Plus className="h-3 w-3 text-blue-700" />
                      <span>{t.name}</span>
                      {t.designation && (
                        <span className="text-slate-400">· {t.designation}</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2 font-medium w-10">SL</th>
                    <th className="px-3 py-2 font-medium">Trainer Name</th>
                    <th className="px-3 py-2 font-medium">Designation / Credential</th>
                    <th className="px-3 py-2 font-medium">Remarks</th>
                    <th className="px-2 py-2 w-9" aria-label="Remove" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedTrainers.map((tr, idx) => (
                    <tr key={tr.id}>
                      <td className="px-3 py-1.5 font-mono tabular-nums text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={tr.name}
                          onChange={(e) =>
                            setSelectedTrainers((prev) =>
                              prev.map((row) =>
                                row.id === tr.id ? { ...row, name: e.target.value } : row
                              )
                            )
                          }
                          placeholder="Trainer name"
                          className="w-full rounded border border-slate-200 px-2 py-1 text-xs text-slate-900"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={tr.designation}
                          onChange={(e) =>
                            setSelectedTrainers((prev) =>
                              prev.map((row) =>
                                row.id === tr.id ? { ...row, designation: e.target.value } : row
                              )
                            )
                          }
                          placeholder="Designation / License"
                          className="w-full rounded border border-slate-200 px-2 py-1 text-xs text-slate-900"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={tr.remarks}
                          onChange={(e) =>
                            setSelectedTrainers((prev) =>
                              prev.map((row) =>
                                row.id === tr.id ? { ...row, remarks: e.target.value } : row
                              )
                            )
                          }
                          placeholder="Remarks"
                          className="w-full rounded border border-slate-200 px-2 py-1 text-xs text-slate-900"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        {selectedTrainers.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedTrainers((prev) => prev.filter((r) => r.id !== tr.id))
                            }
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            aria-label="Remove trainer row"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 3. Training Topics (Search & Selection from Sheet) */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Training Topics ({selectedTopics.length} selected)
                </h3>
                <p className="text-xs text-slate-500">
                  Search and select topics directly from your Topics tab.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={topicSearch}
                  onChange={(e) => setTopicSearch(e.target.value)}
                  placeholder="Search topics from Google Sheet..."
                  className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="Or add custom topic..."
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                />
                <button
                  type="button"
                  onClick={handleAddCustomTopic}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="max-h-36 overflow-y-auto rounded-md border border-slate-200 p-2.5 grid gap-1.5 sm:grid-cols-2">
              {filteredSheetTopics.length === 0 ? (
                <p className="text-xs text-slate-500 col-span-2 py-2 text-center">
                  No matching topics in sheet. Use the custom topic box above to add one.
                </p>
              ) : (
                filteredSheetTopics.map((topicName, idx) => {
                  const checked = selectedTopics.includes(topicName);
                  return (
                    <label
                      key={`${topicName}-${idx}`}
                      className={`flex cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-xs ${
                        checked
                          ? 'bg-blue-50 text-blue-900 font-medium'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTopic(topicName)}
                        className="rounded border-slate-300 text-blue-700"
                      />
                      <span className="truncate">{topicName}</span>
                    </label>
                  );
                })
              )}
            </div>
          </section>

          {/* 4. Attendees List by Entering Clocks */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Attendees List by Clock ({attendees.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Enter Clock number(s) separated by comma or newline to auto-fill Name & Designation from your Guards tab.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveAttendeesToSheet}
                disabled={attendees.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <UserPlus className="h-3.5 w-3.5 text-blue-700" />
                {isGoogleConnected ? 'Save Attendees to Sheet' : 'Save Attendees Locally'}
              </button>
            </div>

            <form onSubmit={handleAddClocksSubmit} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={clockInput}
                onChange={(e) => setClockInput(e.target.value)}
                placeholder="Enter Clock #(s), e.g. 1042, 1085, 1104 and press Enter..."
                className="flex-1 rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
              />
              <button
                type="submit"
                className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                Add by Clock
              </button>
            </form>

            {guards.length > 0 && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={guardQuickSearch}
                    onChange={(e) => setGuardQuickSearch(e.target.value)}
                    placeholder="Or search Guards tab by Clock, Name, or Designation..."
                    className="w-full rounded border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {filteredQuickGuards.map((g) => (
                    <button
                      key={g.rowIndex}
                      type="button"
                      onClick={() => handlePickGuardProfile(g)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] text-slate-800 hover:border-blue-700 hover:text-blue-800"
                    >
                      <span className="font-mono font-medium text-blue-700">{g.clock || '—'}</span>
                      <span>{g.name}</span>
                      <span className="text-slate-400">· {g.designation}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2 font-medium w-10">SL</th>
                    <th className="px-3 py-2 font-medium w-28">Clock</th>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Designation</th>
                    <th className="px-3 py-2 font-medium">Remarks</th>
                    <th className="px-2 py-2 w-9" aria-label="Remove attendee" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attendees.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                        Enter Clock numbers above to populate SL, Clock, Name, Designation, and Remarks.
                      </td>
                    </tr>
                  ) : (
                    attendees.map((att, idx) => (
                      <tr key={att.id}>
                        <td className="px-3 py-1.5 font-mono tabular-nums text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={att.clock}
                            onChange={(e) =>
                              setAttendees((prev) =>
                                prev.map((r) =>
                                  r.id === att.id ? { ...r, clock: e.target.value } : r
                                )
                              )
                            }
                            className="w-full rounded border border-slate-200 px-2 py-1 font-mono text-xs text-slate-900"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={att.name}
                            onChange={(e) =>
                              setAttendees((prev) =>
                                prev.map((r) =>
                                  r.id === att.id ? { ...r, name: e.target.value } : r
                                )
                              )
                            }
                            placeholder="Guard name"
                            className="w-full rounded border border-slate-200 px-2 py-1 text-xs text-slate-900"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={att.designation}
                            onChange={(e) =>
                              setAttendees((prev) =>
                                prev.map((r) =>
                                  r.id === att.id ? { ...r, designation: e.target.value } : r
                                )
                              )
                            }
                            placeholder="Designation"
                            className="w-full rounded border border-slate-200 px-2 py-1 text-xs text-slate-900"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={att.remarks}
                            onChange={(e) =>
                              setAttendees((prev) =>
                                prev.map((r) =>
                                  r.id === att.id ? { ...r, remarks: e.target.value } : r
                                )
                              )
                            }
                            placeholder="Remarks"
                            className="w-full rounded border border-slate-200 px-2 py-1 text-xs text-slate-900"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setAttendees((prev) => prev.filter((r) => r.id !== att.id))
                            }
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            aria-label="Remove attendee"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Right 5 cols: Live G4S Document Preview & Email/PDF/Doc Delivery */}
        <div className="xl:col-span-5 space-y-5">
          {/* Live Document Sheet Preview */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <h3 className="text-xs font-semibold text-slate-900">
                G4S Format Preview (Doc & PDF)
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleExportG4SDoc('doc')}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FileText className="h-3 w-3" />
                  {isGoogleConnected ? 'Google Doc' : 'Word Doc (.doc)'}
                </button>
                <button
                  type="button"
                  onClick={() => handleExportG4SDoc('pdf')}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3 w-3" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleExportG4SDoc('both')}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3 w-3" />
                  {isGoogleConnected ? 'PDF + Docx' : 'PDF + Doc'}
                </button>
              </div>
            </div>

            {/* Paper Preview */}
            <div className="rounded border border-slate-200 bg-white p-4 space-y-4 text-[11px] text-slate-800">
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-900">
                    {headerTitle || 'G4S Security Personnel Training'}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {date ? `Date: ${date}` : ''}
                    {client ? ` · Client: ${client}` : ''}
                    {location ? ` · Location: ${location}` : ''}
                  </p>
                </div>
                <img
                  src={`${import.meta.env.BASE_URL}assets/aistudio/G4S_One-Company_Logo_180x136_e4cbde37.png`}
                  alt="G4S Logo"
                  className="h-10 w-auto object-contain shrink-0"
                />
              </div>

              <div className="space-y-1.5">
                <p className="font-semibold text-slate-900">Trainers</p>
                <table className="w-full border-collapse border border-slate-300 text-left">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1 font-semibold w-8">SL</th>
                      <th className="border border-slate-300 px-2 py-1 font-semibold">Trainer Name</th>
                      <th className="border border-slate-300 px-2 py-1 font-semibold">Designation</th>
                      <th className="border border-slate-300 px-2 py-1 font-semibold">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedTrainers.filter((t) => t.name.trim()).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="border border-slate-300 px-2 py-1 text-slate-400">
                          No trainers entered yet
                        </td>
                      </tr>
                    ) : (
                      selectedTrainers
                        .filter((t) => t.name.trim())
                        .map((tr, idx) => (
                          <tr key={tr.id}>
                            <td className="border border-slate-300 px-2 py-1 font-mono tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-300 px-2 py-1">{tr.name}</td>
                            <td className="border border-slate-300 px-2 py-1">
                              {tr.designation || '—'}
                            </td>
                            <td className="border border-slate-300 px-2 py-1">
                              {tr.remarks || '—'}
                            </td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1">
                <p className="font-semibold text-slate-900">Training Topics</p>
                {selectedTopics.length === 0 ? (
                  <p className="text-slate-400">No topics selected yet</p>
                ) : (
                  <ol className="list-decimal pl-4 space-y-0.5 text-slate-700">
                    {selectedTopics.map((t, idx) => (
                      <li key={`${t}-${idx}`}>{t}</li>
                    ))}
                  </ol>
                )}
              </div>

              <div className="space-y-1.5">
                <p className="font-semibold text-slate-900">Attendees List</p>
                <table className="w-full border-collapse border border-slate-300 text-left">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1 font-semibold w-8">SL</th>
                      <th className="border border-slate-300 px-2 py-1 font-semibold">Clock</th>
                      <th className="border border-slate-300 px-2 py-1 font-semibold">Name</th>
                      <th className="border border-slate-300 px-2 py-1 font-semibold">Designation</th>
                      <th className="border border-slate-300 px-2 py-1 font-semibold">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attendees.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="border border-slate-300 px-2 py-1 text-slate-400">
                          No attendees added yet
                        </td>
                      </tr>
                    ) : (
                      attendees.map((att, idx) => (
                        <tr key={att.id}>
                          <td className="border border-slate-300 px-2 py-1 font-mono tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 font-mono">
                            {att.clock || '—'}
                          </td>
                          <td className="border border-slate-300 px-2 py-1">{att.name || '—'}</td>
                          <td className="border border-slate-300 px-2 py-1">
                            {att.designation || '—'}
                          </td>
                          <td className="border border-slate-300 px-2 py-1">
                            {att.remarks || '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Send via Gmail / Local Mail Draft Form */}
          <form
            onSubmit={handleSendG4SEmail}
            className="rounded-lg border border-slate-200 bg-white p-5 space-y-3"
          >
            <h3 className="text-xs font-semibold text-slate-900">
              {isGoogleConnected
                ? 'Send G4S Report via Gmail (PDF & Doc)'
                : 'Email G4S Report (Download PDF & Doc + Mail Draft)'}
            </h3>

            {!isGoogleConnected && (
              <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                Direct Gmail sending activates when you connect your Google account later. You can export PDF & Word files and open an email draft right now.
              </p>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">To (Email)</span>
              <input
                type="text"
                required
                value={recipientTo}
                onChange={(e) => setRecipientTo(e.target.value)}
                placeholder="client@example.com, operations@example.com"
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
              />
            </label>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Cc (Optional)</span>
                <input
                  type="text"
                  value={recipientCc}
                  onChange={(e) => setRecipientCc(e.target.value)}
                  placeholder="supervisor@example.com"
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Subject</span>
                <input
                  type="text"
                  required
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5">
              <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachPdf}
                  onChange={(e) => setAttachPdf(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>PDF (.pdf)</span>
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachDocx}
                  onChange={(e) => setAttachDocx(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>{isGoogleConnected ? 'Word Doc (.docx)' : 'Word Doc (.doc)'}</span>
              </label>
              {isGoogleConnected && (
                <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDocLink}
                    onChange={(e) => setIncludeDocLink(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>Google Doc Link</span>
                </label>
              )}
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Message</span>
              <textarea
                rows={3}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
              />
            </label>

            <div className="space-y-2">
              <button
                type="submit"
                disabled={attendees.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-300"
              >
                <Mail className="h-3.5 w-3.5" />
                {isGoogleConnected ? 'Review & Send G4S Report' : 'Download PDF & Doc + Mail Draft'}
              </button>
              {!isGoogleConnected && (
                <button
                  type="button"
                  onClick={onConnectGoogle}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Connect Google Account for Direct Gmail
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
