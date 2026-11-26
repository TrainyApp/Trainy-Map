import {ChangeDetectionStrategy, Component, effect, ElementRef, inject, input, output, viewChild} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {FormControl, ReactiveFormsModule} from '@angular/forms';
import {HttpErrorResponse} from '@angular/common/http';
import {MatAutocompleteModule, MatAutocompleteSelectedEvent, MatAutocompleteTrigger} from '@angular/material/autocomplete';
import {MatIconModule} from '@angular/material/icon';
import {MatButtonModule} from '@angular/material/button';
import {MatProgressBarModule} from '@angular/material/progress-bar';
import {MatTooltipModule} from '@angular/material/tooltip';
import {SettingsMenuComponent} from '../settings-menu/settings-menu.component';
import {AccountMenuComponent} from '../account-menu/account-menu.component';
import {catchError, map, of, startWith, Subject, switchMap, timer} from 'rxjs';
import {TrainyService, TrainyUser} from '../../services/trainy.service';

interface SearchOption {
  label: string;
  sub: string;
  profile: string | null;
  user?: TrainyUser;
}

interface SearchState {
  options: SearchOption[];
  note: string | null;
}

const GLOBAL: SearchState = {options: [{label: 'Global feed', sub: 'everyone', profile: null}], note: null};

@Component({
  selector: 'app-toolbar',
  imports: [
    ReactiveFormsModule, MatAutocompleteModule, MatIconModule, MatButtonModule,
    MatProgressBarModule, MatTooltipModule, SettingsMenuComponent, AccountMenuComponent,
  ],
  templateUrl: './toolbar.component.html',
  styleUrl: './toolbar.component.scss',
  host: {'class': 'plate', '[class.compact]': '!showSearch()'},
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolbarComponent {
  private readonly trainy = inject(TrainyService);

  readonly profile = input<string | null>(null);
  readonly showSearch = input(true);
  readonly loading = input(false);
  readonly profileSelected = output<string | null>();

  private readonly trigger = viewChild(MatAutocompleteTrigger);
  private readonly inputEl = viewChild<ElementRef<HTMLInputElement>>('field');

  protected readonly control = new FormControl<string | SearchOption>('', {nonNullable: true});
  private readonly query$ = new Subject<string>();

  protected readonly state = toSignal(this.query$.pipe(
    map(v => v.trim().replace(/^@/, '')),
    switchMap(query => {
      if (!query) return of(GLOBAL);
      return timer(220).pipe(
        switchMap(() => this.trainy.searchUsers(query)),
        map((users): SearchState => users.length
          ? {
            note: null,
            options: users.slice(0, 8).map(u => ({
              label: `@${u.username}`,
              sub: u.displayName || u.name || '',
              profile: `@${u.username}`,
              user: u,
            })),
          }
          : {options: [], note: `No profile for “${query}”`}),
        catchError((err: unknown) => of<SearchState>({
          options: [],
          note: err instanceof HttpErrorResponse ? `User search: ${err.status} ${err.statusText}` : String(err),
        })),
        startWith<SearchState | null>(null),
      );
    }),
  ), {initialValue: GLOBAL});

  protected readonly displayWith = (v: string | SearchOption | null) =>
    typeof v === 'string' ? v : v?.profile ?? '';

  constructor() {
    effect(() => this.syncInput(this.profile()));
  }

  protected refresh(): void {
    const v = this.control.value;
    this.query$.next(typeof v === 'string' ? v : v.profile ?? '');
  }

  protected selected(event: MatAutocompleteSelectedEvent): void {
    const option = event.option.value as SearchOption;
    if (option.user) this.trainy.cacheUserId(option.user.username, option.user._id);
    this.done(option.profile);
  }

  protected enter(): void {
    const trigger = this.trigger();
    if (trigger?.panelOpen && trigger.activeOption) return;
    const v = this.control.value;
    const query = (typeof v === 'string' ? v : v.profile ?? '').trim().replace(/^@/, '');
    this.done(query ? `@${query}` : null);
  }

  protected escape(): void {
    this.trigger()?.closePanel();
    this.inputEl()?.nativeElement.blur();
    this.syncInput(this.profile());
  }

  protected done(profile: string | null): void {
    this.trigger()?.closePanel();
    this.inputEl()?.nativeElement.blur();
    this.profileSelected.emit(profile);
    this.syncInput(profile);
  }

  private syncInput(profile: string | null): void {
    this.control.setValue(profile?.startsWith('@') ? profile : '', {emitEvent: false});
  }
}
