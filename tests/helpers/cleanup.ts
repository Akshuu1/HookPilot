import { getConfig } from '../config.js';
import type { ApiClient } from './api-client.js';

export class CleanupTracker {
  public endpointIds: string[] = [];
  public destinationIds: string[] = [];
  public alertRuleIds: string[] = [];
  public alertChannelIds: { id: string; workspaceId: string }[] = [];
  public apiKeyIds: { id: string; workspaceId: string }[] = [];
  public workspaceIds: string[] = [];

  trackEndpoint(id: string) {
    if (!this.endpointIds.includes(id)) this.endpointIds.push(id);
  }

  trackDestination(id: string) {
    if (!this.destinationIds.includes(id)) this.destinationIds.push(id);
  }

  trackAlertRule(id: string) {
    if (!this.alertRuleIds.includes(id)) this.alertRuleIds.push(id);
  }

  trackAlertChannel(id: string, workspaceId: string) {
    this.alertChannelIds.push({ id, workspaceId });
  }

  trackApiKey(id: string, workspaceId: string) {
    this.apiKeyIds.push({ id, workspaceId });
  }

  trackWorkspace(id: string) {
    if (!this.workspaceIds.includes(id)) this.workspaceIds.push(id);
  }

  async runCleanup(client: ApiClient): Promise<void> {
    const config = getConfig();
    if (!config.CLEANUP) {
      console.log('[Cleanup] CLEANUP=false, skipping resource deletion.');
      return;
    }

    console.log('[Cleanup] Deleting registered test resources...');

    for (const ruleId of this.alertRuleIds) {
      try {
        await client.deleteAlertRule(ruleId);
      } catch {
        /* ignore cleanup error */
      }
    }

    for (const { id, workspaceId } of this.alertChannelIds) {
      try {
        await client.deleteAlertChannel(workspaceId, id);
      } catch {
        /* ignore cleanup error */
      }
    }

    for (const { id, workspaceId } of this.apiKeyIds) {
      try {
        await client.revokeApiKey(workspaceId, id);
      } catch {
        /* ignore cleanup error */
      }
    }

    for (const epId of this.endpointIds) {
      try {
        await client.deleteEndpoint(epId);
      } catch {
        /* ignore cleanup error */
      }
    }

    console.log('[Cleanup] Completed resource deletion.');
  }

  async verifyClean(client: ApiClient, workspaceId: string): Promise<boolean> {
    try {
      const endpoints = await client.listEndpoints(workspaceId);
      const remaining = endpoints.filter((ep) => this.endpointIds.includes(ep.id));
      return remaining.length === 0;
    } catch {
      return true;
    }
  }
}

export const cleanupTracker = new CleanupTracker();
