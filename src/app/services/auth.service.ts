import {computed, inject, Injectable, PLATFORM_ID, signal} from '@angular/core';
import {isPlatformBrowser} from '@angular/common';

const AUTH_URL = 'https://auth.trainy.app';
export const API_URL = 'https://rbc.trainy.app';
const API_VERSION = 'v7';
const RETURN_PARAM = 'return_to';
const SESSION_URL = '/auth/session';
const SESSION_HEADERS = {'X-Trainy-Session': '1'};
const EMPTY: Session = {accessToken: null, refreshToken: null};

interface Session {
  accessToken: string | null;
  refreshToken: string | null;
}

interface Me {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

@Injectable({providedIn: 'root'})
export class AuthService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly session = signal<Session>(EMPTY);
  private loading?: Promise<Session>;
  private refreshing?: Promise<string | null>;
  private mePromise?: Promise<Me | null>;

  readonly me = signal<Me | null>(null);
  readonly loggedIn = computed(() => {
    const {accessToken, refreshToken} = this.session();
    return !!refreshToken || (!!accessToken && expiryOf(accessToken) > Date.now());
  });

  get accessToken(): string | null {
    return this.session().accessToken;
  }

  async ensureSession(): Promise<boolean> {
    if (!this.isBrowser) {
      return false;
    }
    this.loading ??= fetch(SESSION_URL, {credentials: 'same-origin', headers: SESSION_HEADERS})
      .then(r => r.ok ? r.json() as Promise<Session> : EMPTY)
      .catch(() => EMPTY);
    const session = await this.loading;
    if (session !== this.session()) {
      this.session.set(session);
    }
    return this.loggedIn();
  }

  loadMe(): Promise<Me | null> {
    this.mePromise ??= this.ensureSession()
      .then(async loggedIn => {
        if (!loggedIn) {
          return null;
        }
        const response = await this.authorizedFetch(`${API_URL}/${API_VERSION}/users/@me`);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return parseMe(await response.json());
      })
      .then(me => {
        this.me.set(me);
        return me;
      })
      .catch(() => {
        this.mePromise = undefined;
        return null;
      });
    return this.mePromise;
  }

  async refresh(): Promise<string | null> {
    const refreshToken = this.session().refreshToken;
    if (!refreshToken) {
      return null;
    }
    this.refreshing ??= fetch(`${API_URL}/${API_VERSION}/auth/token`, {
      method: 'POST',
      headers: {Accept: 'application/json'},
      body: new URLSearchParams({grant_type: 'refresh_token', refresh_token: refreshToken}),
    })
      .then(async r => {
        if (!r.ok) {
          if (r.status === 400 || r.status === 401) {
            await this.clear();
          }
          return null;
        }
        const tokens = await r.json();
        this.storeTokens(tokens);
        return this.session().accessToken;
      })
      .catch(() => null)
      .finally(() => this.refreshing = undefined);
    return this.refreshing;
  }

  loginUrl(returnPath: string): string {
    const target = new URL(returnPath, location.origin).toString();
    return `${AUTH_URL}/?${RETURN_PARAM}=${encodeURIComponent(target)}`;
  }

  redirectToLogin(returnPath: string): void {
    location.assign(this.loginUrl(returnPath));
  }

  async logout(returnPath: string): Promise<void> {
    await this.clear();
    const target = new URL(returnPath, location.origin).toString();
    location.assign(`${AUTH_URL}/logout?${RETURN_PARAM}=${encodeURIComponent(target)}`);
  }

  storeTokens(tokens: unknown): void {
    const record = (tokens ?? {}) as Record<string, unknown>;
    const accessToken = record['accessToken'];
    const refreshToken = record['refreshToken'];
    if (typeof accessToken !== 'string' || typeof refreshToken !== 'string') {
      return;
    }
    const session = {accessToken, refreshToken};
    this.session.set(session);
    this.loading = Promise.resolve(session);
    fetch(SESSION_URL, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {...SESSION_HEADERS, 'Content-Type': 'application/json'},
      body: JSON.stringify(session),
    }).catch(() => undefined);
  }

  async clear(): Promise<void> {
    this.session.set(EMPTY);
    this.loading = Promise.resolve(EMPTY);
    this.mePromise = undefined;
    this.me.set(null);
    await fetch(SESSION_URL, {method: 'DELETE', credentials: 'same-origin', headers: SESSION_HEADERS})
      .catch(() => undefined);
  }

  private async authorizedFetch(url: string): Promise<Response> {
    const send = (token: string) => fetch(url, {
      headers: {Accept: 'application/json', Authorization: `Bearer ${token}`},
    });
    let token = this.accessToken;
    if (!token || expiryOf(token) <= Date.now()) {
      token = await this.refresh();
    }
    if (!token) {
      throw new Error('Not logged in');
    }
    let response = await send(token);
    if (response.status === 401 && this.session().refreshToken) {
      token = await this.refresh();
      if (token) {
        response = await send(token);
      }
    }
    return response;
  }
}

export function expiryOf(jwt: string): number {
  try {
    const payload = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).exp * 1000;
  } catch {
    return 0;
  }
}

function str(value: unknown): string | null {
  if (typeof value === 'string' && value) {
    return value;
  }
  if (value && typeof value === 'object' && typeof (value as Record<string, unknown>)['value'] === 'string') {
    return (value as Record<string, string>)['value'];
  }
  return null;
}

function parseMe(body: unknown): Me | null {
  const root = (body ?? {}) as Record<string, unknown>;
  const user = (root['user'] ?? root) as Record<string, unknown>;
  const id = str(user['id']) ?? str(user['_id']);
  const username = str(user['username']);
  if (!id || !username) {
    return null;
  }
  const avatar = str(user['avatarFile']) ?? str(user['avatar']);
  return {
    id,
    username,
    displayName: str(user['displayName']) ?? str(user['name']),
    avatarUrl: avatar
      ? (avatar.startsWith('http') ? avatar : `${API_URL}/${API_VERSION}/avatars/${encodeURIComponent(avatar)}`)
      : null,
  };
}
