import { jsPDF } from 'jspdf';
import {
  AuditResultRecord,
  OverallReportPayload,
  ReportRecord,
} from '../types/seo';

function ensureSpace(doc: jsPDF, y: number, needed = 18): number {
  if (y + needed > 278) {
    doc.addPage();
    return 20;
  }
  return y;
}

function addWrappedLines(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight = 5
): number {
  const lines = doc.splitTextToSize(text, maxWidth);
  for (const line of lines) {
    if (y > 276) {
      doc.addPage();
      y = 20;
    }
    doc.text(String(line), x, y);
    y += lineHeight;
  }
  return y;
}

function addSectionHeading(doc: jsPDF, title: string, y: number): number {
  y = ensureSpace(doc, y, 16);
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text(title, 14, y);
  y += 2;
  doc.setDrawColor(226, 232, 240);
  doc.line(14, y, 196, y);
  return y + 5.5;
}

interface ScoreBarItem {
  label: string;
  score: number | null;
}

function drawScoreBarChart(
  doc: jsPDF,
  title: string,
  items: ScoreBarItem[],
  startY: number
): number {
  let y = ensureSpace(doc, startY, items.length * 8 + 18);
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text(title, 14, y);
  y += 5;

  const chartX = 14;
  const labelW = 28;
  const barX = chartX + labelW;
  const maxBarW = 128;
  const barH = 4.6;

  for (const item of items) {
    y = ensureSpace(doc, y, 9);
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(item.label, chartX, y + 3.6);

    // Background track
    doc.setFillColor(241, 245, 249);
    doc.rect(barX, y, maxBarW, barH, 'F');

    if (item.score !== null) {
      const clamped = Math.max(0, Math.min(100, Math.round(item.score)));
      const fillW = (clamped / 100) * maxBarW;
      if (clamped >= 80) {
        doc.setFillColor(16, 185, 129); // emerald-500
      } else if (clamped >= 60) {
        doc.setFillColor(59, 130, 246); // blue-500
      } else if (clamped >= 40) {
        doc.setFillColor(245, 158, 11); // amber-500
      } else {
        doc.setFillColor(239, 68, 68); // red-500
      }
      if (fillW > 0) {
        doc.rect(barX, y, fillW, barH, 'F');
      }
      doc.setTextColor(15, 23, 42);
      doc.text(`${clamped}/100`, barX + maxBarW + 4, y + 3.6);
    } else {
      doc.setTextColor(100, 116, 139);
      doc.text('N/A', barX + maxBarW + 4, y + 3.6);
    }

    y += 7.5;
  }

  return y + 3;
}

function fmtScore(score: number | null | undefined, available = true): string {
  if (!available || score === null || score === undefined) return 'Not Available';
  return `${score}/100`;
}

export function exportUrlResultToPdf(result: AuditResultRecord) {
  const doc = new jsPDF();
  let y = 18;

  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text('SEO AI PRO — URL Audit Report', 14, y);
  y += 8;

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  y = addWrappedLines(doc, `Page URL: ${result.pageUrl}`, 14, y, 182, 4.8);
  const pageType = result.moduleDetails?.pageType ?? 'General Page';
  const readability =
    typeof result.moduleDetails?.readabilityScore === 'number'
      ? `   |   Readability: ${result.moduleDetails.readabilityScore}/100`
      : '';
  doc.text(
    `Analyzed: ${new Date(result.analyzedAt).toLocaleString()}   |   Type: ${pageType}   |   Priority: ${result.priorityLevel.toUpperCase()}${readability}`,
    14,
    y
  );
  y += 6;

  doc.setDrawColor(203, 213, 225);
  doc.line(14, y, 196, y);
  y += 7;

  const md = result.moduleDetails;
  const aeoScore = md?.aeo?.available === false ? null : result.aeoScore;
  const aioScore = md?.aio?.available === false ? null : result.aioScore;
  const geoScore = md?.geo?.available === false ? null : result.geoScore;

  y = drawScoreBarChart(
    doc,
    '5-Pillar Score Breakdown',
    [
      { label: 'Overall Score', score: result.overallScore },
      { label: 'SEO (30%)', score: result.seoScore },
      { label: 'AEO (20%)', score: aeoScore },
      { label: 'AIO (15%)', score: aioScore },
      { label: 'GEO (15%)', score: geoScore },
      { label: 'E-E-A-T (20%)', score: result.eeatScore },
    ],
    y
  );

  if (md?.incompleteDataNote) {
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    y = addWrappedLines(doc, `Note: ${md.incompleteDataNote}`, 14, y, 182, 4.5);
    y += 3;
  }

  if (md?.eeat?.subScores) {
    const subs = md.eeat.subScores;
    y = addSectionHeading(doc, 'E-E-A-T Readiness Sub-Scores', y);
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Experience: ${fmtScore(subs.experience)}   |   Expertise: ${fmtScore(subs.expertise)}   |   Authoritativeness: ${fmtScore(subs.authoritativeness)}   |   Trustworthiness: ${fmtScore(subs.trustworthiness)}`,
      14,
      y
    );
    y += 5;
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    y = addWrappedLines(
      doc,
      'Note: E-E-A-T is an estimated content & trust readiness score, not an official Google metric.',
      14,
      y,
      182,
      4.2
    );
    y += 3;
  }

  y = addSectionHeading(doc, 'Technical & On-Page Telemetry', y);
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  const htmlSizeKb =
    typeof md?.htmlBytes === 'number'
      ? `   |   HTML Size: ${(md.htmlBytes / 1024).toFixed(1)} KB`
      : '';
  const metrics = [
    `HTTP Status: ${result.statusCode}   |   Response Time: ${result.loadTimeMs}ms   |   Word Count: ${result.wordCount}${htmlSizeKb}`,
    `Title (${result.titleLength} chars): ${result.title ?? 'Missing'}`,
    `Meta Description (${result.metaDescriptionLength} chars): ${result.metaDescription ?? 'Missing'}`,
    `Canonical: ${result.canonicalUrl ?? 'Missing'}   |   Mobile Viewport: ${result.hasViewportMeta ? 'Yes' : 'No'}`,
    `Headings: ${result.h1Count} H1 · ${result.h2Count} H2 · ${result.h3Count} H3   |   Images Missing Alt: ${result.imagesMissingAlt}/${result.imagesTotal}`,
    `Links: ${result.internalLinksCount} internal · ${result.externalLinksCount} external · ${result.brokenLinksCount} broken`,
    `Schema Markup: ${result.schemaTypes.length ? result.schemaTypes.join(', ') : 'None detected'}`,
  ];
  for (const m of metrics) {
    y = addWrappedLines(doc, m, 14, y, 182, 4.8);
  }
  if (md?.cwvNote) {
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    y = addWrappedLines(doc, `Core Web Vitals: ${md.cwvNote}`, 14, y + 1, 182, 4.2);
  }
  y += 4;

  y = addSectionHeading(doc, `Detected Problems (${result.detectedProblems.length})`, y);
  doc.setFontSize(9.5);
  if (result.detectedProblems.length === 0) {
    doc.setTextColor(51, 65, 85);
    doc.text('No critical structural problems detected on this URL.', 14, y);
    y += 6;
  } else {
    doc.setTextColor(185, 28, 28);
    for (const prob of result.detectedProblems) {
      y = addWrappedLines(doc, `• ${prob}`, 14, y, 182, 4.8);
    }
  }
  y += 4;

  y = addSectionHeading(doc, `Recommended Fixes (${result.recommendedFixes.length})`, y);
  doc.setFontSize(9.5);
  if (result.recommendedFixes.length === 0) {
    doc.setTextColor(51, 65, 85);
    doc.text('Maintain current on-page structure and monitor periodic audits.', 14, y);
  } else {
    doc.setTextColor(30, 64, 175);
    for (const fix of result.recommendedFixes) {
      y = addWrappedLines(doc, `• ${fix}`, 14, y, 182, 4.8);
    }
  }

  const safeName = result.pageUrl.replace(/[^a-z0-9]/gi, '_').slice(0, 40);
  doc.save(`seo_ai_pro_url_report_${safeName}.pdf`);
}

function exportOverallReportToPdf(doc: jsPDF, report: ReportRecord, overall: OverallReportPayload) {
  let y = 18;

  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text('SEO AI PRO — Overall Website Analysis Report', 14, y);
  y += 8;

  doc.setFontSize(10.5);
  doc.setTextColor(30, 64, 175);
  doc.text(`${overall.websiteName} (${overall.domain})`, 14, y);
  y += 5.5;

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  y = addWrappedLines(doc, `Website URL: ${overall.websiteUrl}`, 14, y, 182, 4.6);
  doc.text(
    `Analysis Date: ${new Date(overall.analysisDate).toLocaleString()}   |   Total Pages Analyzed: ${overall.totalPagesAnalyzed}`,
    14,
    y
  );
  y += 5;
  y = addWrappedLines(doc, `Scoring Formula: ${overall.scoringFormula}`, 14, y, 182, 4.5);
  y += 3;

  doc.setDrawColor(203, 213, 225);
  doc.line(14, y, 196, y);
  y += 6;

  y = drawScoreBarChart(
    doc,
    'Overall & 5-Pillar Scores',
    [
      { label: 'Overall Score', score: overall.scores.overall },
      { label: 'SEO (30%)', score: overall.scores.seo },
      { label: 'AEO (20%)', score: overall.scores.aeo },
      { label: 'AIO (15%)', score: overall.scores.aio },
      { label: 'GEO (15%)', score: overall.scores.geo },
      { label: 'E-E-A-T (20%)', score: overall.scores.eeat },
    ],
    y
  );

  if (overall.incompleteDataNote) {
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    y = addWrappedLines(doc, `Incomplete Data Note: ${overall.incompleteDataNote}`, 14, y, 182, 4.4);
    y += 3;
  }

  // E-E-A-T Sub-Scores
  const eeatSubs = overall.scores.eeatSubScores;
  y = addSectionHeading(doc, 'E-E-A-T Readiness Breakdown', y);
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Experience: ${fmtScore(eeatSubs.experience)}   |   Expertise: ${fmtScore(eeatSubs.expertise)}   |   Authoritativeness: ${fmtScore(eeatSubs.authoritativeness)}   |   Trustworthiness: ${fmtScore(eeatSubs.trustworthiness)}`,
    14,
    y
  );
  y += 4.5;
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  y = addWrappedLines(doc, overall.eeatDisclaimer, 14, y, 182, 4.2);
  y += 4;

  // Issue Counts & Duplicate Signals
  y = addSectionHeading(doc, 'Issue Severity Distribution & Duplicate Signals', y);
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Critical: ${overall.issueCounts.critical}   |   High: ${overall.issueCounts.high}   |   Medium: ${overall.issueCounts.medium}   |   Low: ${overall.issueCounts.low}`,
    14,
    y
  );
  y += 5.5;
  const dupLines = [
    `Duplicate Titles: ${overall.duplicateSignals.duplicateTitles.length ? overall.duplicateSignals.duplicateTitles.join(' | ') : 'None detected'}`,
    `Duplicate Meta Descriptions: ${overall.duplicateSignals.duplicateMetaDescriptions.length ? overall.duplicateSignals.duplicateMetaDescriptions.join(' | ') : 'None detected'}`,
    `Near-Duplicate Content Pairs: ${overall.duplicateSignals.nearDuplicatePages.length ? overall.duplicateSignals.nearDuplicatePages.join(' | ') : 'None detected'}`,
  ];
  doc.setFontSize(8.8);
  for (const line of dupLines) {
    y = addWrappedLines(doc, line, 14, y, 182, 4.5);
  }
  y += 4;

  // 6 Detailed Sub-Reports
  y = addSectionHeading(doc, 'Detailed Category Reports', y);
  const subReportList: Array<[string, string]> = [
    ['1. Technical SEO Report', overall.subReports.technicalSeo],
    ['2. AI Search Optimization Report (AEO / AIO / GEO)', overall.subReports.aiSearchOptimization],
    ['3. Content Quality Report', overall.subReports.contentQuality],
    ['4. Website Trust & E-E-A-T Report', overall.subReports.websiteTrust],
    ['5. Mobile Optimization Report', overall.subReports.mobileOptimization],
    ['6. Page Performance Report', overall.subReports.pagePerformance],
  ];
  for (const [subTitle, subBody] of subReportList) {
    y = ensureSpace(doc, y, 14);
    doc.setFontSize(9.8);
    doc.setTextColor(15, 23, 42);
    doc.text(subTitle, 14, y);
    y += 4.5;
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    y = addWrappedLines(doc, subBody, 14, y, 182, 4.5);
    y += 2.5;
  }
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  y = addWrappedLines(doc, `CWV Note: ${overall.cwvDisclaimer}`, 14, y, 182, 4.2);
  y += 4;

  // Recommended Fixes
  if (overall.recommendedFixes.length > 0) {
    y = addSectionHeading(doc, 'Top Recommended Fixes', y);
    doc.setFontSize(9);
    doc.setTextColor(30, 64, 175);
    for (const fix of overall.recommendedFixes) {
      y = addWrappedLines(doc, `• ${fix}`, 14, y, 182, 4.6);
    }
    y += 4;
  }

  // Final Improvement Strategy
  if (overall.finalImprovementStrategy.length > 0) {
    y = addSectionHeading(doc, 'Final Improvement Strategy', y);
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    overall.finalImprovementStrategy.forEach((step, idx) => {
      y = addWrappedLines(doc, `${idx + 1}. ${step}`, 14, y, 182, 4.6);
    });
    y += 4;
  }

  // 5-Part Final Assessment
  y = addSectionHeading(doc, 'Final Assessment & Action Roadmap', y);
  const assessmentBlocks: Array<[string, string[]]> = [
    ['What is working well', overall.finalAssessment.workingWell],
    ['What problems were detected', overall.finalAssessment.problemsDetected],
    ['What needs immediate attention', overall.finalAssessment.immediateAttention],
    ['What should be improved first', overall.finalAssessment.improveFirst ? [overall.finalAssessment.improveFirst] : []],
    ['How to increase search & AI visibility', overall.finalAssessment.searchReadinessNextSteps],
  ];
  for (const [heading, items] of assessmentBlocks) {
    if (!items || items.length === 0) continue;
    y = ensureSpace(doc, y, 12);
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(heading, 14, y);
    y += 4.5;
    doc.setFontSize(8.8);
    doc.setTextColor(51, 65, 85);
    for (const entry of items) {
      y = addWrappedLines(doc, `• ${entry}`, 14, y, 182, 4.5);
    }
    y += 2;
  }

  const slug = report.title.replace(/[^a-z0-9]/gi, '_').slice(0, 40);
  doc.save(`seo_ai_pro_${slug}.pdf`);
}

export function exportSavedReportToPdf(report: ReportRecord) {
  const doc = new jsPDF();
  const data = report.reportData ?? {};

  if (data.overallReport) {
    exportOverallReportToPdf(doc, report, data.overallReport);
    return;
  }

  let y = 18;
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text('SEO AI PRO — Audit Report', 14, y);
  y += 8;

  doc.setFontSize(11.5);
  y = addWrappedLines(doc, report.title, 14, y, 182, 5.5);
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  if (report.pageUrl) {
    y = addWrappedLines(doc, `Target URL: ${report.pageUrl}`, 14, y, 182, 4.8);
  }
  doc.text(`Generated: ${new Date(report.createdAt).toLocaleString()}`, 14, y);
  y += 6;

  doc.setDrawColor(203, 213, 225);
  doc.line(14, y, 196, y);
  y += 7;

  const md = data.moduleDetails;
  y = drawScoreBarChart(
    doc,
    '5-Pillar Score Summary',
    [
      { label: 'Overall Score', score: report.overallScore },
      { label: 'SEO (30%)', score: report.seoScore },
      { label: 'AEO (20%)', score: md?.aeo?.available === false ? null : report.aeoScore },
      { label: 'AIO (15%)', score: md?.aio?.available === false ? null : report.aioScore },
      { label: 'GEO (15%)', score: md?.geo?.available === false ? null : report.geoScore },
      { label: 'E-E-A-T (20%)', score: report.eeatScore },
    ],
    y
  );

  if (md?.incompleteDataNote) {
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    y = addWrappedLines(doc, `Note: ${md.incompleteDataNote}`, 14, y, 182, 4.5);
    y += 3;
  }

  if (typeof data.summary === 'string' && data.summary) {
    y = addSectionHeading(doc, 'Executive Summary', y);
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    y = addWrappedLines(doc, data.summary, 14, y, 182, 4.8);
    y += 4;
  }

  if (Array.isArray(data.detectedProblems) && data.detectedProblems.length > 0) {
    y = addSectionHeading(doc, 'Detected Problems', y);
    doc.setFontSize(9.5);
    doc.setTextColor(185, 28, 28);
    for (const item of data.detectedProblems) {
      y = addWrappedLines(doc, `• ${String(item)}`, 14, y, 182, 4.8);
    }
    y += 4;
  }

  if (Array.isArray(data.recommendedFixes) && data.recommendedFixes.length > 0) {
    y = addSectionHeading(doc, 'Recommended Fixes', y);
    doc.setFontSize(9.5);
    doc.setTextColor(30, 64, 175);
    for (const item of data.recommendedFixes) {
      y = addWrappedLines(doc, `• ${String(item)}`, 14, y, 182, 4.8);
    }
  }

  const slug = report.title.replace(/[^a-z0-9]/gi, '_').slice(0, 40);
  doc.save(`seo_ai_pro_${slug}.pdf`);
}
