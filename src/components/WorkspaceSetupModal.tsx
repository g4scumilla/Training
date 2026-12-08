import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Folder, Loader2, Plus, RefreshCw, X } from 'lucide-react';
import {
  DEFAULT_DRIVE_FOLDER_ID,
  ROSTER_CLIENTS_ROWS,
  ROSTER_GUARDS_ROWS,
} from '../data/trainingRoster';
import {
  autoDetectTabMapping,
  batchAppendSheetRows,
  createTrainingWorkbook,
  extractDriveFolderIdFromInput,
  extractSpreadsheetIdFromInput,
  getSpreadsheetMeta,
  listDriveFolders,
  listSpreadsheets,
} from '../services/googleApi';
import {
  ConfirmActionState,
  DriveFolder,
  SheetTabMeta,
  SpreadsheetSummary,
  TabMapping,
  WorkspaceConfig,
} from '../types/training';

interface WorkspaceSetupModalProps {
  isOpen: boolean;
  initialConfig: WorkspaceConfig | null;
  onClose: () => void;
  onSaveConfig: (config: WorkspaceConfig) => void;
  requestConfirmation: (action: ConfirmActionState) => void;
  canClose: boolean;
}

const DEFAULT_FOLDER_LABEL = 'G4S Training Pictures & Reports';

export const WorkspaceSetupModal: React.FC<WorkspaceSetupModalProps> = ({
  isOpen,
  initialConfig,
  onClose,
  onSaveConfig,
  requestConfirmation,
  canClose,
}) => {
  const [spreadsheets, setSpreadsheets] = useState<SpreadsheetSummary[]>([]);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [loadingLists, setLoadingLists] = useState(false);

  const [manualInput, setManualInput] = useState(initialConfig?.spreadsheetId || '');
  const [selectedSheetId, setSelectedSheetId] = useState(initialConfig?.spreadsheetId || '');
  const [selectedSheetTitle, setSelectedSheetTitle] = useState(initialConfig?.spreadsheetTitle || '');
  const [tabs, setTabs] = useState<SheetTabMeta[]>([]);
  const [loadingTabs, setLoadingTabs] = useState(false);

  const [tabMapping, setTabMapping] = useState<TabMapping>(
    initialConfig?.tabMapping || {
      records: '',
      guards: '',
      clients: '',
      trainers: '',
      topics: '',
    }
  );

  const [selectedFolderId, setSelectedFolderId] = useState(
    initialConfig?.driveFolderId || DEFAULT_DRIVE_FOLDER_ID
  );
  const [selectedFolderName, setSelectedFolderName] = useState(
    initialConfig?.driveFolderName || DEFAULT_FOLDER_LABEL
  );
  const [folderInput, setFolderInput] = useState('');
  const [newWorkbookTitle, setNewWorkbookTitle] = useState('G4S Guard Training Records');
  const [seedRosterOnCreate, setSeedRosterOnCreate] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspaceFiles = async () => {
    setLoadingLists(true);
    setError(null);
    try {
      const [sheetsList, foldersList] = await Promise.all([
        listSpreadsheets(),
        listDriveFolders(),
      ]);
      setSpreadsheets(sheetsList);
      setFolders(foldersList);
      const activeId = initialConfig?.driveFolderId || selectedFolderId;
      if (activeId) {
        const matched = foldersList.find((f) => f.id === activeId);
        if (matched) setSelectedFolderName(matched.name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Drive files.');
    } finally {
      setLoadingLists(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      if (initialConfig) {
        setSelectedFolderId(initialConfig.driveFolderId || DEFAULT_DRIVE_FOLDER_ID);
        setSelectedFolderName(initialConfig.driveFolderName || DEFAULT_FOLDER_LABEL);
      }
      loadWorkspaceFiles();
      if (initialConfig?.spreadsheetId) {
        inspectSpreadsheet(initialConfig.spreadsheetId, true);
      }
    }
  }, [isOpen]);

  const inspectSpreadsheet = async (rawIdOrUrl: string, preserveMapping = false) => {
    const id = extractSpreadsheetIdFromInput(rawIdOrUrl);
    if (!id) return;
    setLoadingTabs(true);
    setError(null);
    try {
      const meta = await getSpreadsheetMeta(id);
      setSelectedSheetId(id);
      setSelectedSheetTitle(meta.title);
      setTabs(meta.tabs);
      if (!preserveMapping) {
        setTabMapping(autoDetectTabMapping(meta.tabs));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect spreadsheet tabs.');
    } finally {
      setLoadingTabs(false);
    }
  };

  const handleApplyFolderInput = () => {
    const extracted = extractDriveFolderIdFromInput(folderInput);
    if (!extracted) return;
    const matched = folders.find((f) => f.id === extracted);
    setSelectedFolderId(extracted);
    setSelectedFolderName(
      matched
        ? matched.name
        : extracted === DEFAULT_DRIVE_FOLDER_ID
        ? DEFAULT_FOLDER_LABEL
        : `Drive Folder (${extracted.slice(0, 8)}...)`
    );
    setFolderInput('');
  };

  const handleCreateWorkbook = () => {
    const cleanTitle = newWorkbookTitle.trim() || 'G4S Guard Training Records';
    requestConfirmation({
      title: 'Create New Training Workbook in Google Drive?',
      description: seedRosterOnCreate
        ? `This will create a new Google Spreadsheet with 5 structured tabs and pre-populate ${ROSTER_GUARDS_ROWS.length} Guards and ${ROSTER_CLIENTS_ROWS.length} Clients (excluding payroll/bank columns).`
        : 'This will create a new Google Spreadsheet in your Drive with 5 structured tabs and column headers.',
      targetLabel: 'New Spreadsheet Structure',
      details: [
        `Title: ${cleanTitle}`,
        'Tabs: Training_Records, Guards, Clients, Trainers, Topics',
        ...(seedRosterOnCreate
          ? [
              `Pre-fill: ${ROSTER_GUARDS_ROWS.length} sanitized Guard rows & ${ROSTER_CLIENTS_ROWS.length} Client sites`,
            ]
          : []),
      ],
      confirmLabel: 'Create Spreadsheet',
      onConfirm: async () => {
        const created = await createTrainingWorkbook(cleanTitle);
        if (seedRosterOnCreate) {
          await batchAppendSheetRows(created.spreadsheetId, 'Guards', ROSTER_GUARDS_ROWS);
          await batchAppendSheetRows(created.spreadsheetId, 'Clients', ROSTER_CLIENTS_ROWS);
        }
        setSelectedSheetId(created.spreadsheetId);
        setSelectedSheetTitle(created.title);
        setManualInput(created.spreadsheetId);
        setTabs(created.tabs);
        setTabMapping(autoDetectTabMapping(created.tabs));
        await loadWorkspaceFiles();
      },
    });
  };

  const handleSave = () => {
    if (!selectedSheetId || !tabMapping.records) {
      setError('Please select a Google Spreadsheet and choose the Training Records tab.');
      return;
    }
    onSaveConfig({
      spreadsheetId: selectedSheetId,
      spreadsheetTitle: selectedSheetTitle || 'Training Spreadsheet',
      driveFolderId: selectedFolderId,
      driveFolderName: selectedFolderId ? selectedFolderName : 'All Drive Pictures',
      tabMapping,
    });
    onClose();
  };

  if (!isOpen) return null;

  const isSelectedFolderInList = Boolean(
    selectedFolderId && folders.some((f) => f.id === selectedFolderId)
  );

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-setup-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="workspace-setup-title" className="text-base font-semibold text-slate-900">
              Connect Training Spreadsheet & Drive Folder
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Select your existing sheet or create a pre-seeded workbook, and configure your Drive storage folder.
            </p>
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close setup modal"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {error}
            </div>
          )}

          {/* Step 1: Select or Create Spreadsheet */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                1. Google Spreadsheet
              </h3>
              <button
                type="button"
                onClick={loadWorkspaceFiles}
                disabled={loadingLists}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingLists ? 'animate-spin' : ''}`} />
                Refresh Drive
              </button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Paste Google Sheet URL or Spreadsheet ID..."
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => inspectSpreadsheet(manualInput)}
                disabled={!manualInput.trim() || loadingTabs}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Load Sheet
              </button>
            </div>

            {spreadsheets.length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-md border border-slate-200 divide-y divide-slate-100">
                {spreadsheets.map((sheet) => {
                  const isSelected = sheet.id === selectedSheetId;
                  return (
                    <button
                      key={sheet.id}
                      type="button"
                      onClick={() => {
                        setManualInput(sheet.id);
                        inspectSpreadsheet(sheet.id);
                      }}
                      className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition-colors ${
                        isSelected ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate font-medium">
                        <FileSpreadsheet className="h-4 w-4 text-emerald-700 shrink-0" />
                        <span className="truncate">{sheet.name}</span>
                      </span>
                      <span className="ml-3 font-mono text-[11px] text-slate-400 shrink-0">
                        {isSelected ? 'Selected' : 'Select'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="space-y-2.5 rounded-md border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex-1">
                  <p className="text-xs font-medium text-slate-800">
                    Need a clean template spreadsheet?
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Creates Training_Records, Guards, Clients, Trainers, and Topics tabs automatically.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newWorkbookTitle}
                    onChange={(e) => setNewWorkbookTitle(e.target.value)}
                    className="w-44 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    aria-label="New workbook title"
                  />
                  <button
                    type="button"
                    onClick={handleCreateWorkbook}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create Workbook
                  </button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={seedRosterOnCreate}
                  onChange={(e) => setSeedRosterOnCreate(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>
                  Pre-fill new workbook with {ROSTER_GUARDS_ROWS.length} Guards &{' '}
                  {ROSTER_CLIENTS_ROWS.length} Clients from your uploaded sheet (payroll/bank fields excluded)
                </span>
              </label>
            </div>
          </section>

          {/* Step 2: Map Sheet Tabs */}
          <section className="space-y-3 border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                2. Map Sheet Tabs {selectedSheetTitle ? `— ${selectedSheetTitle}` : ''}
              </h3>
              {loadingTabs && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Inspecting tabs...
                </span>
              )}
            </div>

            {tabs.length === 0 ? (
              <p className="text-xs text-slate-500">
                Select or load a Google Spreadsheet above to view and map its tabs.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(
                  [
                    { key: 'records', label: 'Training Records Tab (Required)' },
                    { key: 'guards', label: 'Guards Tab' },
                    { key: 'clients', label: 'Clients / Sites Tab' },
                    { key: 'trainers', label: 'Trainers Tab' },
                    { key: 'topics', label: 'Topics / Courses Tab' },
                  ] as const
                ).map((field) => (
                  <label key={field.key} className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">{field.label}</span>
                    <select
                      value={tabMapping[field.key]}
                      onChange={(e) =>
                        setTabMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      <option value="">— Not mapped —</option>
                      {tabs.map((tab) => (
                        <option key={tab.sheetId} value={tab.title}>
                          {tab.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
          </section>

          {/* Step 3: Select Drive Pictures & Reports Folder */}
          <section className="space-y-3 border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                3. Google Drive Pictures & Reports Folder
              </h3>
              {selectedFolderId !== DEFAULT_DRIVE_FOLDER_ID && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFolderId(DEFAULT_DRIVE_FOLDER_ID);
                    const found = folders.find((f) => f.id === DEFAULT_DRIVE_FOLDER_ID);
                    setSelectedFolderName(found ? found.name : DEFAULT_FOLDER_LABEL);
                  }}
                  className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Use Configured Folder
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Training pictures and generated Google Docs / PDF exports are saved inside this Drive folder.
            </p>
            <select
              value={selectedFolderId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedFolderId(id);
                const found = folders.find((f) => f.id === id);
                setSelectedFolderName(
                  found
                    ? found.name
                    : id === DEFAULT_DRIVE_FOLDER_ID
                    ? DEFAULT_FOLDER_LABEL
                    : id
                    ? `Drive Folder (${id.slice(0, 8)}...)`
                    : 'All Drive Pictures'
                );
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
            >
              <option value="">All Drive Pictures (Every folder)</option>
              {selectedFolderId && !isSelectedFolderInList && (
                <option value={selectedFolderId}>
                  {selectedFolderId === DEFAULT_DRIVE_FOLDER_ID
                    ? `${DEFAULT_FOLDER_LABEL} (${DEFAULT_DRIVE_FOLDER_ID})`
                    : `${selectedFolderName} (${selectedFolderId})`}
                </option>
              )}
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={folderInput}
                onChange={(e) => setFolderInput(e.target.value)}
                placeholder="Or paste Google Drive Folder URL / ID..."
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyFolderInput}
                disabled={!folderInput.trim()}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Use Folder
              </button>
            </div>

            {selectedFolderId && (
              <p className="flex items-center gap-1.5 font-mono text-[11px] text-slate-500">
                <Folder className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">Folder ID: {selectedFolderId}</span>
              </p>
            )}
          </section>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-4">
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={!selectedSheetId || !tabMapping.records}
            className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-300"
          >
            Connect & Sync Workspace
          </button>
        </div>
      </div>
    </div>
  );
};
