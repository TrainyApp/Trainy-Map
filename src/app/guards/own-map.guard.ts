import {inject} from '@angular/core';
import {CanActivateFn, Router} from '@angular/router';
import {AuthService} from '../services/auth.service';

export const ownMapGuard: CanActivateFn = async route => {
  const router = inject(Router);
  if (router.navigated || route.paramMap.has('id') || route.queryParamMap.has('id')) {
    return true;
  }
  const me = await inject(AuthService).loadMe();
  return me
    ? router.createUrlTree([`@${me.username}`], {queryParams: route.queryParams})
    : true;
};
