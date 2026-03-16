/**
 * Data export utilities for path ratio analysis.
 * Exports scan results as JSON for feasibility spike analysis.
 */

import type { SenderGroup, SenderRecord } from '../types/state';

/** Export format for path ratio analysis */
export interface ScanExport {
  metadata: {
    exportedAt: string; // ISO timestamp
    extensionVersion: string;
    totalGroups: number;
    totalSenders: number;
    totalMessages: number;
  };
  pathDistribution: {
    pathA: number;
    pathB: number;
    pathC: number;
    pathAPercent: number;
    pathBPercent: number;
    pathCPercent: number;
  };
  groups: SenderGroup[];
  sendersByPath: {
    A: ExportSender[];
    B: ExportSender[];
    C: ExportSender[];
  };
  topSendersByFrequency: ExportSender[];
}

/** Simplified sender record for export */
export interface ExportSender {
  email: string;
  name: string;
  domain: string;
  messageCount: number;
  path: 'A' | 'B' | 'C';
  hasRfc8058: boolean;
  hasListUnsubscribe: boolean;
  hasBodyLink: boolean;
  confidenceScore: number;
  signals: string[];
}

/**
 * Convert scan results to exportable JSON format.
 */
export function prepareScanExport(groups: SenderGroup[]): ScanExport {
  const allSenders: SenderRecord[] = groups.flatMap((g) => g.senders);
  const totalMessages = groups.reduce((sum, g) => sum + g.totalMessages, 0);

  // Count by path
  const pathCounts = { A: 0, B: 0, C: 0 };
  for (const sender of allSenders) {
    pathCounts[sender.detectedPath]++;
  }

  const total = allSenders.length;

  // Convert to simplified format
  const exportSenders: ExportSender[] = allSenders.map((s) => ({
    email: s.senderEmail,
    name: s.senderName,
    domain: s.senderDomain,
    messageCount: s.messageCount,
    path: s.detectedPath,
    hasRfc8058: s.hasRfc8058,
    hasListUnsubscribe: s.listUnsubscribeUrl !== null,
    hasBodyLink: s.bodyUnsubLink !== null,
    confidenceScore: s.confidenceScore,
    signals: s.detectionSignals,
  }));

  // Group by path
  const sendersByPath = {
    A: exportSenders.filter((s) => s.path === 'A'),
    B: exportSenders.filter((s) => s.path === 'B'),
    C: exportSenders.filter((s) => s.path === 'C'),
  };

  // Top senders by message count
  const topSenders = [...exportSenders]
    .sort((a, b) => b.messageCount - a.messageCount)
    .slice(0, 20);

  return {
    metadata: {
      exportedAt: new Date().toISOString(),
      extensionVersion: '0.1.0',
      totalGroups: groups.length,
      totalSenders: total,
      totalMessages,
    },
    pathDistribution: {
      pathA: pathCounts.A,
      pathB: pathCounts.B,
      pathC: pathCounts.C,
      pathAPercent: total > 0 ? Math.round((pathCounts.A / total) * 100) : 0,
      pathBPercent: total > 0 ? Math.round((pathCounts.B / total) * 100) : 0,
      pathCPercent: total > 0 ? Math.round((pathCounts.C / total) * 100) : 0,
    },
    groups,
    sendersByPath,
    topSendersByFrequency: topSenders,
  };
}

/**
 * Convert export data to pretty-printed JSON string.
 */
export function serializeExport(data: ScanExport): string {
  return JSON.stringify(data, null, 2);
}

/**
 * Trigger a download of the export data as a JSON file.
 * Uses chrome.downloads API from service worker.
 */
export async function downloadExport(
  data: ScanExport,
  filename: string = `unsub-scan-${Date.now()}.json`,
): Promise<void> {
  const json = serializeExport(data);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  try {
    await chrome.downloads.download({
      url,
      filename,
      saveAs: true,
    });
  } finally {
    // Clean up blob URL after a delay
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
