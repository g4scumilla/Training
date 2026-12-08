export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface DriveFolder {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface DriveImageFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  parents?: string[];
}

export type EntityTabKey = 'records' | 'guards' | 'clients' | 'trainers' | 'topics';

export interface TabMapping {
  records: string;
  guards: string;
  clients: string;
  trainers: string;
  topics: string;
}

export interface SheetTableData {
  headers: string[];
  rows: string[][];
  rowNumbers?: number[];
}

export interface NormalizedTrainingRecord {
  rowIndex: number; // 1-based row number in Google Sheet
  recordId: string;
  date: string;
  clock: string;
  guard: string;
  designation: string;
  client: string;
  trainer: string;
  topic: string;
  durationHours: string;
  expiryDate: string;
  status: string;
  photoUrl: string;
  photoFileId: string;
  notes: string;
  rawRow: string[];
}

export interface DirectoryEntry {
  rowIndex: number;
  name: string;
  secondary: string; // e.g., Badge ID / Contact / Specialty / Validity Days
  tertiary: string; // e.g., Site / Phone / Certification / Category
  status: string;
  rawRow: string[];
}

export interface GuardProfile {
  rowIndex: number;
  clock: string;
  name: string;
  designation: string;
  client: string;
  contact: string;
  status: string;
}

export interface TrainerProfile {
  rowIndex: number;
  name: string;
  designation: string;
  specialty: string;
  contact: string;
}

export interface G4STrainerRow {
  id: string;
  name: string;
  designation: string;
  remarks: string;
}

export interface G4SAttendeeRow {
  id: string;
  clock: string;
  name: string;
  designation: string;
  remarks: string;
}

export interface G4SSessionReportData {
  headerTitle: string;
  date: string;
  client: string;
  location: string;
  trainers: G4STrainerRow[];
  topics: string[];
  attendees: G4SAttendeeRow[];
  footerNote: string;
}

export interface WorkspaceConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  driveFolderId: string;
  driveFolderName: string;
  tabMapping: TabMapping;
}

export interface ConfirmActionState {
  title: string;
  description: string;
  targetLabel: string;
  details: string[];
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

export interface AiExtractedSession {
  date: string;
  guardNames: string[];
  clientName: string;
  trainerName: string;
  topicName: string;
  durationHours: number;
  status: string;
  notes: string;
  confidenceNotes: string;
}

export interface AiComplianceBrief {
  summary: string;
  overdueAlerts: string[];
  recommendations: string[];
  supervisorEmailDraft: string;
}

export interface AiAppsScriptResult {
  functionName: string;
  triggerType: string;
  explanation: string;
  scriptCode: string;
}

export interface TrainingFilterState {
  search: string;
  status: 'all' | 'completed' | 'pending' | 'alerts';
  client: string;
  guard: string;
  trainer: string;
  topic: string;
  dateFrom: string;
  dateTo: string;
}

export type ReportColumnKey =
  | 'recordId'
  | 'date'
  | 'clock'
  | 'guard'
  | 'designation'
  | 'client'
  | 'trainer'
  | 'topic'
  | 'durationHours'
  | 'expiryDate'
  | 'status'
  | 'photoUrl'
  | 'notes';

export interface ReportFormatConfig {
  title: string;
  subtitle: string;
  introText: string;
  footerText: string;
  columns: ReportColumnKey[];
  customInstructions: string;
}

