import {ChangeDetectionStrategy, Component, inject, signal} from '@angular/core';
import {Router} from '@angular/router';
import {MatButtonModule} from '@angular/material/button';
import {MatIconModule} from '@angular/material/icon';
import {MatMenuModule} from '@angular/material/menu';
import {MatTooltipModule} from '@angular/material/tooltip';
import {MatDividerModule} from '@angular/material/divider';
import {AuthService} from '../../services/auth.service';
import {TrainyService} from '../../services/trainy.service';

@Component({
  selector: 'app-account-menu',
  imports: [MatButtonModule, MatIconModule, MatMenuModule, MatTooltipModule, MatDividerModule],
  template: `
    @if (auth.me(); as me) {
      <button mat-icon-button [matMenuTriggerFor]="menu" aria-label="Account" [matTooltip]="'@' + me.username">
        @if (me.avatarUrl && !avatarFailed()) {
          <img class="avatar" [src]="me.avatarUrl" alt="" (error)="avatarFailed.set(true)"/>
        } @else {
          <span class="avatar initial">{{ me.username.charAt(0).toUpperCase() }}</span>
        }
      </button>
      <mat-menu #menu="matMenu" xPosition="before" class="settings-menu">
        <div class="who">
          <div class="name">{{ me.displayName || '@' + me.username }}</div>
          @if (me.displayName) {
            <div class="handle">&#64;{{ me.username }}</div>
          }
        </div>
        <mat-divider/>
        <button mat-menu-item (click)="openOwnMap(me.username)">
          <mat-icon>map</mat-icon>
          <span>My map</span>
        </button>
        <button mat-menu-item (click)="logout()">
          <mat-icon>logout</mat-icon>
          <span>Log out</span>
        </button>
      </mat-menu>
    } @else if (auth.loggedIn()) {
      <button mat-icon-button [matMenuTriggerFor]="fallback" aria-label="Account" matTooltip="Account">
        <mat-icon>account_circle</mat-icon>
      </button>
      <mat-menu #fallback="matMenu" xPosition="before" class="settings-menu">
        <button mat-menu-item (click)="logout()">
          <mat-icon>logout</mat-icon>
          <span>Log out</span>
        </button>
      </mat-menu>
    } @else {
      <button mat-icon-button aria-label="Log in" matTooltip="Log in" (click)="login()">
        <mat-icon>login</mat-icon>
      </button>
    }
  `,
  styles: `
    :host {
      display: block;
      flex: none;
      color: var(--mat-sys-on-surface-variant);
    }

    .avatar {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      object-fit: cover;
    }

    .initial {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-large);
    }

    .who {
      padding: 8px 16px 12px;
    }

    .name {
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface);
    }

    .handle {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountMenuComponent {
  protected readonly auth = inject(AuthService);
  private readonly trainy = inject(TrainyService);
  private readonly router = inject(Router);
  protected readonly avatarFailed = signal(false);

  constructor() {
    void this.auth.loadMe();
  }

  protected login(): void {
    this.auth.redirectToLogin(this.router.url);
  }

  protected openOwnMap(username: string): void {
    void this.router.navigate([`@${username}`], {queryParamsHandling: 'preserve'});
  }

  protected async logout(): Promise<void> {
    await this.trainy.clearCache();
    await this.auth.logout('/');
  }
}
