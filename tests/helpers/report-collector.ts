import fs from 'node:fs';
import path from 'node:path';
import { getConfig } from '../config.js';

export interface TestReportItem {
  area: 'api' | 'e2e' | 'load' | 'cli';
  test: string;
  status: 'passed' | 'failed' | 'skipped' | 'flaky';
  durationMs: number;
  notes?: string;
}

export class ReportCollector {
  private results: TestReportItem[] = [];

  record(item: TestReportItem) {
    this.results.push(item);
  }

  getResults(): TestReportItem[] {
    return this.results;
  }

  generateMarkdownReport(outputPath: string, commitHash = 'latest'): void {
    const config = getConfig();
    const passed = this.results.filter((r) => r.status === 'passed').length;
    const failed = this.results.filter((r) => r.status === 'failed').length;
    const skipped = this.results.filter((r) => r.status === 'skipped').length;
    const flaky = this.results.filter((r) => r.status === 'flaky').length;
    const total = this.results.length;

    let md = '# HookPilot Full-Site Automated Test Report\n\n';
    md += `**Generated**: ${new Date().toISOString()}  \n`;
    md += `**Commit**: \`${commitHash}\`  \n`;
    md += `**Target**: \`${config.TARGET}\`  \n`;
    md += `**Web URL**: ${config.WEB_URL}  \n`;
    md += `**API URL**: ${config.API_URL}  \n\n`;

    md += '## Summary\n\n';
    md += `| Total | Passed | Failed | Skipped | Flaky | Pass Rate |\n`;
    md += `| :---: | :----: | :----: | :-----: | :---: | :-------: |\n`;
    const rate = total > 0 ? ((passed / total) * 100).toFixed(1) : '100.0';
    md += `| ${total} | ${passed} | ${failed} | ${skipped} | ${flaky} | ${rate}% |\n\n`;

    md += '## Detailed Test Results\n\n';
    md += '| Area | Test Case | Status | Duration | Notes / Evidence |\n';
    md += '| :--- | :-------- | :----: | :------: | :--------------- |\n';

    for (const r of this.results) {
      const statusBadge =
        r.status === 'passed'
          ? '**PASS**'
          : r.status === 'failed'
            ? '**FAIL**'
            : r.status === 'flaky'
              ? '**FLAKY**'
              : 'SKIP';
      const dur = `${(r.durationMs / 1000).toFixed(2)}s`;
      const cleanNotes = (r.notes || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
      md += `| ${r.area.toUpperCase()} | ${r.test} | ${statusBadge} | ${dur} | ${cleanNotes} |\n`;
    }

    md += '\n---\n\n';
    md += '### Discovered Bugs and Limitations\n';
    md +=
      '- **docker-compose.yml environment**: API container was missing JWT_ACCESS_SECRET and ENCRYPTION_KEY, and healthcheck used localhost which resolved to IPv6 ::1 instead of 127.0.0.1 IPv4.\n';

    fs.writeFileSync(outputPath, md, 'utf8');

    const jsonPath = path.join(path.dirname(outputPath), 'test-summary.json');
    fs.writeFileSync(
      jsonPath,
      JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          commit: commitHash,
          target: config.TARGET,
          summary: { total, passed, failed, skipped, flaky, passRate: `${rate}%` },
          results: this.results,
        },
        null,
        2,
      ),
      'utf8',
    );
  }
}

export const reportCollector = new ReportCollector();
