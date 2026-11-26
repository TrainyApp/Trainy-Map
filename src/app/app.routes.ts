import {Routes, UrlMatchResult, UrlSegment} from '@angular/router';
import {MapPageComponent} from './routes/map/map-page.component';
import {ownMapGuard} from './guards/own-map.guard';

function profileMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments.length === 0) return {consumed: []};
  if (segments.length === 1) return {consumed: segments, posParams: {id: segments[0]}};
  return null;
}

export const routes: Routes = [
  {matcher: profileMatcher, component: MapPageComponent, canActivate: [ownMapGuard]},
  {path: '**', redirectTo: ''},
];
