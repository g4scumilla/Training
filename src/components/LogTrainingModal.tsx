import React, { useEffect, useMemo, useState } from 'react';
import { Image as ImageIcon, Loader2, Search, Sparkles, Upload, X } from 'lucide-react';
import { getAccessToken } from '../services/auth';
import {
  batchAppendSheetRows,
  buildRowFromForm,
  uploadImageToDrive,
} from '../services/googleApi';
import {
  AiExtractedSession,
  ConfirmActionState,
  DriveImageFile,
  GuardProfile,
  WorkspaceConfig,
} from '../types/training';
import { DriveImage } from './DriveImage';

interface LogTrainingModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: WorkspaceConfig | null;
  isGoogleConnected: boolean;
  recordHeaders: string[];
  guardsList: string[];
  guardProfiles?: GuardProfile[];
  clientsList: string[];
  trainersList: string[];
  topicsList: string[];
  driveImages: DriveImageFile[];
  initialPhoto?: DriveImageFile | null;
  requestConfirmation: (action: ConfirmActionState) => void;
  onSuccess: () => Promise<void>;
  onLocalSaveRecords: (rows: string[][]) => void;
  onLocalSavePhoto: (file: File) => Promise<DriveImageFile>;
}

export const LogTrainingModal: React.FC<LogTrainingModalProps> = ({
  isOpen,
  onClose,
  config,
  isGoogleConnected,
  recordHeaders,
  guardsList,
  guardProfiles = [],
  clientsList,
  trainersList,
  topicsList,
  driveImages,
  initialPhoto,
  requestConfirmation,
  onSuccess,
  onLocalSaveRecords,
  onLocalSavePhoto,
}) => {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedGuards, setSelectedGuards] = useState<string[]>([]);
  const [customGuard, setCustomGuard] = useState('');
  const [client, setClient] = useState('');
  const [trainer, setTrainer] = useState('');
  const [topic, setTopic] = useState('');
  const [durationHours, setDurationHours] = useState('2');
  const [expiryDate, setExpiryDate] = useState('');
  const [status, setStatus] = useState('Completed');
  const [notes, setNotes] = useState('');

  const [selectedDrivePhoto, setSelectedDrivePhoto] = useState<DriveImageFile | null>(
    initialPhoto || null
  );
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [guardFilter, setGuardFilter] = useState('');

  const [extractingAi, setExtractingAi] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const guardOptions = useMemo(() => {
    if (guardProfiles.length > 0) {
      return guardProfiles.map((p, idx) => ({
        uid: `${p.rowIndex}-${idx}-${p.clock}-${p.name}`,
        selectionKey: p.clock ? `${p.clock}::${p.name}` : `${p.rowIndex}::${p.name}`,
        clock: p.clock,
        name: p.name,
        designation: p.designation,
        client: p.client,
      }));
    }
    return guardsList.map((name, idx) => ({
      uid: `name-${idx}-${name}`,
      selectionKey: name,
      clock: '',
      name,
      designation: '',
      client: '',
    }));
  }, [guardProfiles, guardsList]);

  const filteredGuards = useMemo(() => {
    const q = guardFilter.toLowerCase().trim();
    if (!q) {
      const selectedSet = new Set(selectedGuards);
      const selectedFirst = guardOptions.filter((it) => selectedSet.has(it.selectionKey));
      const rest = guardOptions.filter((it) => !selectedSet.has(it.selectionKey));
      return [...selectedFirst, ...rest].slice(0, 80);
    }

    return guardOptions
      .filter((it) =>
        `${it.clock} ${it.name} ${it.designation} ${it.client}`.toLowerCase().includes(q)
      )
      .slice(0, 80);
  }, [guardOptions, guardFilter, selectedGuards]);

  useEffect(() => {
    if (isOpen) {
      setSelectedDrivePhoto(initialPhoto || null);
      setGuardFilter('');
      setAiNote(null);
      setError(null);
    }
  }, [isOpen, initialPhoto]);

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  if (!isOpen) return null;

  const toggleGuard = (name: string) => {
    setSelectedGuards((prev) =>
      prev.includes(name) ? prev.filter((g) => g !== name) : [...prev, name]
    );
  };

  const handleLocalFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (localPreview) URL.revokeObjectURL(localPreview);
    setLocalFile(file);
    setLocalPreview(URL.createObjectURL(file));
    setSelectedDrivePhoto(null);
    setAiNote(null);
  };

  const handleUploadLocalToDrive = async () => {
    if (!localFile) return;

    if (!isGoogleConnected || !config) {
      setUploadingPhoto(true);
      try {
        const savedLocal = await onLocalSavePhoto(localFile);
        setSelectedDrivePhoto(savedLocal);
        setLocalFile(null);
        if (localPreview) {
          URL.revokeObjectURL(localPreview);
          setLocalPreview(null);
        }
      } finally {
        setUploadingPhoto(false);
      }
      return;
    }

    requestConfirmation({
      title: 'Upload Training Photo to Google Drive?',
      description:
        'This will upload the selected picture to Google Drive so it can be linked directly inside your Training Records sheet.',
      targetLabel: 'Upload Destination',
      details: [
        `File: ${localFile.name} (${Math.round(localFile.size / 1024)} KB)`,
        `Folder: ${config.driveFolderName || 'My Drive'}`,
      ],
      confirmLabel: 'Upload Photo',
      onConfirm: async () => {
        setUploadingPhoto(true);
        try {
          const uploaded = await uploadImageToDrive(
            localFile,
            config.driveFolderId || undefined
          );
          setSelectedDrivePhoto(uploaded);
          setLocalFile(null);
          if (localPreview) {
            URL.revokeObjectURL(localPreview);
            setLocalPreview(null);
          }
          await onSuccess();
        } finally {
          setUploadingPhoto(false);
        }
      },
    });
  };

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });

  const handleAiExtractFromPhoto = async () => {
    if (!selectedDrivePhoto && !localFile) {
      setError('Select a Drive/local photo or upload a training picture first.');
      return;
    }

    setExtractingAi(true);
    setError(null);
    setAiNote(null);

    try {
      const isLocalPhoto =
        Boolean(selectedDrivePhoto?.id.startsWith('local-')) ||
        Boolean(selectedDrivePhoto?.webViewLink?.startsWith('data:image/'));

      const token = await getAccessToken();
      if (selectedDrivePhoto && !isLocalPhoto && !token) {
        throw new Error('Google sign-in is required to read files directly from Google Drive.');
      }

      const payload: Record<string, unknown> = {
        context: {
          guards: guardsList,
          clients: clientsList,
          trainers: trainersList,
          topics: topicsList,
        },
      };

      if (selectedDrivePhoto && !isLocalPhoto) {
        payload.driveFileId = selectedDrivePhoto.id;
      } else if (selectedDrivePhoto && isLocalPhoto && selectedDrivePhoto.webViewLink) {
        payload.imageBase64 = selectedDrivePhoto.webViewLink;
        payload.mimeType = selectedDrivePhoto.mimeType || 'image/jpeg';
      } else if (localFile) {
        payload.imageBase64 = await readFileAsBase64(localFile);
        payload.mimeType = localFile.type || 'image/jpeg';
      }

      const requestHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        requestHeaders.Authorization = `Bearer ${token}`;
      }

      const res = await fetch('/api/ai/analyze-photo', {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to analyze photo.');
      }

      const extracted = data as AiExtractedSession;
      if (extracted.date) setDate(extracted.date);
      if (extracted.clientName) setClient(extracted.clientName);
      if (extracted.trainerName) setTrainer(extracted.trainerName);
      if (extracted.topicName) setTopic(extracted.topicName);
      if (extracted.durationHours > 0) setDurationHours(String(extracted.durationHours));
      if (extracted.status) setStatus(extracted.status);
      if (extracted.notes) setNotes(extracted.notes);

      if (Array.isArray(extracted.guardNames) && extracted.guardNames.length > 0) {
        const matched: string[] = [];
        const unmatched: string[] = [];
        extracted.guardNames.forEach((name) => {
          const clean = name.toLowerCase().trim();
          const exact = guardOptions.find(
            (opt) =>
              opt.name.toLowerCase().trim() === clean ||
              (opt.clock && opt.clock.toLowerCase().trim() === clean)
          );
          if (exact) {
            matched.push(exact.selectionKey);
          } else {
            unmatched.push(name);
          }
        });
        setSelectedGuards(Array.from(new Set(matched)));
        if (unmatched.length > 0) {
          setCustomGuard(unmatched.join(', '));
        }
      }

      setAiNote(
        extracted.confidenceNotes
          ? `AI extracted fields (${extracted.confidenceNotes})`
          : 'AI extracted training details from the photo. Review and confirm below.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI photo extraction failed.');
    } finally {
      setExtractingAi(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const extraGuards = customGuard
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const selectedEntries = selectedGuards.map((selKey) => {
      const opt = guardOptions.find((o) => o.selectionKey === selKey);
      return {
        clock: opt?.clock || '',
        name: opt?.name || selKey,
        designation: opt?.designation || '',
      };
    });

    const extraEntries = extraGuards.map((guardToken) => {
      const profile = guardProfiles.find(
        (g) =>
          (g.clock && g.clock.toLowerCase().trim() === guardToken.toLowerCase().trim()) ||
          g.name.toLowerCase().trim() === guardToken.toLowerCase().trim()
      );
      return {
        clock: profile?.clock || '',
        name: profile?.name || guardToken,
        designation: profile?.designation || '',
      };
    });

    const allAttendeeEntries = [...selectedEntries, ...extraEntries];

    if (allAttendeeEntries.length === 0) {
      setError('Select or enter at least one guard.');
      return;
    }
    if (!topic.trim()) {
      setError('Please enter or select a training topic.');
      return;
    }

    const photoLink =
      selectedDrivePhoto?.webViewLink ||
      (selectedDrivePhoto ? `https://drive.google.com/file/d/${selectedDrivePhoto.id}/view` : '');

    const buildRows = () => {
      const baseTimestamp = Date.now().toString().slice(-5);
      return allAttendeeEntries.map((entry, i) => {
        const recordId = `TR-${baseTimestamp}-${i + 1}`;
        return buildRowFromForm(recordHeaders, {
          recordId,
          date,
          clock: entry.clock,
          guard: entry.name,
          designation: entry.designation,
          client: client.trim(),
          trainer: trainer.trim(),
          topic: topic.trim(),
          durationHours: durationHours.trim(),
          expiryDate: expiryDate.trim(),
          status,
          photoUrl: photoLink,
          notes: notes.trim(),
        });
      });
    };

    if (!isGoogleConnected || !config) {
      onLocalSaveRecords(buildRows());
      onClose();
      return;
    }

    requestConfirmation({
      title: `Append ${allAttendeeEntries.length} Training Record${allAttendeeEntries.length > 1 ? 's' : ''} to Google Sheets?`,
      description: `This will add ${allAttendeeEntries.length} new row(s) into "${config.tabMapping.records}" in "${config.spreadsheetTitle}".`,
      targetLabel: 'Rows to Append',
      details: allAttendeeEntries.map(
        (entry, idx) =>
          `${idx + 1}. ${date} · ${entry.clock ? `${entry.clock} ` : ''}${entry.name} · ${topic}${
            client ? ` · ${client}` : ''
          }${photoLink ? ' · Photo Linked' : ''}`
      ),
      confirmLabel: 'Append to Sheet',
      onConfirm: async () => {
        const rows = buildRows();
        await batchAppendSheetRows(config.spreadsheetId, config.tabMapping.records, rows);
        await onSuccess();
        onClose();
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="log-training-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="log-training-title" className="text-base font-semibold text-slate-900">
              Log Training Session
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Use AI to extract fields from a training photo or fill details manually to append to Google Sheets.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close log training modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto px-6 py-5">
          {error && (
            <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
          {aiNote && (
            <div className="mb-4 rounded-md border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-800">
              {aiNote}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left column: Photo & AI Extraction */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Training Photo (Drive or Upload)
                  </h3>
                  <button
                    type="button"
                    onClick={handleAiExtractFromPhoto}
                    disabled={extractingAi || (!selectedDrivePhoto && !localFile)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-slate-300"
                  >
                    {extractingAi ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {extractingAi ? 'Reading Photo...' : 'Extract with AI'}
                  </button>
                </div>

                <div className="aspect-[4/3] w-full overflow-hidden rounded-md border border-slate-200 bg-white">
                  {selectedDrivePhoto ? (
                    <DriveImage
                      fileId={selectedDrivePhoto.id}
                      directUrl={
                        selectedDrivePhoto.webViewLink?.startsWith('data:image/')
                          ? selectedDrivePhoto.webViewLink
                          : undefined
                      }
                      alt={selectedDrivePhoto.name}
                      fallbackLabel={selectedDrivePhoto.name}
                    />
                  ) : localPreview ? (
                    <img
                      src={localPreview}
                      alt="Selected local training photo"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center p-4 text-center text-slate-400">
                      <ImageIcon className="h-7 w-7 mb-2" />
                      <p className="text-xs">
                        Pick a picture below or upload a photo of a sign-in sheet.
                      </p>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700">
                    {isGoogleConnected ? 'Select Existing Drive Picture' : 'Select Saved Local Picture'}
                    <select
                      value={selectedDrivePhoto?.id || ''}
                      onChange={(e) => {
                        const found = driveImages.find((img) => img.id === e.target.value) || null;
                        setSelectedDrivePhoto(found);
                        if (found) {
                          setLocalFile(null);
                          if (localPreview) {
                            URL.revokeObjectURL(localPreview);
                            setLocalPreview(null);
                          }
                        }
                      }}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    >
                      <option value="">— No photo selected —</option>
                      {driveImages.map((img) => (
                        <option key={img.id} value={img.id}>
                          {img.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="flex items-center gap-2">
                    <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{localFile ? localFile.name : 'Choose Image File'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleLocalFileChange}
                        className="sr-only"
                      />
                    </label>
                    {localFile && (
                      <button
                        type="button"
                        onClick={handleUploadLocalToDrive}
                        disabled={uploadingPhoto}
                        className="rounded-md border border-blue-700 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap shrink-0"
                      >
                        {uploadingPhoto
                          ? 'Saving...'
                          : isGoogleConnected
                          ? 'Save to Drive'
                          : 'Save to Library'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Right column: Session Fields */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Training Date</span>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Expiry / Renewal Date</span>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Client / Site</span>
                  <input
                    type="text"
                    list="clients-datalist"
                    value={client}
                    onChange={(e) => setClient(e.target.value)}
                    placeholder="Select or type client site..."
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                  <datalist id="clients-datalist">
                    {Array.from(new Set(clientsList)).map((c, idx) => (
                      <option key={`${c}-${idx}`} value={c} />
                    ))}
                  </datalist>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Trainer</span>
                  <input
                    type="text"
                    list="trainers-datalist"
                    value={trainer}
                    onChange={(e) => setTrainer(e.target.value)}
                    placeholder="Select or type trainer..."
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                  <datalist id="trainers-datalist">
                    {Array.from(new Set(trainersList)).map((t, idx) => (
                      <option key={`${t}-${idx}`} value={t} />
                    ))}
                  </datalist>
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-medium text-slate-700">Topic / Course</span>
                  <input
                    type="text"
                    list="topics-datalist"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="Select or type training topic..."
                    required
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                  <datalist id="topics-datalist">
                    {Array.from(new Set(topicsList)).map((t, idx) => (
                      <option key={`${t}-${idx}`} value={t} />
                    ))}
                  </datalist>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Hours</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={durationHours}
                    onChange={(e) => setDurationHours(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Status</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  >
                    <option value="Completed">Completed</option>
                    <option value="Pending Review">Pending Review</option>
                    <option value="Scheduled">Scheduled</option>
                  </select>
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700">
                    Guards Attended ({selectedGuards.length} selected)
                  </span>
                  {selectedGuards.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedGuards([])}
                      className="text-[11px] text-slate-500 hover:text-slate-800"
                    >
                      Clear selection
                    </button>
                  )}
                </div>

                {guardOptions.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={guardFilter}
                        onChange={(e) => setGuardFilter(e.target.value)}
                        placeholder={`Search ${guardOptions.length} guards by Clock, Name, or Site...`}
                        className="w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                    <div className="max-h-36 overflow-y-auto rounded-md border border-slate-200 p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {filteredGuards.length === 0 ? (
                        <p className="col-span-full py-2 text-center text-[11px] text-slate-400">
                          No guards match &ldquo;{guardFilter}&rdquo;.
                        </p>
                      ) : (
                        filteredGuards.map((item) => {
                          const checked = selectedGuards.includes(item.selectionKey);
                          return (
                            <label
                              key={item.uid}
                              className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs ${
                                checked
                                  ? 'bg-blue-50 text-blue-900 font-medium'
                                  : 'hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleGuard(item.selectionKey)}
                                className="rounded border-slate-300 text-blue-700 shrink-0"
                              />
                              <span className="truncate">
                                {item.clock ? (
                                  <span className="font-mono text-[11px] text-slate-500 mr-1.5 tabular-nums">
                                    {item.clock}
                                  </span>
                                ) : null}
                                {item.name}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                <input
                  type="text"
                  value={customGuard}
                  onChange={(e) => setCustomGuard(e.target.value)}
                  placeholder="Or enter guard name(s) separated by commas..."
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Notes</span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Session remarks, equipment checked, or observations..."
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </label>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
            >
              {isGoogleConnected ? 'Review & Append to Sheet' : 'Save Training Record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
