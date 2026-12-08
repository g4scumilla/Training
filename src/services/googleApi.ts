import { getAccessToken } from './auth';
import {
  DirectoryEntry,
  DriveFolder,
  DriveImageFile,
  G4SSessionReportData,
  GuardProfile,
  NormalizedTrainingRecord,
  ReportColumnKey,
  ReportFormatConfig,
  SheetTabMeta,
  SheetTableData,
  SpreadsheetSummary,
  TabMapping,
  TrainerProfile,
} from '../types/training';

export class AuthExpiredError extends Error {
  constructor(message = 'Your Google Workspace session expired. Please sign in again.') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

async function authorizedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  if (!token) {
    throw new AuthExpiredError('Please sign in with Google to access your Sheets and Drive.');
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    throw new AuthExpiredError('Your Google session expired. Please sign in again.');
  }
  return response;
}

export function extractSpreadsheetIdFromInput(input: string): string {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed;
}

export function extractDriveFileIdFromUrl(url: string): string {
  if (!url) return '';
  const idParam = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParam?.[1]) return idParam[1];
  const fileMatch = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch?.[1]) return fileMatch[1];
  if (/^[a-zA-Z0-9_-]{18,60}$/.test(url.trim())) return url.trim();
  return '';
}

export function extractDriveFolderIdFromInput(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch?.[1]) return folderMatch[1];
  const idParam = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParam?.[1]) return idParam[1];
  return trimmed;
}

export async function listSpreadsheets(): Promise<SpreadsheetSummary[]> {
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const res = await authorizedFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=30&fields=${fields}`
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Failed to list spreadsheets (${res.status})`);
  }
  const data = await res.json();
  return (data.files ?? []) as SpreadsheetSummary[];
}

export async function getSpreadsheetMeta(spreadsheetId: string): Promise<{
  title: string;
  tabs: SheetTabMeta[];
}> {
  const res = await authorizedFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?includeGridData=false`
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Could not open spreadsheet (${res.status})`);
  }
  const data = await res.json();
  const tabs: SheetTabMeta[] = (data.sheets ?? []).map((s: any) => ({
    sheetId: s.properties?.sheetId ?? 0,
    title: s.properties?.title ?? 'Untitled',
    rowCount: s.properties?.gridProperties?.rowCount ?? 0,
    columnCount: s.properties?.gridProperties?.columnCount ?? 0,
  }));
  return {
    title: data.properties?.title || 'Training Spreadsheet',
    tabs,
  };
}

export function autoDetectTabMapping(tabs: SheetTabMeta[]): TabMapping {
  const findTab = (keywords: string[]): string => {
    const exact = tabs.find((t) =>
      keywords.some((kw) => t.title.toLowerCase().trim() === kw)
    );
    if (exact) return exact.title;
    const partial = tabs.find((t) =>
      keywords.some((kw) => t.title.toLowerCase().includes(kw))
    );
    return partial?.title || '';
  };

  return {
    records:
      findTab(['training_records', 'training records', 'records', 'training log', 'log', 'sessions', 'training']) ||
      tabs[0]?.title ||
      '',
    guards: findTab(['guards', 'guard', 'personnel', 'officers', 'staff']),
    clients: findTab(['clients', 'client', 'sites', 'accounts', 'locations']),
    trainers: findTab(['trainers', 'trainer', 'instructors', 'facilitators']),
    topics: findTab(['topics', 'topic', 'courses', 'modules', 'curriculum']),
  };
}

export async function readSheetTable(
  spreadsheetId: string,
  sheetTitle: string
): Promise<SheetTableData> {
  if (!sheetTitle) return { headers: [], rows: [], rowNumbers: [] };
  const safeRange = encodeURIComponent(`'${sheetTitle.replace(/'/g, "''")}'!A1:Z5000`);
  const res = await authorizedFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${safeRange}`
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Failed to read tab "${sheetTitle}"`);
  }
  const data = await res.json();
  const values: string[][] = data.values ?? [];
  const headerRowIdx = values.findIndex((row) =>
    row.some((cell) => String(cell ?? '').trim() !== '')
  );
  if (headerRowIdx < 0) {
    return { headers: [], rows: [], rowNumbers: [] };
  }
  const headers = values[headerRowIdx].map((h) => String(h ?? '').replace(/\s+/g, ' ').trim());
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  for (let idx = headerRowIdx + 1; idx < values.length; idx++) {
    const row = values[idx];
    const hasContent = row.some((cell) => String(cell ?? '').trim() !== '');
    const isGrandTotal = row.some((cell) => String(cell ?? '').trim().toLowerCase() === 'grand total');
    if (hasContent && !isGrandTotal) {
      rows.push(row);
      rowNumbers.push(idx + 1);
    }
  }
  return { headers, rows, rowNumbers };
}

export async function appendSheetRow(
  spreadsheetId: string,
  sheetTitle: string,
  rowValues: (string | number)[]
): Promise<void> {
  return batchAppendSheetRows(spreadsheetId, sheetTitle, [rowValues]);
}

export async function batchAppendSheetRows(
  spreadsheetId: string,
  sheetTitle: string,
  rows: (string | number)[][]
): Promise<void> {
  if (rows.length === 0) return;
  const range = encodeURIComponent(`'${sheetTitle.replace(/'/g, "''")}'!A1`);
  const res = await authorizedFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: rows }),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Failed to append row(s) to "${sheetTitle}"`);
  }
}

export async function updateSheetRow(
  spreadsheetId: string,
  sheetTitle: string,
  rowNumberOneBased: number,
  rowValues: (string | number)[]
): Promise<void> {
  const range = encodeURIComponent(
    `'${sheetTitle.replace(/'/g, "''")}'!A${rowNumberOneBased}:Z${rowNumberOneBased}`
  );
  const res = await authorizedFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [rowValues] }),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Failed to update row ${rowNumberOneBased}`);
  }
}

export async function deleteSheetRow(
  spreadsheetId: string,
  sheetTitle: string,
  rowNumberOneBased: number
): Promise<void> {
  if (rowNumberOneBased < 2) {
    throw new Error('Cannot delete header row.');
  }
  const meta = await getSpreadsheetMeta(spreadsheetId);
  const tab = meta.tabs.find((t) => t.title === sheetTitle);
  if (!tab) {
    throw new Error(`Sheet tab "${sheetTitle}" was not found.`);
  }
  const res = await authorizedFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId: tab.sheetId,
                dimension: 'ROWS',
                startIndex: rowNumberOneBased - 1,
                endIndex: rowNumberOneBased,
              },
            },
          },
        ],
      }),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Failed to delete row ${rowNumberOneBased} from "${sheetTitle}"`);
  }
}

export async function createTrainingWorkbook(title: string): Promise<{
  spreadsheetId: string;
  title: string;
  tabs: SheetTabMeta[];
}> {
  const createRes = await authorizedFetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title },
      sheets: [
        { properties: { title: 'Training_Records' } },
        { properties: { title: 'Guards' } },
        { properties: { title: 'Clients' } },
        { properties: { title: 'Trainers' } },
        { properties: { title: 'Topics' } },
      ],
    }),
  });
  if (!createRes.ok) {
    const err = await createRes.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to create Google Spreadsheet');
  }
  const created = await createRes.json();
  const spreadsheetId = created.spreadsheetId as string;

  const headerUpdates = [
    {
      range: "'Training_Records'!A1:M1",
      values: [[
        'Record ID',
        'Date',
        'Clock',
        'Guard',
        'Designation',
        'Client',
        'Trainer',
        'Topic',
        'Hours',
        'Expiry Date',
        'Status',
        'Photo Link',
        'Notes',
      ]],
    },
    {
      range: "'Guards'!A1:F1",
      values: [['Clock', 'Guard Name', 'Designation', 'Assigned Client', 'Zone / Branch', 'Status']],
    },
    {
      range: "'Clients'!A1:E1",
      values: [['Client Name', 'Site Location', 'Primary Contact', 'Required Topics', 'Status']],
    },
    {
      range: "'Trainers'!A1:E1",
      values: [['Trainer Name', 'Designation / Credential', 'Specialty', 'Email', 'Status']],
    },
    {
      range: "'Topics'!A1:E1",
      values: [['Topic Name', 'Category', 'Standard Hours', 'Validity (Days)', 'Status']],
    },
  ];

  const batchRes = await authorizedFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: headerUpdates,
      }),
    }
  );
  if (!batchRes.ok) {
    const err = await batchRes.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Spreadsheet created, but failed to initialize headers.');
  }

  const meta = await getSpreadsheetMeta(spreadsheetId);
  return {
    spreadsheetId,
    title: meta.title,
    tabs: meta.tabs,
  };
}

export async function listDriveFolders(): Promise<DriveFolder[]> {
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.folder' and trashed=false");
  const fields = encodeURIComponent('files(id,name,modifiedTime)');
  const res = await authorizedFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=40&fields=${fields}`
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to list Drive folders');
  }
  const data = await res.json();
  return (data.files ?? []) as DriveFolder[];
}

export async function listDriveImages(folderId?: string): Promise<DriveImageFile[]> {
  let rawQuery = "mimeType contains 'image/' and trashed=false";
  if (folderId && /^[a-zA-Z0-9_-]{5,120}$/.test(folderId)) {
    rawQuery = `'${folderId}' in parents and mimeType contains 'image/' and trashed=false`;
  }
  const q = encodeURIComponent(rawQuery);
  const fields = encodeURIComponent(
    'files(id,name,mimeType,modifiedTime,size,webViewLink,thumbnailLink,parents)'
  );
  const res = await authorizedFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=60&fields=${fields}`
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to list Drive pictures');
  }
  const data = await res.json();
  return (data.files ?? []) as DriveImageFile[];
}

export async function uploadImageToDrive(
  file: File,
  folderId?: string
): Promise<DriveImageFile> {
  const metadata: Record<string, unknown> = {
    name: file.name,
    mimeType: file.type || 'image/jpeg',
  };
  if (folderId && /^[a-zA-Z0-9_-]{5,120}$/.test(folderId)) {
    metadata.parents = [folderId];
  }

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', file);

  const fields = encodeURIComponent(
    'id,name,mimeType,modifiedTime,size,webViewLink,thumbnailLink,parents'
  );
  const res = await authorizedFetch(
    `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${fields}`,
    {
      method: 'POST',
      body: form,
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err?.error?.message ||
        'Upload failed. If uploading into an existing Drive folder, try creating or picking a folder managed by this app or uploading to My Drive root.'
    );
  }
  return (await res.json()) as DriveImageFile;
}

export async function fetchDriveImageBlobUrl(fileId: string): Promise<string> {
  const res = await authorizedFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
  );
  if (!res.ok) {
    throw new Error(`Failed to load Drive image (${res.status})`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  const normalizedHeaders = headers.map((h) => h.toLowerCase().trim());
  for (const cand of candidates) {
    const exact = normalizedHeaders.findIndex((h) => h === cand);
    if (exact >= 0) return exact;
  }
  for (const cand of candidates) {
    const partial = normalizedHeaders.findIndex((h) => h.includes(cand));
    if (partial >= 0) return partial;
  }
  return -1;
}

export function normalizeTrainingRecords(table: SheetTableData): NormalizedTrainingRecord[] {
  const { headers, rows } = table;
  if (headers.length === 0) return [];

  const idxId = findColumnIndex(headers, ['record id', 'id', 'ref']);
  const idxDate = findColumnIndex(headers, ['date', 'training date', 'session date', 'completed on']);
  const idxClock = findColumnIndex(headers, ['clock', 'clock no', 'clock id', 'badge', 'emp id', 'employee id']);
  const idxGuard = findColumnIndex(headers, ['guard', 'guard name', 'officer', 'employee', 'trainee', 'name']);
  const idxDesig = findColumnIndex(headers, ['designation', 'rank', 'role', 'position', 'title']);
  const idxClient = findColumnIndex(headers, ['client', 'site', 'location', 'account', 'customer']);
  const idxTrainer = findColumnIndex(headers, ['trainer', 'instructor', 'facilitator', 'coach']);
  const idxTopic = findColumnIndex(headers, ['topic', 'course', 'module', 'subject', 'training']);
  const idxHours = findColumnIndex(headers, ['hours', 'duration', 'hrs']);
  const idxExpiry = findColumnIndex(headers, ['expiry', 'expires', 'renewal', 'valid until', 'due date']);
  const idxStatus = findColumnIndex(headers, ['status', 'state', 'result']);
  const idxPhoto = findColumnIndex(headers, ['photo', 'picture', 'image', 'drive link', 'proof', 'attachment']);
  const idxNotes = findColumnIndex(headers, ['notes', 'remarks', 'comments', 'summary']);

  return rows.map((row, i) => {
    const get = (idx: number, fallbackIdx?: number) => {
      if (idx >= 0) return String(row[idx] ?? '').trim();
      if (fallbackIdx !== undefined && fallbackIdx >= 0) return String(row[fallbackIdx] ?? '').trim();
      return '';
    };

    const photoUrl = get(idxPhoto);
    const photoFileId = extractDriveFileIdFromUrl(photoUrl);

    return {
      rowIndex: table.rowNumbers?.[i] ?? i + 2,
      recordId: get(idxId) || `TR-${String(i + 1).padStart(3, '0')}`,
      date: get(idxDate, 0),
      clock: get(idxClock),
      guard: get(idxGuard, 1),
      designation: get(idxDesig),
      client: get(idxClient, 2),
      trainer: get(idxTrainer, 3),
      topic: get(idxTopic, 4),
      durationHours: get(idxHours),
      expiryDate: get(idxExpiry),
      status: get(idxStatus) || 'Completed',
      photoUrl,
      photoFileId,
      notes: get(idxNotes),
      rawRow: row,
    };
  });
}

export function normalizeDirectoryEntries(table: SheetTableData): DirectoryEntry[] {
  const { headers, rows } = table;
  if (headers.length === 0) return [];

  const idxName = findColumnIndex(headers, ['name', 'guard', 'client', 'trainer', 'topic', 'title']);
  const nameCol = idxName >= 0 ? idxName : 0;

  return rows.map((row, i) => {
    const remainingCols = headers
      .map((_, colIdx) => colIdx)
      .filter((colIdx) => colIdx !== nameCol);

    const statusCol = findColumnIndex(headers, ['status', 'active', 'state']);
    const secCol = remainingCols.find((c) => c !== statusCol);
    const tertCol = remainingCols.find((c) => c !== statusCol && c !== secCol);
    const rowNumber = table.rowNumbers?.[i] ?? i + 2;

    return {
      rowIndex: rowNumber,
      name: String(row[nameCol] ?? '').trim() || `Row ${rowNumber}`,
      secondary: secCol !== undefined ? String(row[secCol] ?? '').trim() : '',
      tertiary: tertCol !== undefined ? String(row[tertCol] ?? '').trim() : '',
      status: statusCol >= 0 ? String(row[statusCol] ?? '').trim() || 'Active' : 'Active',
      rawRow: row,
    };
  });
}

export function parseGuardProfiles(table: SheetTableData): GuardProfile[] {
  const { headers, rows } = table;
  if (headers.length === 0) return [];

  const idxClock = findColumnIndex(headers, ['clock', 'clock no', 'clock id', 'badge', 'emp id', 'employee id', 'id']);
  const idxName = findColumnIndex(headers, ['guard name', 'name', 'guard', 'officer', 'employee']);
  const idxDesig = findColumnIndex(headers, ['designation', 'rank', 'role', 'position', 'grade']);
  const idxClient = findColumnIndex(headers, ['client', 'site', 'location', 'post']);
  const idxContact = findColumnIndex(headers, ['zone / branch', 'zone', 'branch', 'phone', 'mobile', 'contact', 'email']);
  const idxStatus = findColumnIndex(headers, ['status', 'active', 'state']);

  return rows.map((row, i) => {
    const get = (idx: number, fallback?: number) => {
      if (idx >= 0) return String(row[idx] ?? '').trim();
      if (fallback !== undefined) return String(row[fallback] ?? '').trim();
      return '';
    };
    return {
      rowIndex: table.rowNumbers?.[i] ?? i + 2,
      clock: get(idxClock, 0),
      name: get(idxName, idxClock === 0 ? 1 : 0),
      designation: get(idxDesig) || 'Security Guard',
      client: get(idxClient),
      contact: get(idxContact),
      status: get(idxStatus) || 'Active',
    };
  });
}

export function parseTrainerProfiles(table: SheetTableData): TrainerProfile[] {
  const { headers, rows } = table;
  if (headers.length === 0) return [];

  const idxName = findColumnIndex(headers, ['trainer name', 'name', 'trainer', 'instructor']);
  const idxDesig = findColumnIndex(headers, ['designation', 'credential', 'license', 'role', 'title']);
  const idxSpec = findColumnIndex(headers, ['specialty', 'topic', 'department', 'area']);
  const idxContact = findColumnIndex(headers, ['email', 'phone', 'contact']);

  return rows.map((row, i) => {
    const get = (idx: number, fallback?: number) => {
      if (idx >= 0) return String(row[idx] ?? '').trim();
      if (fallback !== undefined) return String(row[fallback] ?? '').trim();
      return '';
    };
    return {
      rowIndex: table.rowNumbers?.[i] ?? i + 2,
      name: get(idxName, 0),
      designation: get(idxDesig, 1) || 'Trainer',
      specialty: get(idxSpec),
      contact: get(idxContact),
    };
  });
}

export function buildRowFromForm(
  headers: string[],
  fields: Record<string, string>,
  existingRow?: string[]
): string[] {
  if (headers.length === 0) {
    return [
      fields.recordId || '',
      fields.date || '',
      fields.clock || '',
      fields.guard || '',
      fields.designation || '',
      fields.client || '',
      fields.trainer || '',
      fields.topic || '',
      fields.durationHours || '',
      fields.expiryDate || '',
      fields.status || '',
      fields.photoUrl || '',
      fields.notes || '',
    ];
  }

  return headers.map((header, idx) => {
    const h = header.toLowerCase().trim();
    if (h.includes('id') && (h.includes('record') || h === 'id' || h.includes('ref'))) return fields.recordId || '';
    if (h.includes('clock') || h.includes('badge') || h.includes('emp id')) return fields.clock || '';
    if (h.includes('designation') || h.includes('rank') || h.includes('position') || h.includes('role')) return fields.designation || '';
    if (h.includes('expiry') || h.includes('expire') || h.includes('renewal') || h.includes('valid') || h.includes('due')) return fields.expiryDate || '';
    if (h.includes('date') || h.includes('completed')) return fields.date || '';
    if (h.includes('guard') || h.includes('officer') || h.includes('employee') || h.includes('trainee')) return fields.guard || '';
    if (h.includes('client') || h.includes('site') || h.includes('location') || h.includes('account')) return fields.client || '';
    if (h.includes('trainer') || h.includes('instructor') || h.includes('facilitator')) return fields.trainer || '';
    if (h.includes('topic') || h.includes('course') || h.includes('module') || h.includes('subject')) return fields.topic || '';
    if (h.includes('hour') || h.includes('duration')) return fields.durationHours || '';
    if (h.includes('status') || h.includes('state') || h.includes('result')) return fields.status || '';
    if (h.includes('photo') || h.includes('picture') || h.includes('image') || h.includes('drive') || h.includes('proof')) return fields.photoUrl || '';
    if (h.includes('note') || h.includes('remark') || h.includes('comment') || h.includes('summary')) return fields.notes || '';
    return existingRow?.[idx] ?? '';
  });
}

export const REPORT_COLUMN_LABELS: Record<ReportColumnKey, string> = {
  recordId: 'Record ID',
  date: 'Date',
  clock: 'Clock',
  guard: 'Guard Name',
  designation: 'Designation',
  client: 'Client / Site',
  trainer: 'Trainer',
  topic: 'Topic',
  durationHours: 'Hours',
  expiryDate: 'Expiry Date',
  status: 'Status',
  photoUrl: 'Photo Link',
  notes: 'Remarks',
};

function getRecordColumnValue(rec: NormalizedTrainingRecord, col: ReportColumnKey): string {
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
      return rec.photoUrl || '—';
    case 'notes':
      return rec.notes || '—';
  }
}

export async function createFormattedTrainingDoc(
  format: ReportFormatConfig,
  records: NormalizedTrainingRecord[],
  folderId?: string
): Promise<{ documentId: string; docUrl: string }> {
  const docTitle = format.title.trim() || 'Training Records Report';

  const createRes = await authorizedFetch('https://docs.googleapis.com/v1/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: docTitle }),
  });
  if (!createRes.ok) {
    const err = await createRes.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to create Google Doc.');
  }
  const created = await createRes.json();
  const documentId = created.documentId as string;

  if (folderId && /^[a-zA-Z0-9_-]{5,120}$/.test(folderId)) {
    await authorizedFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(documentId)}?addParents=${encodeURIComponent(folderId)}`,
      { method: 'PATCH' }
    ).catch(() => {
      // Non-fatal if user does not have write permission to move into an existing folder
    });
  }

  const headerLines = [
    docTitle,
    format.subtitle.trim(),
    `Generated: ${new Date().toISOString().slice(0, 10)} | Total Records: ${records.length}`,
    format.introText.trim(),
  ].filter(Boolean);

  const headerBlock = `${headerLines.join('\n')}\n\n`;
  const columns: ReportColumnKey[] =
    format.columns.length > 0
      ? format.columns
      : ['date', 'guard', 'client', 'trainer', 'topic', 'status'];

  const setupRequests: Record<string, unknown>[] = [
    {
      insertText: {
        location: { index: 1 },
        text: headerBlock,
      },
    },
    {
      updateParagraphStyle: {
        range: { startIndex: 1, endIndex: 1 + docTitle.length },
        paragraphStyle: { namedStyleType: 'HEADING_1' },
        fields: 'namedStyleType',
      },
    },
    {
      insertTable: {
        rows: Math.max(2, records.length + 1),
        columns: columns.length,
        location: { index: 1 + headerBlock.length },
      },
    },
  ];

  const batch1Res = await authorizedFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: setupRequests }),
    }
  );
  if (!batch1Res.ok) {
    const err = await batch1Res.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to structure Google Doc.');
  }

  // Fetch back document structure to get exact cell start indices
  const docRes = await authorizedFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`
  );
  if (!docRes.ok) {
    throw new Error('Failed to read Google Doc structure for table population.');
  }
  const docJson = await docRes.json();
  const bodyContent: any[] = docJson.body?.content ?? [];
  const tableEl = bodyContent.find((el) => Boolean(el.table));

  const cellWrites: { index: number; text: string; bold?: boolean }[] = [];

  if (tableEl?.table?.tableRows) {
    const tableRows: any[] = tableEl.table.tableRows;
    // Header row
    const headerRow = tableRows[0];
    if (headerRow?.tableCells) {
      columns.forEach((colKey, colIdx) => {
        const cell = headerRow.tableCells[colIdx];
        const cellStart = cell?.content?.[0]?.startIndex;
        if (typeof cellStart === 'number') {
          cellWrites.push({
            index: cellStart,
            text: REPORT_COLUMN_LABELS[colKey],
            bold: true,
          });
        }
      });
    }

    // Data rows
    records.forEach((rec, rowIdx) => {
      const tableRow = tableRows[rowIdx + 1];
      if (!tableRow?.tableCells) return;
      columns.forEach((colKey, colIdx) => {
        const cell = tableRow.tableCells[colIdx];
        const cellStart = cell?.content?.[0]?.startIndex;
        if (typeof cellStart === 'number') {
          cellWrites.push({
            index: cellStart,
            text: getRecordColumnValue(rec, colKey),
          });
        }
      });
    });
  }

  // Insert in descending index order so earlier indices never shift
  cellWrites.sort((a, b) => b.index - a.index);

  const cellRequests: Record<string, unknown>[] = [];
  for (const write of cellWrites) {
    if (!write.text) continue;
    cellRequests.push({
      insertText: {
        location: { index: write.index },
        text: write.text,
      },
    });
    if (write.bold) {
      cellRequests.push({
        updateTextStyle: {
          range: { startIndex: write.index, endIndex: write.index + write.text.length },
          textStyle: { bold: true },
          fields: 'bold',
        },
      });
    }
  }

  const endIndex = bodyContent[bodyContent.length - 1]?.endIndex;
  if (format.footerText.trim() && typeof endIndex === 'number' && endIndex > 1) {
    cellRequests.unshift({
      insertText: {
        location: { index: endIndex - 1 },
        text: `\n${format.footerText.trim()}\n`,
      },
    });
  }

  if (cellRequests.length > 0) {
    const batch2Res = await authorizedFetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: cellRequests }),
      }
    );
    if (!batch2Res.ok) {
      const err = await batch2Res.json().catch(() => ({}));
      throw new Error(err?.error?.message || 'Failed to populate table inside Google Doc.');
    }
  }

  return {
    documentId,
    docUrl: `https://docs.google.com/document/d/${documentId}/edit`,
  };
}

export async function exportGoogleDocBinary(
  documentId: string,
  mimeType:
    | 'application/pdf'
    | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
): Promise<Blob> {
  const res = await authorizedFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(documentId)}/export?mimeType=${encodeURIComponent(mimeType)}`
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Failed to export document (${res.status}).`);
  }
  return await res.blob();
}

export async function uploadBlobToDrive(
  blob: Blob,
  filename: string,
  mimeType: string,
  folderId?: string
): Promise<string | null> {
  try {
    const metadata: Record<string, unknown> = {
      name: filename,
      mimeType,
    };
    if (folderId && /^[a-zA-Z0-9_-]{5,120}$/.test(folderId)) {
      metadata.parents = [folderId];
    }

    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', new File([blob], filename, { type: mimeType }));

    const res = await authorizedFetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        body: form,
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return (data.id as string) || null;
  } catch {
    return null;
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function toBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  return uint8ToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function wrapBase64(b64: string): string {
  return b64.match(/.{1,76}/g)?.join('\r\n') || '';
}

export interface EmailAttachmentPayload {
  filename: string;
  mimeType: string;
  blob: Blob;
}

export async function sendTrainingReportEmail(params: {
  to: string;
  cc?: string;
  subject: string;
  bodyText: string;
  attachments: EmailAttachmentPayload[];
}): Promise<{ id: string }> {
  const boundary = `guardtrack_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const encodedSubject = `=?UTF-8?B?${uint8ToBase64(new TextEncoder().encode(params.subject))}?=`;

  const cleanHeader = (val: string) => val.replace(/[\r\n]+/g, ' ').trim();
  const lines: string[] = [
    `To: ${cleanHeader(params.to)}`,
    ...(params.cc?.trim() ? [`Cc: ${cleanHeader(params.cc)}`] : []),
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(uint8ToBase64(new TextEncoder().encode(params.bodyText))),
  ];

  for (const att of params.attachments) {
    const buf = new Uint8Array(await att.blob.arrayBuffer());
    const safeName = att.filename.replace(/["\r\n]/g, '');
    lines.push(
      `--${boundary}`,
      `Content-Type: ${att.mimeType}; name="${safeName}"`,
      `Content-Disposition: attachment; filename="${safeName}"`,
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(uint8ToBase64(buf))
    );
  }

  lines.push(`--${boundary}--`, '');

  const rawMime = lines.join('\r\n');
  const raw = toBase64UrlUtf8(rawMime);

  const res = await authorizedFetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Failed to send email via Gmail (${res.status}).`);
  }
  return (await res.json()) as { id: string };
}

async function ensureG4SLogoInDrive(): Promise<string | null> {
  try {
    const q = encodeURIComponent(
      "name='G4S_One-Company_Logo_Header.png' and mimeType contains 'image/' and trashed=false"
    );
    const searchRes = await authorizedFetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`
    );
    let fileId = '';
    if (searchRes.ok) {
      const data = await searchRes.json();
      if (data.files?.[0]?.id) {
        fileId = data.files[0].id;
      }
    }

    if (!fileId) {
      const localRes = await fetch(
        `${import.meta.env.BASE_URL}assets/aistudio/G4S_One-Company_Logo_180x136_e4cbde37.png`
      );
      if (!localRes.ok) return null;
      const blob = await localRes.blob();
      const file = new File([blob], 'G4S_One-Company_Logo_Header.png', { type: 'image/png' });
      const uploaded = await uploadImageToDrive(file);
      fileId = uploaded.id;
    }

    if (!fileId) return null;

    await authorizedFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'reader', type: 'anyone' }),
      }
    ).catch(() => {});

    return `https://drive.google.com/uc?export=view&id=${fileId}`;
  } catch {
    return null;
  }
}

export async function createG4STrainingDoc(
  data: G4SSessionReportData,
  folderId?: string
): Promise<{ documentId: string; docUrl: string }> {
  const docTitle = `${data.headerTitle || 'G4S Security Personnel Training'}${
    data.client ? ` - ${data.client}` : ''
  }${data.date ? ` (${data.date})` : ''}`;

  const createRes = await authorizedFetch('https://docs.googleapis.com/v1/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: docTitle }),
  });
  if (!createRes.ok) {
    const err = await createRes.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to create G4S Google Doc.');
  }
  const created = await createRes.json();
  const documentId = created.documentId as string;

  if (folderId && /^[a-zA-Z0-9_-]{5,120}$/.test(folderId)) {
    await authorizedFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(documentId)}?addParents=${encodeURIComponent(folderId)}`,
      { method: 'PATCH' }
    ).catch(() => {});
  }

  const trainerRows = data.trainers.length > 0 ? data.trainers : [{ id: '1', name: '—', designation: '—', remarks: '—' }];
  const attendeeRows = data.attendees.length > 0 ? data.attendees : [{ id: '1', clock: '—', name: '—', designation: '—', remarks: '—' }];
  const topicsText =
    data.topics.length > 0
      ? data.topics.map((t, i) => `${i + 1}. ${t}`).join('\n') + '\n\n'
      : '— No topics selected —\n\n';

  // Build document skeleton from bottom to top at index 1 so indices never shift
  const skeletonRequests: Record<string, unknown>[] = [];
  if (data.footerNote.trim()) {
    skeletonRequests.push({
      insertText: { location: { index: 1 }, text: `\n${data.footerNote.trim()}\n` },
    });
  }
  skeletonRequests.push(
    {
      insertTable: {
        rows: attendeeRows.length + 1,
        columns: 5,
        location: { index: 1 },
      },
    },
    { insertText: { location: { index: 1 }, text: '\nAttendees List\n' } },
    { insertText: { location: { index: 1 }, text: topicsText } },
    { insertText: { location: { index: 1 }, text: '\nTraining Topics\n' } },
    {
      insertTable: {
        rows: trainerRows.length + 1,
        columns: 4,
        location: { index: 1 },
      },
    },
    { insertText: { location: { index: 1 }, text: '\nTrainers\n' } },
    {
      insertTable: {
        rows: 1,
        columns: 2,
        location: { index: 1 },
      },
    }
  );

  const batch1Res = await authorizedFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: skeletonRequests }),
    }
  );
  if (!batch1Res.ok) {
    const err = await batch1Res.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to build G4S report structure.');
  }

  const docRes = await authorizedFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`
  );
  if (!docRes.ok) {
    throw new Error('Failed to inspect G4S Google Doc structure.');
  }
  const docJson = await docRes.json();
  const bodyContent: any[] = docJson.body?.content ?? [];
  const tables = bodyContent.filter((el) => Boolean(el.table));

  const headerTable = tables[0];
  const trainersTable = tables[1];
  const attendeesTable = tables[2];

  type WriteAction = {
    index: number;
    text?: string;
    bold?: boolean;
    fontSize?: number;
    align?: 'START' | 'END';
    inlineImageUri?: string;
  };
  const writes: WriteAction[] = [];

  // Heading paragraphs styling
  bodyContent.forEach((el) => {
    const txt = el.paragraph?.elements?.[0]?.textRun?.content?.trim();
    if (
      txt === 'Trainers' ||
      txt === 'Training Topics' ||
      txt === 'Attendees List'
    ) {
      writes.push({
        index: el.startIndex,
        bold: true,
        fontSize: 12,
      });
    }
  });

  // 1. Header Table (Left: Title & session metadata; Right: Logo)
  const logoUri = await ensureG4SLogoInDrive();
  if (headerTable?.table?.tableRows?.[0]?.tableCells) {
    const leftCell = headerTable.table.tableRows[0].tableCells[0];
    const rightCell = headerTable.table.tableRows[0].tableCells[1];
    const leftStart = leftCell?.content?.[0]?.startIndex;
    const rightStart = rightCell?.content?.[0]?.startIndex;

    const metaParts = [
      data.date ? `Date: ${data.date}` : '',
      data.client ? `Client / Site: ${data.client}` : '',
      data.location ? `Location: ${data.location}` : '',
    ]
      .filter(Boolean)
      .join('   |   ');

    const titleText = data.headerTitle || 'G4S Security Personnel Training';
    if (typeof leftStart === 'number') {
      writes.push({
        index: leftStart,
        text: metaParts ? `${titleText}\n${metaParts}` : titleText,
        bold: false,
      });
    }
    if (typeof rightStart === 'number') {
      if (logoUri) {
        writes.push({
          index: rightStart,
          inlineImageUri: logoUri,
          align: 'END',
        });
      } else {
        writes.push({
          index: rightStart,
          text: 'G4S\nAn Allied Universal Company',
          bold: true,
          align: 'END',
        });
      }
    }
  }

  // 2. Trainers Table (SL | Trainer Name | Designation | Remarks)
  if (trainersTable?.table?.tableRows) {
    const tRows: any[] = trainersTable.table.tableRows;
    const tHeaders = ['SL', 'Trainer Name', 'Designation / Credential', 'Remarks'];
    tHeaders.forEach((h, cIdx) => {
      const idx = tRows[0]?.tableCells?.[cIdx]?.content?.[0]?.startIndex;
      if (typeof idx === 'number') writes.push({ index: idx, text: h, bold: true });
    });
    trainerRows.forEach((tr, rIdx) => {
      const row = tRows[rIdx + 1];
      if (!row?.tableCells) return;
      const vals = [String(rIdx + 1), tr.name || '—', tr.designation || '—', tr.remarks || '—'];
      vals.forEach((v, cIdx) => {
        const idx = row.tableCells[cIdx]?.content?.[0]?.startIndex;
        if (typeof idx === 'number') writes.push({ index: idx, text: v });
      });
    });
  }

  // 3. Attendees Table (SL | Clock | Name | Designation | Remarks)
  if (attendeesTable?.table?.tableRows) {
    const aRows: any[] = attendeesTable.table.tableRows;
    const aHeaders = ['SL', 'Clock', 'Name', 'Designation', 'Remarks'];
    aHeaders.forEach((h, cIdx) => {
      const idx = aRows[0]?.tableCells?.[cIdx]?.content?.[0]?.startIndex;
      if (typeof idx === 'number') writes.push({ index: idx, text: h, bold: true });
    });
    attendeeRows.forEach((att, rIdx) => {
      const row = aRows[rIdx + 1];
      if (!row?.tableCells) return;
      const vals = [
        String(rIdx + 1),
        att.clock || '—',
        att.name || '—',
        att.designation || '—',
        att.remarks || '—',
      ];
      vals.forEach((v, cIdx) => {
        const idx = row.tableCells[cIdx]?.content?.[0]?.startIndex;
        if (typeof idx === 'number') writes.push({ index: idx, text: v });
      });
    });
  }

  // Build requests in descending startIndex order
  writes.sort((a, b) => b.index - a.index);

  const buildCellRequests = (allowImage: boolean): Record<string, unknown>[] => {
    const reqs: Record<string, unknown>[] = [];

    // Style header table borderless + set column widths
    if (typeof headerTable?.startIndex === 'number') {
      const zeroBorder = {
        color: { color: { rgbColor: { red: 1, green: 1, blue: 1 } } },
        width: { magnitude: 0, unit: 'PT' },
        dashStyle: 'SOLID',
      };
      reqs.push({
        updateTableCellStyle: {
          tableRange: {
            tableCellLocation: {
              tableStartLocation: { index: headerTable.startIndex },
              rowIndex: 0,
              columnIndex: 0,
            },
            rowSpan: 1,
            columnSpan: 2,
          },
          tableCellStyle: {
            borderTop: zeroBorder,
            borderBottom: {
              color: { color: { rgbColor: { red: 0.85, green: 0.87, blue: 0.9 } } },
              width: { magnitude: 1, unit: 'PT' },
              dashStyle: 'SOLID',
            },
            borderLeft: zeroBorder,
            borderRight: zeroBorder,
          },
          fields: 'borderTop,borderBottom,borderLeft,borderRight',
        },
      });
      reqs.push({
        updateTableColumnProperties: {
          tableStartLocation: { index: headerTable.startIndex },
          columnIndices: [1],
          tableColumnProperties: {
            widthType: 'FIXED_WIDTH',
            width: { magnitude: 130, unit: 'PT' },
          },
          fields: 'width,widthType',
        },
      });
    }

    for (const w of writes) {
      if (w.inlineImageUri) {
        if (allowImage) {
          reqs.push({
            insertInlineImage: {
              location: { index: w.index },
              uri: w.inlineImageUri,
              objectSize: {
                width: { magnitude: 105, unit: 'PT' },
                height: { magnitude: 79, unit: 'PT' },
              },
            },
          });
          if (w.align) {
            reqs.push({
              updateParagraphStyle: {
                range: { startIndex: w.index, endIndex: w.index + 1 },
                paragraphStyle: { alignment: w.align },
                fields: 'alignment',
              },
            });
          }
        } else {
          const fallback = 'G4S\nAn Allied Universal Company';
          reqs.push({
            insertText: { location: { index: w.index }, text: fallback },
          });
          reqs.push({
            updateParagraphStyle: {
              range: { startIndex: w.index, endIndex: w.index + fallback.length },
              paragraphStyle: { alignment: 'END' },
              fields: 'alignment',
            },
          });
        }
        continue;
      }

      if (w.text) {
        reqs.push({
          insertText: { location: { index: w.index }, text: w.text },
        });
        if (w.bold) {
          reqs.push({
            updateTextStyle: {
              range: { startIndex: w.index, endIndex: w.index + w.text.length },
              textStyle: { bold: true },
              fields: 'bold',
            },
          });
        }
        // Make the main header title line bold & 16pt
        const titleLine = data.headerTitle || 'G4S Security Personnel Training';
        if (w.text.startsWith(titleLine)) {
          reqs.push({
            updateTextStyle: {
              range: { startIndex: w.index, endIndex: w.index + titleLine.length },
              textStyle: {
                bold: true,
                fontSize: { magnitude: 16, unit: 'PT' },
              },
              fields: 'bold,fontSize',
            },
          });
        }
      } else if (w.bold || w.fontSize) {
        reqs.push({
          updateTextStyle: {
            range: { startIndex: w.index, endIndex: w.index + 15 },
            textStyle: {
              ...(w.bold ? { bold: true } : {}),
              ...(w.fontSize ? { fontSize: { magnitude: w.fontSize, unit: 'PT' } } : {}),
            },
            fields: [w.bold ? 'bold' : '', w.fontSize ? 'fontSize' : ''].filter(Boolean).join(','),
          },
        });
      }
    }
    return reqs;
  };

  let batch2Res = await authorizedFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: buildCellRequests(Boolean(logoUri)) }),
    }
  );

  // Fallback if Google Docs couldn't fetch the Drive image URL
  if (!batch2Res.ok && logoUri) {
    batch2Res = await authorizedFetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: buildCellRequests(false) }),
      }
    );
  }

  if (!batch2Res.ok) {
    const err = await batch2Res.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Failed to populate G4S training tables.');
  }

  return {
    documentId,
    docUrl: `https://docs.google.com/document/d/${documentId}/edit`,
  };
}

