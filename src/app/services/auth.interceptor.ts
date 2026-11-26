import {HttpErrorResponse, HttpInterceptorFn, HttpRequest} from '@angular/common/http';
import {inject} from '@angular/core';
import {catchError, from, switchMap, throwError} from 'rxjs';
import {API_URL, AuthService, expiryOf} from './auth.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(API_URL)) {
    return next(req);
  }
  const auth = inject(AuthService);
  const withToken = (token: string | null): HttpRequest<unknown> =>
    token ? req.clone({setHeaders: {Authorization: `Bearer ${token}`}}) : req;

  return from(auth.ensureSession().then(() => {
    const token = auth.accessToken;
    return token && expiryOf(token) <= Date.now() ? auth.refresh() : token;
  })).pipe(
    switchMap(token => next(withToken(token)).pipe(
      catchError((err: unknown) => {
        if (!(err instanceof HttpErrorResponse) || err.status !== 401 || !auth.loggedIn()) {
          return throwError(() => err);
        }
        return from(auth.refresh()).pipe(
          switchMap(fresh => fresh ? next(withToken(fresh)) : throwError(() => err)),
        );
      }),
    )),
  );
};
