import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom, Observable} from 'rxjs';

export interface TrainyUser {
  _id: string;
  username: string;
  displayName?: string;
  name?: string;
}

const API = 'https://rbc.trainy.app';
const USER_ID_TTL = 24 * 60 * 60 * 1000;
const POLYLINE_CACHE = 'trainy-polylines-v1';

@Injectable({providedIn: 'root'})
export class TrainyService {
  private readonly http = inject(HttpClient);

  searchUsers(query: string): Observable<TrainyUser[]> {
    return this.http.get<TrainyUser[]>(`${API}/v4/users/search`, {params: {query}});
  }

  cacheUserId(username: string, userId: string): void {
    try {
      localStorage.setItem(`trainy-user:${username.toLowerCase()}`, JSON.stringify({id: userId, at: Date.now()}));
    } catch {}
  }

  async resolveUsername(username: string): Promise<string> {
    try {
      const cached = JSON.parse(localStorage.getItem(`trainy-user:${username.toLowerCase()}`) ?? 'null');
      if (cached && Date.now() - cached.at < USER_ID_TTL) return cached.id;
    } catch {}
    const users = await firstValueFrom(this.searchUsers(username));
    const match = users.find(u => u.username.toLowerCase() === username.toLowerCase()) ?? users[0];
    if (!match) throw new Error(`No user found for @${username}`);
    this.cacheUserId(username, match._id);
    return match._id;
  }

  async polylineUrl(id: string | null, requireQuality: string | null): Promise<string> {
    const url = new URL(
      id
        ? `${API}/v1/users/${encodeURIComponent(id.startsWith('@') ? await this.resolveUsername(id.slice(1)) : id)}/polyline`
        : `${API}/v1/feeds/polyline?freedType=global`,
    );
    if (requireQuality != null) url.searchParams.set('requireQuality', requireQuality);
    return url.toString();
  }

  fetchText(url: string): Promise<string> {
    return firstValueFrom(this.http.get(url, {responseType: 'text'}));
  }

  async readCache(url: string): Promise<string | null> {
    try {
      const cache = await caches.open(POLYLINE_CACHE);
      const hit = await cache.match(url);
      return hit ? await hit.text() : null;
    } catch {
      return null;
    }
  }

  async clearCache(): Promise<void> {
    try {
      await caches.delete(POLYLINE_CACHE);
    } catch {}
  }

  async writeCache(url: string, text: string): Promise<void> {
    try {
      const cache = await caches.open(POLYLINE_CACHE);
      await cache.put(url, new Response(text, {headers: {'Content-Type': 'application/json'}}));
    } catch {}
  }
}
