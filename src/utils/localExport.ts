import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { REPORT_COLUMN_LABELS } from '../services/googleApi';
import {
  G4SSessionReportData,
  NormalizedTrainingRecord,
  ReportColumnKey,
  ReportFormatConfig,
} from '../types/training';

async function loadG4SLogoBase64(): Promise<string | null> {
  try {
    const res = await fetch(
      `${import.meta.env.BASE_URL}assets/aistudio/G4S_One-Company_Logo_180x136_e4cbde37.png`
    );
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportG4SPdfLocal(data: G4SSessionReportData, filenameSlug: string) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;

  // Header top right logo
  const logoDataUrl = await loadG4SLogoBase64();
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', pageWidth - margin - 78, 28, 78, 59);
  }

  // Header left title & metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(data.headerTitle || 'G4S Security Personnel Training', margin, 48);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  const metaLine = [
    data.date ? `Date: ${data.date}` : '',
    data.client ? `Client / Site: ${data.client}` : '',
    data.location ? `Location: ${data.location}` : '',
  ]
    .filter(Boolean)
    .join('   |   ');
  if (metaLine) {
    doc.text(metaLine, margin, 68);
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(margin, 96, pageWidth - margin, 96);

  let cursorY = 116;

  // Trainers Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Trainers', margin, cursorY);

  const trainerRows =
    data.trainers.length > 0
      ? data.trainers.map((tr, i) => [
          String(i + 1),
          tr.name || '—',
          tr.designation || '—',
          tr.remarks || '—',
        ])
      : [['1', '—', '—', '—']];

  autoTable(doc, {
    startY: cursorY + 6,
    margin: { left: margin, right: margin },
    head: [['SL', 'Trainer Name', 'Designation / Credential', 'Remarks']],
    body: trainerRows,
    styles: { fontSize: 9, cellPadding: 5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    theme: 'grid',
    columnStyles: { 0: { cellWidth: 32 } },
  });

  cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY + 40) + 18;

  // Training Topics
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Training Topics', margin, cursorY);
  cursorY += 14;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  if (data.topics.length === 0) {
    doc.text('— No topics selected —', margin, cursorY);
    cursorY += 16;
  } else {
    data.topics.forEach((topic, idx) => {
      const lines = doc.splitTextToSize(`${idx + 1}. ${topic}`, pageWidth - margin * 2);
      doc.text(lines, margin, cursorY);
      cursorY += lines.length * 12 + 2;
    });
    cursorY += 8;
  }

  // Attendees Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Attendees List', margin, cursorY);

  const attendeeRows =
    data.attendees.length > 0
      ? data.attendees.map((att, i) => [
          String(i + 1),
          att.clock || '—',
          att.name || '—',
          att.designation || '—',
          att.remarks || '—',
        ])
      : [['1', '—', '—', '—', '—']];

  autoTable(doc, {
    startY: cursorY + 6,
    margin: { left: margin, right: margin },
    head: [['SL', 'Clock', 'Name', 'Designation', 'Remarks']],
    body: attendeeRows,
    styles: { fontSize: 9, cellPadding: 5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    theme: 'grid',
    columnStyles: { 0: { cellWidth: 32 }, 1: { cellWidth: 68 } },
  });

  if (data.footerNote.trim()) {
    const endY = ((doc as any).lastAutoTable?.finalY ?? cursorY + 50) + 22;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(data.footerNote.trim(), margin, Math.min(endY, doc.internal.pageSize.getHeight() - 30));
  }

  doc.save(`${filenameSlug}.pdf`);
}

export async function exportG4SDocLocal(data: G4SSessionReportData, filenameSlug: string) {
  const logoDataUrl = await loadG4SLogoBase64();
  const metaLine = [
    data.date ? `Date: ${escapeHtml(data.date)}` : '',
    data.client ? `Client / Site: ${escapeHtml(data.client)}` : '',
    data.location ? `Location: ${escapeHtml(data.location)}` : '',
  ]
    .filter(Boolean)
    .join(' &nbsp;|&nbsp; ');

  const trainersHtml = (
    data.trainers.length > 0
      ? data.trainers
      : [{ id: '1', name: '—', designation: '—', remarks: '—' }]
  )
    .map(
      (tr, idx) => `
      <tr>
        <td style="border:1px solid #cbd5e1;padding:6px 8px;width:36px;">${idx + 1}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 8px;">${escapeHtml(tr.name || '—')}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 8px;">${escapeHtml(tr.designation || '—')}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 8px;">${escapeHtml(tr.remarks || '—')}</td>
      </tr>`
    )
    .join('');

  const topicsHtml =
    data.topics.length > 0
      ? `<ol style="margin:6px 0 14px 20px;padding:0;font-size:11pt;">${data.topics
          .map((t) => `<li style="margin-bottom:3px;">${escapeHtml(t)}</li>`)
          .join('')}</ol>`
      : `<p style="font-size:10.5pt;color:#64748b;">— No topics selected —</p>`;

  const attendeesHtml = (
    data.attendees.length > 0
      ? data.attendees
      : [{ id: '1', clock: '—', name: '—', designation: '—', remarks: '—' }]
  )
    .map(
      (att, idx) => `
      <tr>
        <td style="border:1px solid #cbd5e1;padding:6px 8px;width:36px;">${idx + 1}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 8px;">${escapeHtml(att.clock || '—')}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 8px;">${escapeHtml(att.name || '—')}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 8px;">${escapeHtml(att.designation || '—')}</td>
        <td style="border:1px solid #cbd5e1;padding:6px 8px;">${escapeHtml(att.remarks || '—')}</td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head><meta charset="utf-8"><title>${escapeHtml(data.headerTitle)}</title></head>
<body style="font-family:Calibri,Arial,sans-serif;color:#0f172a;margin:28px;">
  <table style="width:100%;border-collapse:collapse;border-bottom:1px solid #cbd5e1;margin-bottom:16px;">
    <tr>
      <td style="vertical-align:top;padding-bottom:10px;">
        <div style="font-size:18pt;font-weight:bold;color:#0f172a;">${escapeHtml(
          data.headerTitle || 'G4S Security Personnel Training'
        )}</div>
        <div style="font-size:10pt;color:#475569;margin-top:4px;">${metaLine}</div>
      </td>
      <td style="text-align:right;vertical-align:top;padding-bottom:10px;width:130px;">
        ${
          logoDataUrl
            ? `<img src="${logoDataUrl}" width="105" height="79" alt="G4S Logo" />`
            : `<strong style="font-size:14pt;">G4S</strong>`
        }
      </td>
    </tr>
  </table>

  <h3 style="font-size:12pt;margin:14px 0 6px 0;">Trainers</h3>
  <table style="width:100%;border-collapse:collapse;font-size:10pt;margin-bottom:14px;">
    <thead>
      <tr style="background:#f1f5f9;">
        <th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">SL</th>
        <th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">Trainer Name</th>
        <th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">Designation / Credential</th>
        <th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">Remarks</th>
      </tr>
    </thead>
    <tbody>${trainersHtml}</tbody>
  </table>

  <h3 style="font-size:12pt;margin:14px 0 6px 0;">Training Topics</h3>
  ${topicsHtml}

  <h3 style="font-size:12pt;margin:14px 0 6px 0;">Attendees List</h3>
  <table style="width:100%;border-collapse:collapse;font-size:10pt;">
    <thead>
      <tr style="background:#f1f5f9;">
        <th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">SL</th>
        <th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">Clock</th>
        <th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">Name</th>
        <th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">Designation</th>
        <th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">Remarks</th>
      </tr>
    </thead>
    <tbody>${attendeesHtml}</tbody>
  </table>

  ${
    data.footerNote.trim()
      ? `<p style="font-size:9pt;color:#64748b;margin-top:18px;">${escapeHtml(
          data.footerNote.trim()
        )}</p>`
      : ''
  }
</body>
</html>`;

  const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
  triggerDownload(blob, `${filenameSlug}.doc`);
}

function getRecordField(rec: NormalizedTrainingRecord, col: ReportColumnKey): string {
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

export async function exportCustomTablePdfLocal(
  format: ReportFormatConfig,
  records: NormalizedTrainingRecord[],
  filenameSlug: string
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const margin = 36;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(format.title || 'Training Records Report', margin, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  const sub = [format.subtitle, `Generated: ${new Date().toISOString().slice(0, 10)}`, `Rows: ${records.length}`]
    .filter(Boolean)
    .join('  |  ');
  doc.text(sub, margin, 58);

  const cols = format.columns.length > 0 ? format.columns : (['date', 'clock', 'guard', 'designation', 'client', 'trainer', 'topic', 'status'] as ReportColumnKey[]);

  autoTable(doc, {
    startY: 74,
    margin: { left: margin, right: margin },
    head: [cols.map((c) => REPORT_COLUMN_LABELS[c])],
    body: records.map((r) => cols.map((c) => getRecordField(r, c))),
    styles: { fontSize: 8.5, cellPadding: 4.5 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    theme: 'grid',
  });

  doc.save(`${filenameSlug}.pdf`);
}

export function exportCustomTableDocLocal(
  format: ReportFormatConfig,
  records: NormalizedTrainingRecord[],
  filenameSlug: string
) {
  const cols = format.columns.length > 0 ? format.columns : (['date', 'clock', 'guard', 'designation', 'client', 'trainer', 'topic', 'status'] as ReportColumnKey[]);
  const headHtml = cols
    .map((c) => `<th style="border:1px solid #cbd5e1;padding:6px 8px;text-align:left;">${escapeHtml(REPORT_COLUMN_LABELS[c])}</th>`)
    .join('');
  const bodyHtml = records
    .map(
      (r) =>
        `<tr>${cols
          .map((c) => `<td style="border:1px solid #cbd5e1;padding:6px 8px;">${escapeHtml(getRecordField(r, c))}</td>`)
          .join('')}</tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escapeHtml(format.title)}</title></head>
<body style="font-family:Calibri,Arial,sans-serif;margin:28px;">
  <h2 style="margin-bottom:4px;">${escapeHtml(format.title || 'Training Records Report')}</h2>
  <p style="font-size:10pt;color:#475569;">${escapeHtml(format.subtitle || '')}</p>
  <table style="width:100%;border-collapse:collapse;font-size:10pt;">
    <thead><tr style="background:#f1f5f9;">${headHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
</body></html>`;

  triggerDownload(new Blob(['\ufeff', html], { type: 'application/msword' }), `${filenameSlug}.doc`);
}
