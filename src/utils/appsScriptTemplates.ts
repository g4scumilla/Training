import { DEFAULT_DRIVE_FOLDER_ID } from '../data/trainingRoster';
import { WorkspaceConfig } from '../types/training';

export interface AppsScriptPreset {
  id: string;
  title: string;
  trigger: string;
  summary: string;
  buildCode: (config: WorkspaceConfig | null) => string;
}

export const APPS_SCRIPT_PRESETS: AppsScriptPreset[] = [
  {
    id: 'sync-drive-photos',
    title: 'Auto-Index New Drive Pictures into Training Records',
    trigger: 'Time-driven (Every 15 minutes or Hourly)',
    summary:
      'Scans your Drive training pictures folder for newly uploaded photos and appends unindexed photo links directly into your Training Records tab.',
    buildCode: (config) => {
      const sheetId = config?.spreadsheetId || 'YOUR_SPREADSHEET_ID';
      const folderId = config?.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
      const recordsTab = config?.tabMapping.records || 'Training_Records';

      return `/**
 * Auto-index new training photos from Google Drive into "${recordsTab}"
 * Recommended Trigger: Time-driven -> Every 15 minutes
 */
function syncNewTrainingPhotosToSheet() {
  const SPREADSHEET_ID = '${sheetId}';
  const FOLDER_ID = '${folderId}';
  const RECORDS_TAB = '${recordsTab}';

  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(RECORDS_TAB);
  if (!sheet) throw new Error('Tab not found: ' + RECORDS_TAB);

  const folder = DriveApp.getFolderById(FOLDER_ID);
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(h => String(h).toLowerCase());
  const photoCol = headers.findIndex(h => h.includes('photo') || h.includes('picture') || h.includes('drive'));

  const existingUrls = new Set();
  if (photoCol >= 0) {
    for (let r = 1; r < data.length; r++) {
      const val = String(data[r][photoCol] || '').trim();
      if (val) existingUrls.add(val);
    }
  }

  const files = folder.getFiles();
  let added = 0;
  while (files.hasNext()) {
    const file = files.next();
    if (!file.getMimeType().startsWith('image/')) continue;

    const url = file.getUrl();
    if (existingUrls.has(url)) continue;

    const recordId = 'TR-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss') + '-' + (added + 1);
    const dateStr = Utilities.formatDate(file.getDateCreated(), Session.getScriptTimeZone(), 'yyyy-MM-dd');

    sheet.appendRow([
      recordId,
      dateStr,
      '', // Clock
      '', // Guard
      '', // Designation
      '', // Client
      '', // Trainer
      '', // Topic
      '', // Hours
      '', // Expiry Date
      'Pending Review',
      url,
      'Imported from Drive file: ' + file.getName()
    ]);
    added++;
  }

  Logger.log('Indexed ' + added + ' new training photo(s).');
}`;
    },
  },
  {
    id: 'expiry-alerts',
    title: 'Daily Expiry & Renewal Alert Digest',
    trigger: 'Time-driven (Daily at 8:00 AM)',
    summary:
      'Checks Expiry Dates across your training records and sends one consolidated email digest listing guards whose certifications expire within 30 days or are already overdue.',
    buildCode: (config) => {
      const sheetId = config?.spreadsheetId || 'YOUR_SPREADSHEET_ID';
      const recordsTab = config?.tabMapping.records || 'Training_Records';

      return `/**
 * Send daily digest of expiring or overdue guard training certifications
 * Recommended Trigger: Time-driven -> Day timer -> 8am to 9am
 */
function sendTrainingExpiryDigest() {
  const SPREADSHEET_ID = '${sheetId}';
  const RECORDS_TAB = '${recordsTab}';
  const ALERT_RECIPIENT = Session.getActiveUser().getEmail();
  const LOOKAHEAD_DAYS = 30;

  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(RECORDS_TAB);
  if (!sheet) throw new Error('Tab not found: ' + RECORDS_TAB);

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return;

  const headers = values[0].map(h => String(h).toLowerCase());
  const col = (kw) => headers.findIndex(h => h.includes(kw));

  const idxGuard = col('guard');
  const idxClient = col('client');
  const idxTopic = col('topic');
  const idxExpiry = col('expir');

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const threshold = new Date(today.getTime() + LOOKAHEAD_DAYS * 86400000);

  const overdue = [];
  const dueSoon = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const rawExp = row[idxExpiry];
    if (!rawExp) continue;

    const expDate = new Date(rawExp);
    if (isNaN(expDate.getTime())) continue;

    const label = [
      row[idxGuard] || 'Unknown Guard',
      row[idxTopic] || 'Training',
      row[idxClient] ? '(' + row[idxClient] + ')' : '',
      '— Expires ' + Utilities.formatDate(expDate, Session.getScriptTimeZone(), 'yyyy-MM-dd')
    ].filter(Boolean).join(' ');

    if (expDate < today) {
      overdue.push('• [OVERDUE] ' + label);
    } else if (expDate <= threshold) {
      dueSoon.push('• [DUE SOON] ' + label);
    }
  }

  if (overdue.length === 0 && dueSoon.length === 0) return;

  const body = [
    'Guard Training Renewal Digest',
    '',
    overdue.length ? 'Overdue Records:\\n' + overdue.join('\\n') : '',
    dueSoon.length ? 'Expiring Within ' + LOOKAHEAD_DAYS + ' Days:\\n' + dueSoon.join('\\n') : '',
    '',
    'Open Sheet: ' + ss.getUrl()
  ].filter(Boolean).join('\\n');

  MailApp.sendEmail({
    to: ALERT_RECIPIENT,
    subject: 'Training Alert: ' + overdue.length + ' Overdue, ' + dueSoon.length + ' Due Soon',
    body: body
  });
}`;
    },
  },
  {
    id: 'dropdown-validation',
    title: 'Auto-Sync Dropdowns (Guards, Clients, Trainers, Topics)',
    trigger: 'On edit / On open',
    summary:
      'Keeps data validation dropdowns inside your Training Records sheet automatically synchronized with your Guards, Clients, Trainers, and Topics tabs so manual typos never break reporting.',
    buildCode: (config) => {
      const recordsTab = config?.tabMapping.records || 'Training_Records';
      const guardsTab = config?.tabMapping.guards || 'Guards';
      const clientsTab = config?.tabMapping.clients || 'Clients';
      const trainersTab = config?.tabMapping.trainers || 'Trainers';
      const topicsTab = config?.tabMapping.topics || 'Topics';

      return `/**
 * Keep dropdown validations in "${recordsTab}" synced with master tabs
 * Recommended Trigger: On open & On edit
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Training Automation')
    .addItem('Refresh Dropdowns', 'syncTrainingDropdowns')
    .addToUi();
  syncTrainingDropdowns();
}

function syncTrainingDropdowns() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const recordsSheet = ss.getSheetByName('${recordsTab}');
  if (!recordsSheet) return;

  const headers = recordsSheet.getRange(1, 1, 1, recordsSheet.getLastColumn()).getValues()[0]
    .map(h => String(h).toLowerCase());

  const rules = [
    { keyword: 'guard', sourceTab: '${guardsTab}' },
    { keyword: 'client', sourceTab: '${clientsTab}' },
    { keyword: 'trainer', sourceTab: '${trainersTab}' },
    { keyword: 'topic', sourceTab: '${topicsTab}' }
  ];

  rules.forEach(rule => {
    const colIdx = headers.findIndex(h => h.includes(rule.keyword));
    const sourceSheet = ss.getSheetByName(rule.sourceTab);
    if (colIdx < 0 || !sourceSheet) return;

    const range = sourceSheet.getRange('A2:A');
    const validation = SpreadsheetApp.newDataValidation()
      .requireValueInRange(range, true)
      .setAllowInvalid(true)
      .build();

    recordsSheet.getRange(2, colIdx + 1, 500, 1).setDataValidation(validation);
  });
}`;
    },
  },
];
