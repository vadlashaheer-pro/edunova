import type { ProgressReportData } from '../../shared/types';

function formatDelta(delta: number | null, suffix = '%'): string {
  if (delta === null) return 'No prior period baseline';
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta}${suffix} vs previous period`;
}

/**
 * Generates a clean, multi-section Student Progress PDF report directly in the browser
 * using jsPDF loaded on demand (no window.open — iframe-safe direct download).
 */
export async function downloadProgressReportPdf(report: ProgressReportData): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 46;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 54) {
      doc.addPage();
      y = 48;
    }
  };

  // Header Banner
  doc.setFillColor(15, 23, 42); // Slate 900
  doc.roundedRect(margin, y, maxWidth, 78, 8, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(`EduNova ${report.period === 'weekly' ? 'Weekly' : 'Monthly'} Progress Report`, margin + 18, y + 28);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Student: ${report.student.fullName}  |  Class/Stage: ${report.student.classOrGrade || 'General'}  |  Curriculum: ${report.student.educationSystem || 'Adaptive'}`,
    margin + 18,
    y + 48
  );
  doc.text(
    `Reporting Window: ${report.periodLabel} (${report.dateRangeStart} to ${report.dateRangeEnd})  |  Generated: ${new Date(report.generatedAt).toLocaleDateString()}`,
    margin + 18,
    y + 64
  );
  y += 98;

  // Section 1: Measured Performance Summary
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Measured Activity & Assessment Summary', margin, y);
  y += 16;

  const m = report.measuredMetrics;
  const kpis = [
    {
      label: 'Study Time',
      value: `${m.studyMinutes} min`,
      sub: formatDelta(m.studyMinutesDeltaPct, '%'),
    },
    {
      label: 'Lessons / AI Steps',
      value: `${m.lessonsCompleted} lessons / ${m.teachingStepsCompleted} steps`,
      sub: `Previous period: ${m.previousLessonsCompleted} lessons`,
    },
    {
      label: 'Avg Quiz Accuracy',
      value: m.averageQuizScore !== null ? `${m.averageQuizScore}%` : 'No quizzes yet',
      sub: `${m.quizzesCompleted} quiz(zes) completed`,
    },
    {
      label: 'Consistency & Streak',
      value: `${m.consistencyPercent}% (${m.activeDays}/${m.totalDaysInPeriod} days)`,
      sub: `Current streak: ${m.currentStreakDays} day(s)`,
    },
  ];

  const colW = (maxWidth - 12) / 2;
  kpis.forEach((kpi, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = margin + col * (colW + 12);
    const boxY = y + row * 56;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, boxY, colW, 48, 6, 6, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label.toUpperCase(), x + 10, boxY + 14);

    doc.setFontSize(11.5);
    doc.setTextColor(15, 23, 42);
    doc.text(kpi.value, x + 10, boxY + 30);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(kpi.sub, x + 10, boxY + 42);
  });
  y += 126;

  // Section 2: 6-State Evidence-Based Mastery Breakdown
  ensureSpace(90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Evidence-Based Topic Mastery (6-State Model)', margin, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);

  const mb = report.masteryBreakdown;
  const masteryLine = `Mastered: ${mb.mastered.length}  |  Proficient: ${mb.proficient.length}  |  Developing: ${mb.developing.length}  |  Learning: ${mb.learning.length}  |  Needs Revision: ${mb.needsRevision.length}  |  Not Started: ${mb.notStartedCount}`;
  const wrappedMastery = doc.splitTextToSize(masteryLine, maxWidth);
  doc.text(wrappedMastery, margin, y);
  y += wrappedMastery.length * 13 + 8;

  if (report.strengths.length > 0) {
    const strLines = doc.splitTextToSize(`Verified Strengths: ${report.strengths.join(', ')}`, maxWidth);
    doc.setTextColor(6, 95, 70);
    doc.text(strLines, margin, y);
    y += strLines.length * 13 + 4;
  }
  if (report.weakAreas.length > 0) {
    const weakText = report.weakAreas
      .map((w) => `${w.topic} (${w.subject}, ${w.score}%)`)
      .join(', ');
    const weakLines = doc.splitTextToSize(`Priority Focus Areas: ${weakText}`, maxWidth);
    doc.setTextColor(153, 27, 27);
    doc.text(weakLines, margin, y);
    y += weakLines.length * 13 + 6;
  }
  y += 6;

  // Section 3: Subject Breakdown
  ensureSpace(90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Subject-by-Subject Progress', margin, y);
  y += 16;

  if (report.subjectBreakdown.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No subject activity recorded in this reporting window yet.', margin, y);
    y += 20;
  } else {
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y - 10, maxWidth, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text('Subject', margin + 6, y + 2);
    doc.text('Study Min', margin + 175, y + 2);
    doc.text('Lessons', margin + 245, y + 2);
    doc.text('Avg Quiz', margin + 305, y + 2);
    doc.text('Mastery Status', margin + 375, y + 2);
    y += 18;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    for (const row of report.subjectBreakdown.slice(0, 12)) {
      ensureSpace(22);
      doc.setTextColor(15, 23, 42);
      const subjLabel = `${row.subject}${row.isCustomSubject ? ' (Custom)' : ''}`.slice(0, 28);
      doc.text(subjLabel, margin + 6, y);
      doc.text(`${row.studyMinutes}m`, margin + 175, y);
      doc.text(`${row.lessonsCompleted}`, margin + 245, y);
      doc.text(row.averageQuizScore !== null ? `${row.averageQuizScore}%` : '—', margin + 305, y);
      const stateLabel = row.masteryState.replace(/_/g, ' ');
      const masteryStr =
        row.masteryScore !== null ? `${row.masteryScore}% (${stateLabel})` : stateLabel;
      doc.text(masteryStr.slice(0, 24), margin + 375, y);
      doc.setDrawColor(241, 245, 249);
      doc.line(margin, y + 5, margin + maxWidth, y + 5);
      y += 18;
    }
    y += 8;
  }

  // Section 4: Measured Analysis vs AI Recommendations
  ensureSpace(90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('4. Actionable Next-Period Plan', margin, y);
  y += 16;

  for (const rec of report.recommendations) {
    ensureSpace(44);
    const badge = rec.source === 'measured_analysis' ? '[MEASURED DATA]' : '[AI RECOMMENDATION]';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    if (rec.source === 'measured_analysis') {
      doc.setTextColor(3, 105, 161);
    } else {
      doc.setTextColor(109, 40, 217);
    }
    doc.text(`${badge} ${rec.title}`, margin, y);
    y += 12;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    const bodyLines = doc.splitTextToSize(rec.detail, maxWidth - 10);
    doc.text(bodyLines, margin + 8, y);
    y += bodyLines.length * 12 + 8;
  }

  // Footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `EduNova Adaptive Learning Platform — Verified Evidence-Based Progress Report (Page ${i} of ${pageCount})`,
      margin,
      pageHeight - 24
    );
  }

  const safeSlug =
    report.student.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'student';
  doc.save(`edunova-${report.period}-report-${safeSlug}-${report.dateRangeEnd}.pdf`);
}
