import { ROSTER_CLIENTS_ROWS, ROSTER_GUARDS_ROWS } from '../data/trainingRoster';
import { DriveImageFile, SheetTableData } from '../types/training';

export type LocalTableKey = 'records' | 'guards' | 'clients' | 'trainers' | 'topics';

export interface LocalWorkspaceData {
  records: SheetTableData;
  guards: SheetTableData;
  clients: SheetTableData;
  trainers: SheetTableData;
  topics: SheetTableData;
  photos: LocalPhotoItem[];
}

export interface LocalPhotoItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  dataUrl: string;
}

const LOCAL_DATA_KEY = 'guardtrack_local_workspace_v1';

export const DEFAULT_LOCAL_TABLES: LocalWorkspaceData = {
  records: {
    headers: [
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
    ],
    rows: [],
  },
  guards: {
    headers: ['Clock', 'Guard Name', 'Designation', 'Assigned Client', 'Zone / Branch', 'Status'],
    rows: ROSTER_GUARDS_ROWS,
  },
  clients: {
    headers: ['Client Name', 'Site Location', 'Primary Contact', 'Required Topics', 'Status'],
    rows: ROSTER_CLIENTS_ROWS,
  },
  trainers: {
    headers: ['Trainer Name', 'Designation / Credential', 'Specialty', 'Email', 'Status'],
    rows: [],
  },
  topics: {
    headers: ['Topic Name', 'Category', 'Standard Hours', 'Validity (Days)', 'Status'],
    rows: [],
  },
  photos: [],
};

export function loadLocalWorkspaceData(): LocalWorkspaceData {
  try {
    const raw = localStorage.getItem(LOCAL_DATA_KEY);
    if (!raw) return DEFAULT_LOCAL_TABLES;
    const parsed = JSON.parse(raw) as Partial<LocalWorkspaceData>;
    return {
      records: parsed.records?.headers?.length ? parsed.records : DEFAULT_LOCAL_TABLES.records,
      guards:
        parsed.guards?.headers?.length && parsed.guards?.rows?.length
          ? parsed.guards
          : DEFAULT_LOCAL_TABLES.guards,
      clients:
        parsed.clients?.headers?.length && parsed.clients?.rows?.length
          ? parsed.clients
          : DEFAULT_LOCAL_TABLES.clients,
      trainers: parsed.trainers?.headers?.length ? parsed.trainers : DEFAULT_LOCAL_TABLES.trainers,
      topics: parsed.topics?.headers?.length ? parsed.topics : DEFAULT_LOCAL_TABLES.topics,
      photos: Array.isArray(parsed.photos) ? parsed.photos : [],
    };
  } catch {
    return DEFAULT_LOCAL_TABLES;
  }
}

export function saveLocalWorkspaceData(data: LocalWorkspaceData): void {
  try {
    localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota overflow
  }
}

function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(field.replace(/\s+/g, ' ').trim());
      field = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.replace(/\s+/g, ' ').trim());
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\s+/g, ' ').trim());
    rows.push(row);
  }
  return rows;
}

export function parsePastedSheetText(rawText: string): string[][] {
  if (!rawText.trim()) return [];

  const usesTabs = rawText.includes('\t');
  const parsedRows = usesTabs
    ? rawText
        .split(/\r?\n/)
        .map((line) => line.split('\t').map((cell) => cell.replace(/\s+/g, ' ').trim()))
    : parseCsvMatrix(rawText);

  return parsedRows.filter((cells) => {
    const hasContent = cells.some((c) => c.length > 0);
    if (!hasContent) return false;
    const isGrandTotal = cells.some((c) => c.toLowerCase() === 'grand total');
    return !isGrandTotal;
  });
}

export function toDriveImageStubs(photos: LocalPhotoItem[]): DriveImageFile[] {
  return photos.map((p) => ({
    id: p.id,
    name: p.name,
    mimeType: p.mimeType,
    modifiedTime: p.modifiedTime,
    webViewLink: p.dataUrl,
  }));
}
