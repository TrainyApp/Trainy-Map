import {ChangeDetectionStrategy, Component, inject} from '@angular/core';
import {MatButtonModule} from '@angular/material/button';
import {MatIconModule} from '@angular/material/icon';
import {MatMenuModule} from '@angular/material/menu';
import {MatSlideToggleModule} from '@angular/material/slide-toggle';
import {MatRadioModule} from '@angular/material/radio';
import {MatTooltipModule} from '@angular/material/tooltip';
import {PaletteId, SettingsService} from '../../services/settings.service';

@Component({
  selector: 'app-settings-menu',
  imports: [MatButtonModule, MatIconModule, MatMenuModule, MatSlideToggleModule, MatRadioModule, MatTooltipModule],
  template: `
    <button mat-icon-button [matMenuTriggerFor]="menu"
            aria-label="Settings" matTooltip="Settings">
      <mat-icon>settings</mat-icon>
    </button>
    <mat-menu #menu="matMenu" xPosition="before" class="settings-menu">
      <div class="panel" (click)="$event.stopPropagation()" (keydown)="$event.stopPropagation()">
        <div class="heading">Animation</div>
        <mat-slide-toggle [checked]="settings.animate()"
                          (change)="settings.update({animate: $event.checked})">
          Draw-on animation
        </mat-slide-toggle>
        <mat-slide-toggle [checked]="settings.coloredTrace()"
                          [disabled]="!settings.animate()"
                          (change)="settings.update({coloredTrace: $event.checked})">
          Trace in final colors
        </mat-slide-toggle>

        <div class="heading">Colors</div>
        <mat-radio-group [value]="settings.palette()" (change)="setPalette($event.value)">
          <mat-radio-button value="heat">Heat</mat-radio-button>
          <mat-radio-button value="red">Red heat</mat-radio-button>
          <mat-radio-button value="plain">Plain red (no heatmap)</mat-radio-button>
        </mat-radio-group>
      </div>
    </mat-menu>
  `,
  styles: `
    :host {
      display: block;
      flex: none;
      color: var(--mat-sys-on-surface-variant);
    }

    .panel {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 4px 16px 8px;
      min-width: 240px;
    }

    .heading {
      margin: 12px 0 4px;
      font: var(--mat-sys-label-small);
      text-transform: uppercase;
      letter-spacing: 0.12em;
      color: var(--mat-sys-on-surface-variant);

      &:first-child {
        margin-top: 4px;
      }
    }

    mat-slide-toggle {
      padding: 4px 0;
    }

    mat-radio-group {
      display: flex;
      flex-direction: column;
      margin-left: -10px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsMenuComponent {
  protected readonly settings = inject(SettingsService);

  protected setPalette(palette: PaletteId): void {
    this.settings.update({palette});
  }
}
