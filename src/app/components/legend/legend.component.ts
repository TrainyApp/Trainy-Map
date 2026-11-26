import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {legendTicks, RouteStats} from '../../services/geo';

@Component({
  selector: 'app-legend',
  imports: [DecimalPipe],
  templateUrl: './legend.component.html',
  styleUrl: './legend.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'class': 'plate',
    '[class.hidden]': '!visible()',
  },
})
export class LegendComponent {
  readonly visible = input(false);
  readonly title = input('');
  readonly stats = input<RouteStats>({trackKm: 0, riddenKm: 0, trips: 0});
  readonly maxCount = input(1);
  readonly ramp = input<string[]>([]);
  readonly plain = input(false);
  readonly hoverCount = input<number | null>(null);

  protected readonly gradient = computed(() => `linear-gradient(to right, ${this.ramp().join(', ')})`);
  protected readonly ticks = computed(() =>
    legendTicks(this.maxCount()).map(v => ({value: v, pos: this.position(v)})));
  protected readonly cursorPos = computed(() => {
    const c = this.hoverCount();
    return c == null ? null : this.position(c);
  });

  private position(count: number): number {
    const p = Math.log(count) / Math.log(this.maxCount()) * 100;
    return Math.min(100, Math.max(0, p));
  }
}
