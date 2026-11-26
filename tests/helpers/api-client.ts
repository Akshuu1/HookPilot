import { getConfig } from '../config.js';

export interface ApiResponse<T = any> {
  status: number;
  data: T;
  headers: Headers;
  rawText: string;
}

export class ApiClient {
  public baseUrl: string;
  public token: string | null = null;
  public cookie: string | null = null;

  constructor(baseUrl?: string) {
    const config = getConfig();
    this.baseUrl = baseUrl || config.API_URL;
  }

  setToken(token: string) {
    this.token = token;
  }

  setCookie(cookie: string) {
    this.cookie = cookie;
  }

  private async request<T = any>(
    path: string,
    options: RequestInit & { rawBody?: string } = {},
  ): Promise<ApiResponse<T>> {
    const url = path.startsWith('http') ? path : `${this.baseUrl}${path}`;
    const headers = new Headers(options.headers || {});

    if (this.token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }

    if (this.cookie && !headers.has('Cookie')) {
      headers.set('Cookie', this.cookie);
    }

    let body = options.body;
    if (options.rawBody !== undefined) {
      body = options.rawBody;
    } else if (
      body &&
      typeof body === 'object' &&
      !(body instanceof Buffer) &&
      !(body instanceof URLSearchParams)
    ) {
      if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      body = JSON.stringify(body);
    }

    const res = await fetch(url, {
      ...options,
      headers,
      body,
    });

    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      this.cookie = setCookie.split(';')[0];
    }

    const rawText = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(rawText);
    } catch {
      data = rawText;
    }

    return {
      status: res.status,
      data,
      headers: res.headers,
      rawText,
    };
  }

  // Health
  async health() {
    return this.request('/health');
  }

  async ready() {
    return this.request('/ready');
  }

  // Auth
  async register(email: string, password: string, name = 'Test User') {
    const res = await this.request('/auth/register', {
      method: 'POST',
      body: { email, password, name },
    });
    if (res.data?.accessToken) {
      this.token = res.data.accessToken;
    }
    return res;
  }

  async login(email: string, password: string) {
    const res = await this.request('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    if (res.data?.accessToken) {
      this.token = res.data.accessToken;
    }
    return res;
  }

  async refresh(cookieOverride?: string) {
    const origin = new URL(getConfig().WEB_URL).origin;
    const headers: Record<string, string> = {
      Origin: origin,
    };
    if (cookieOverride) {
      headers['Cookie'] = cookieOverride;
    }
    const res = await this.request('/auth/refresh', {
      method: 'POST',
      headers,
    });
    if (res.data?.accessToken) {
      this.token = res.data.accessToken;
    }
    return res;
  }

  async logout() {
    const origin = new URL(getConfig().WEB_URL).origin;
    const res = await this.request('/auth/logout', {
      method: 'POST',
      headers: { Origin: origin },
    });
    this.token = null;
    this.cookie = null;
    return res;
  }

  async getMe() {
    return this.request('/auth/me');
  }

  // Workspaces
  async createWorkspace(name: string) {
    const res = await this.request('/workspaces', {
      method: 'POST',
      body: { name },
    });
    if (res.data?.workspace) {
      Object.assign(res.data, res.data.workspace);
    }
    return res;
  }

  async listWorkspaces() {
    return this.request('/workspaces');
  }

  // Endpoints
  async createEndpoint(workspaceId: string, data: any) {
    const res = await this.request(`/workspaces/${workspaceId}/endpoints`, {
      method: 'POST',
      body: data,
    });
    if (res.data?.endpoint) {
      Object.assign(res.data, res.data.endpoint);
    }
    return res;
  }

  async getEndpoint(id: string) {
    const res = await this.request(`/endpoints/${id}`);
    if (res.data?.endpoint) {
      Object.assign(res.data, res.data.endpoint);
    }
    return res;
  }

  async listEndpoints(workspaceId: string) {
    const res = await this.request(`/workspaces/${workspaceId}/endpoints`);
    if (res.data?.endpoints) return res.data.endpoints;
    return Array.isArray(res.data) ? res.data : [];
  }

  async updateEndpoint(id: string, data: any) {
    const res = await this.request(`/endpoints/${id}`, {
      method: 'PATCH',
      body: data,
    });
    if (res.data?.endpoint) {
      Object.assign(res.data, res.data.endpoint);
    }
    return res;
  }

  async deleteEndpoint(id: string) {
    return this.request(`/endpoints/${id}`, {
      method: 'DELETE',
    });
  }

  // Destinations
  async createDestination(endpointId: string, data: any) {
    const res = await this.request(`/endpoints/${endpointId}/destinations`, {
      method: 'POST',
      body: data,
    });
    if (res.data?.destination) {
      Object.assign(res.data, res.data.destination);
    }
    return res;
  }

  async getDestination(id: string) {
    const res = await this.request(`/destinations/${id}`);
    if (res.data?.destination) {
      Object.assign(res.data, res.data.destination);
    }
    return res;
  }

  async listDestinations(endpointId: string) {
    const res = await this.request(`/endpoints/${endpointId}/destinations`);
    if (res.data?.data) return res.data.data;
    if (res.data?.destinations) return res.data.destinations;
    return Array.isArray(res.data) ? res.data : [];
  }

  async updateDestination(id: string, data: any) {
    const res = await this.request(`/destinations/${id}`, {
      method: 'PATCH',
      body: data,
    });
    if (res.data?.destination) {
      Object.assign(res.data, res.data.destination);
    }
    return res;
  }

  async deleteDestination(id: string) {
    return this.request(`/destinations/${id}`, {
      method: 'DELETE',
    });
  }

  async testFilter(destinationId: string, payload: any) {
    return this.request(`/destinations/${destinationId}/test-filter`, {
      method: 'POST',
      body: payload,
    });
  }

  async previewFilter(destinationId: string, payload: any) {
    return this.request(`/destinations/${destinationId}/filter-preview`, {
      method: 'POST',
      body: payload,
    });
  }

  // Ingest Webhook
  async ingestWebhook(
    slug: string,
    rawBody: string,
    headers: Record<string, string> = {},
    method = 'POST',
  ) {
    return this.request(`/in/${slug}`, {
      method,
      headers,
      rawBody,
    });
  }

  // Events
  async getEvents(endpointId: string, query: Record<string, string | number> = {}) {
    const qs = new URLSearchParams(query as any).toString();
    const q = qs ? `?${qs}` : '';
    return this.request(`/endpoints/${endpointId}/events${q}`);
  }

  async getEvent(id: string) {
    return this.request(`/events/${id}`);
  }

  async replayEvent(id: string, scope = 'failed') {
    return this.request(`/events/${id}/replay`, {
      method: 'POST',
      body: { scope },
    });
  }

  // Deliveries
  async getDelivery(id: string) {
    return this.request(`/deliveries/${id}`);
  }

  async replayDelivery(id: string, force = false) {
    return this.request(`/deliveries/${id}/replay`, {
      method: 'POST',
      body: { force },
    });
  }

  async forceDeliver(id: string) {
    return this.request(`/deliveries/${id}/force-deliver`, {
      method: 'POST',
    });
  }

  // Alert Channels
  async createAlertChannel(workspaceId: string, data: any) {
    return this.request(`/workspaces/${workspaceId}/alert-channels`, {
      method: 'POST',
      body: data,
    });
  }

  async listAlertChannels(workspaceId: string) {
    return this.request(`/workspaces/${workspaceId}/alert-channels`);
  }

  async deleteAlertChannel(workspaceId: string, id: string) {
    return this.request(`/workspaces/${workspaceId}/alert-channels/${id}`, {
      method: 'DELETE',
    });
  }

  // Alert Rules
  async createAlertRule(workspaceId: string, data: any) {
    return this.request(`/workspaces/${workspaceId}/alert-rules`, {
      method: 'POST',
      body: data,
    });
  }

  async listAlertRules(workspaceId: string) {
    return this.request(`/workspaces/${workspaceId}/alert-rules`);
  }

  async getAlertRule(id: string) {
    return this.request(`/alert-rules/${id}`);
  }

  async deleteAlertRule(id: string) {
    return this.request(`/alert-rules/${id}`, {
      method: 'DELETE',
    });
  }

  async testEvaluateAlertRule(workspaceId: string, data: any) {
    return this.request(`/workspaces/${workspaceId}/alert-rules/test-evaluate`, {
      method: 'POST',
      body: data,
    });
  }

  async getAlertHistory(workspaceId: string) {
    return this.request(`/workspaces/${workspaceId}/alert-history`);
  }

  // API Keys
  async createApiKey(workspaceId: string, name: string, role = 'member') {
    return this.request(`/workspaces/${workspaceId}/api-keys`, {
      method: 'POST',
      body: { name, role },
    });
  }

  async listApiKeys(workspaceId: string) {
    return this.request(`/workspaces/${workspaceId}/api-keys`);
  }

  async revokeApiKey(workspaceId: string, keyId: string) {
    return this.request(`/workspaces/${workspaceId}/api-keys/${keyId}`, {
      method: 'DELETE',
    });
  }

  // Analytics
  async getAnalytics(workspaceId: string, query: Record<string, string | number> = {}) {
    const qs = new URLSearchParams(query as any).toString();
    const q = qs ? `?${qs}` : '';
    return this.request(`/workspaces/${workspaceId}/analytics${q}`);
  }

  // OAuth
  async oauthStart(provider: string, returnTo?: string) {
    const q = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}&json=true` : '?json=true';
    return this.request(`/auth/oauth/${provider}/start${q}`, {
      headers: { Accept: 'application/json' },
    });
  }

  async oauthCallback(provider: string, code?: string, state?: string) {
    const params = new URLSearchParams();
    if (code) params.set('code', code);
    if (state) params.set('state', state);
    return this.request(`/auth/oauth/${provider}/callback?${params.toString()}`);
  }
}
