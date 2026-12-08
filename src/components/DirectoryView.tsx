import React, { useMemo, useState } from 'react';
import { ClipboardPaste, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { appendSheetRow, deleteSheetRow, updateSheetRow } from '../services/googleApi';
import { parsePastedSheetText } from '../services/localStore';
import {
  ConfirmActionState,
  DirectoryEntry,
  SheetTableData,
  WorkspaceConfig,
} from '../types/training';

type DirectoryCategory = 'guards' | 'clients' | 'trainers' | 'topics';

interface DirectoryViewProps {
  config: WorkspaceConfig | null;
  isGoogleConnected: boolean;
  tables: Record<DirectoryCategory, SheetTableData>;
  entries: Record<DirectoryCategory, DirectoryEntry[]>;
  onOpenSetup: () => void;
  onConnectGoogle: () => void;
  requestConfirmation: (action: ConfirmActionState) => void;
  onRefresh: () => Promise<void>;
  onLocalAppendRow: (tableKey: DirectoryCategory, row: string[]) => void;
  onLocalBulkImport: (
    tableKey: DirectoryCategory,
    rows: string[][],
    replaceWithFirstRowAsHeaders: boolean
  ) => void;
  onLocalUpdateRow: (tableKey: DirectoryCategory, rowZeroIndex: number, updatedRow: string[]) => void;
  onLocalDeleteRow: (tableKey: DirectoryCategory, rowZeroIndex: number) => void;
}

const CATEGORY_LABELS: Record<DirectoryCategory, string> = {
  guards: 'Guards',
  clients: 'Clients',
  trainers: 'Trainers',
  topics: 'Topics',
};

export const DirectoryView: React.FC<DirectoryViewProps> = ({
  config,
  isGoogleConnected,
  tables,
  entries,
  onOpenSetup,
  onConnectGoogle,
  requestConfirmation,
  onRefresh,
  onLocalAppendRow,
  onLocalBulkImport,
  onLocalUpdateRow,
  onLocalDeleteRow,
}) => {
  const [activeTab, setActiveTab] = useState<DirectoryCategory>('guards');
  const [search, setSearch] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showPastePanel, setShowPastePanel] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [firstRowHeaders, setFirstRowHeaders] = useState(false);
  const [formValues, setFormValues] = useState<Record<number, string>>({});
  const [editingEntry, setEditingEntry] = useState<DirectoryEntry | null>(null);
  const [editValues, setEditValues] = useState<Record<number, string>>({});

  const currentTabName = isGoogleConnected
    ? config?.tabMapping[activeTab] || ''
    : CATEGORY_LABELS[activeTab];
  const currentTable = tables[activeTab];
  const currentEntries = entries[activeTab];

  const headers = useMemo(() => {
    if (currentTable.headers.length > 0) return currentTable.headers;
    if (activeTab === 'guards') return ['Clock', 'Guard Name', 'Designation', 'Assigned Client', 'Phone / Email', 'Status'];
    if (activeTab === 'clients') return ['Client Name', 'Site Location', 'Primary Contact', 'Required Topics', 'Status'];
    if (activeTab === 'trainers') return ['Trainer Name', 'Designation / Credential', 'Specialty', 'Email', 'Status'];
    return ['Topic Name', 'Category', 'Standard Hours', 'Validity (Days)', 'Status'];
  }, [currentTable.headers, activeTab]);

  const filteredEntries = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return currentEntries;
    return currentEntries.filter((e) =>
      e.rawRow.join(' ').toLowerCase().includes(q)
    );
  }, [currentEntries, search]);

  const parsedPasteRows = useMemo(() => parsePastedSheetText(pasteText), [pasteText]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const rowValues = headers.map((_, idx) => (formValues[idx] ?? '').trim());
    if (!rowValues.some(Boolean)) return;

    if (!isGoogleConnected || !config) {
      onLocalAppendRow(activeTab, rowValues);
      setFormValues({});
      setShowAddForm(false);
      return;
    }

    if (!currentTabName) return;

    requestConfirmation({
      title: `Add New ${CATEGORY_LABELS[activeTab].slice(0, -1)} to Google Sheets?`,
      description: `This will append a new row to the "${currentTabName}" tab in "${config.spreadsheetTitle}".`,
      targetLabel: `Target Tab: ${currentTabName}`,
      details: headers.map((h, i) => `${h}: ${rowValues[i] || '—'}`),
      confirmLabel: 'Append Row',
      onConfirm: async () => {
        await appendSheetRow(config.spreadsheetId, currentTabName, rowValues);
        setFormValues({});
        setShowAddForm(false);
        await onRefresh();
      },
    });
  };

  const handleImportPasted = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedPasteRows.length === 0) return;
    onLocalBulkImport(activeTab, parsedPasteRows, firstRowHeaders);
    setPasteText('');
    setShowPastePanel(false);
  };

  const openEditEntry = (entry: DirectoryEntry) => {
    const initial: Record<number, string> = {};
    headers.forEach((_, idx) => {
      initial[idx] = entry.rawRow[idx] ?? '';
    });
    setEditValues(initial);
    setEditingEntry(entry);
    setShowAddForm(false);
    setShowPastePanel(false);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    const baseValues = headers.map((_, idx) => (editValues[idx] ?? '').trim());
    if (!baseValues.some(Boolean)) return;
    const updatedRow =
      editingEntry.rawRow.length > headers.length
        ? [...baseValues, ...editingEntry.rawRow.slice(headers.length)]
        : baseValues;

    if (!isGoogleConnected || !config) {
      onLocalUpdateRow(activeTab, editingEntry.rowIndex - 2, updatedRow);
      setEditingEntry(null);
      return;
    }

    if (!currentTabName) return;
    const targetEntry = editingEntry;
    requestConfirmation({
      title: `Update ${CATEGORY_LABELS[activeTab].slice(0, -1)} in Google Sheets?`,
      description: `This will overwrite row ${targetEntry.rowIndex} in "${currentTabName}" of "${config.spreadsheetTitle}".`,
      targetLabel: `${currentTabName} · Row ${targetEntry.rowIndex}`,
      details: headers.map((h, i) => `${h}: ${updatedRow[i] || '—'}`),
      confirmLabel: 'Save Changes',
      onConfirm: async () => {
        await updateSheetRow(
          config.spreadsheetId,
          currentTabName,
          targetEntry.rowIndex,
          updatedRow
        );
        setEditingEntry(null);
        await onRefresh();
      },
    });
  };

  const handleDeleteEntry = (entry: DirectoryEntry) => {
    if (!isGoogleConnected || !config) {
      requestConfirmation({
        title: `Delete ${CATEGORY_LABELS[activeTab].slice(0, -1)}?`,
        description: `This will remove "${entry.name}" from your Local Workspace ${CATEGORY_LABELS[activeTab]} list.`,
        targetLabel: 'Entry to Delete',
        details: headers.map((h, i) => `${h}: ${entry.rawRow[i] || '—'}`),
        confirmLabel: 'Delete Entry',
        destructive: true,
        onConfirm: async () => {
          onLocalDeleteRow(activeTab, entry.rowIndex - 2);
        },
      });
      return;
    }

    if (!currentTabName) return;
    requestConfirmation({
      title: `Delete ${CATEGORY_LABELS[activeTab].slice(0, -1)} from Google Sheets?`,
      description: `This will permanently delete row ${entry.rowIndex} from "${currentTabName}" in "${config.spreadsheetTitle}".`,
      targetLabel: `${currentTabName} · Row ${entry.rowIndex}`,
      details: headers.map((h, i) => `${h}: ${entry.rawRow[i] || '—'}`),
      confirmLabel: 'Delete Row',
      destructive: true,
      onConfirm: async () => {
        await deleteSheetRow(config.spreadsheetId, currentTabName, entry.rowIndex);
        await onRefresh();
      },
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1 w-fit">
          {(['guards', 'clients', 'trainers', 'topics'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setActiveTab(cat);
                setShowAddForm(false);
                setShowPastePanel(false);
                setEditingEntry(null);
                setFormValues({});
              }}
              className={`rounded px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === cat
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {CATEGORY_LABELS[cat]} ({entries[cat].length})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${CATEGORY_LABELS[activeTab].toLowerCase()}...`}
              className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900"
            />
          </div>
          {!isGoogleConnected && (
            <button
              type="button"
              onClick={() => {
                setShowPastePanel((prev) => !prev);
                setShowAddForm(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-blue-700" />
              Paste from Sheet
            </button>
          )}
          {currentTabName && (
            <button
              type="button"
              onClick={() => {
                setShowAddForm((prev) => !prev);
                setShowPastePanel(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Add {CATEGORY_LABELS[activeTab].slice(0, -1)}
            </button>
          )}
        </div>
      </div>

      {isGoogleConnected && !currentTabName ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
          <p className="text-sm font-medium text-slate-900">
            No spreadsheet tab mapped for {CATEGORY_LABELS[activeTab]}.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Open Workspace Setup to map your existing {CATEGORY_LABELS[activeTab]} tab.
          </p>
          <button
            type="button"
            onClick={onOpenSetup}
            className="mt-4 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            Configure Tab Mapping
          </button>
        </div>
      ) : (
        <>
          {showPastePanel && !isGoogleConnected && (
            <form
              onSubmit={handleImportPasted}
              className="rounded-lg border border-slate-200 bg-white p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Paste Rows from Google Sheets ({CATEGORY_LABELS[activeTab]})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Copy rows from your Google Sheet ({headers.join(' | ')}) and paste them below.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPastePanel(false)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
              </div>
              <textarea
                rows={5}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={`Paste tab-separated or comma-separated rows here...\nColumns expected: ${headers.join(', ')}`}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={firstRowHeaders}
                    onChange={(e) => setFirstRowHeaders(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>First pasted row contains column headers (replaces existing rows)</span>
                </label>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-slate-500 tabular-nums">
                    {parsedPasteRows.length} row(s) detected
                  </span>
                  <button
                    type="submit"
                    disabled={parsedPasteRows.length === 0}
                    className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-blue-300"
                  >
                    Import Rows
                  </button>
                </div>
              </div>
            </form>
          )}

          {showAddForm && (
            <form
              onSubmit={handleAddSubmit}
              className="rounded-lg border border-slate-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Add Entry to "{currentTabName}"
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {headers.map((header, idx) => (
                  <label key={`${header}-${idx}`} className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">{header}</span>
                    <input
                      type="text"
                      value={formValues[idx] || ''}
                      onChange={(e) =>
                        setFormValues((prev) => ({ ...prev, [idx]: e.target.value }))
                      }
                      required={idx === 0}
                      placeholder={`Enter ${header.toLowerCase()}...`}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </label>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
                >
                  {isGoogleConnected ? 'Review & Save Row' : 'Save Row Locally'}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 text-xs text-slate-500">
              <span>
                {isGoogleConnected ? 'Mapped Sheet Tab: ' : 'Local Storage Tab: '}
                <strong className="font-medium text-slate-800">{currentTabName}</strong>
              </span>
              {!isGoogleConnected && (
                <button
                  type="button"
                  onClick={onConnectGoogle}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  Connect Google Sheet later
                </button>
              )}
            </div>
            {filteredEntries.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500">
                No {CATEGORY_LABELS[activeTab].toLowerCase()} rows yet. Click "Add{' '}
                {CATEGORY_LABELS[activeTab].slice(0, -1)}" or paste rows from your Google Sheet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      {headers.map((h, i) => (
                        <th key={i} className="px-4 py-2.5 font-medium whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredEntries.map((entry) => (
                      <tr key={entry.rowIndex} className="h-10 hover:bg-slate-50">
                        {headers.map((_, colIdx) => (
                          <td
                            key={colIdx}
                            className={`px-4 py-2 whitespace-nowrap ${
                              colIdx === 0 ? 'font-medium text-slate-900' : 'text-slate-600'
                            }`}
                          >
                            {entry.rawRow[colIdx] || '—'}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditEntry(entry)}
                              className="rounded p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-700"
                              aria-label="Edit row"
                              title="Edit row"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteEntry(entry)}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              aria-label="Delete row"
                              title="Delete row"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Edit Directory Entry Modal */}
      {editingEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-directory-title"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 id="edit-directory-title" className="text-sm font-semibold text-slate-900">
                  Edit {CATEGORY_LABELS[activeTab].slice(0, -1)} ({editingEntry.name})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {isGoogleConnected
                    ? `Updates Row ${editingEntry.rowIndex} in "${currentTabName}".`
                    : 'Updates this entry in your Local Workspace.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close edit dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {headers.map((header, idx) => (
                  <label key={`${header}-${idx}`} className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">{header}</span>
                    <input
                      type="text"
                      value={editValues[idx] || ''}
                      onChange={(e) =>
                        setEditValues((prev) => ({ ...prev, [idx]: e.target.value }))
                      }
                      required={idx === 0}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                    />
                  </label>
                ))}
              </div>
              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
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
    </div>
  );
};
