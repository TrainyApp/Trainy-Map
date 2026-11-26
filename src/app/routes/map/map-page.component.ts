import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router} from '@angular/router';
import {HttpErrorResponse} from '@angular/common/http';
import {MatSnackBar, MatSnackBarRef, TextOnlySnackBar} from '@angular/material/snack-bar';
import {map} from 'rxjs';
import maplibregl, {ExpressionSpecification, GeoJSONSource, MapLayerMouseEvent} from 'maplibre-gl';
import type {GeoJSON} from 'geojson';

import {countSegments, extractLines, geojsonBounds, RouteStats} from '../../services/geo';
import {PLAIN_COLOR, SettingsService} from '../../services/settings.service';
import {TrainyService} from '../../services/trainy.service';
import {LegendComponent} from '../../components/legend/legend.component';
import {ToolbarComponent} from '../../components/toolbar/toolbar.component';

const ORM_ATTRIBUTION = '&copy; <a href="https://www.openrailwaymap.org/">OpenRailwayMap</a>';
const HIT_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 3, 20, 10, 14, 16, 10];

function hexToRgba(hex: string, a: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function tracerGradient(color: string, p: number): ExpressionSpecification {
  const tip = Math.min(Math.max(p, 0.0001), 1);
  const head = 0.04 * (1 - tip);
  if (head < 0.001) return ['step', ['line-progress'], color, 1, color];
  return ['interpolate', ['linear'], ['line-progress'], Math.max(tip - head, 0), color, tip, hexToRgba(color, 0)];
}

function errorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) return `${err.status} ${err.statusText}`;
  return err instanceof Error ? err.message : String(err);
}

@Component({
  selector: 'app-map-page',
  imports: [LegendComponent, ToolbarComponent],
  templateUrl: './map-page.component.html',
  styleUrl: './map-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MapPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly trainy = inject(TrainyService);
  private readonly snackBar = inject(MatSnackBar);
  protected readonly settings = inject(SettingsService);

  private readonly container = viewChild.required<ElementRef<HTMLElement>>('map');

  protected readonly profileId = toSignal(
    this.route.paramMap.pipe(map(p => p.get('id') ?? this.route.snapshot.queryParamMap.get('id'))),
    {initialValue: null},
  );
  private readonly requireQuality = this.route.snapshot.queryParamMap.get('requireQuality');
  protected readonly hideSearch = this.route.snapshot.queryParamMap.has('hideSearch');

  protected readonly loading = signal(true);
  protected readonly legendVisible = signal(false);
  protected readonly stats = signal<RouteStats>({trackKm: 0, riddenKm: 0, trips: 0});
  protected readonly maxCount = signal(0);
  protected readonly hoverCount = signal<number | null>(null);
  protected readonly legendTitle = computed(() => {
    const id = this.profileId();
    return id ? (id.startsWith('@') ? id : 'Trainy Map') : 'Global feed';
  });

  private map?: maplibregl.Map;
  private readonly mapReady = signal(false);
  private loadSeq = 0;
  private animToken = 0;
  private notice?: MatSnackBarRef<TextOnlySnackBar>;
  private clearRouteHover = () => {};

  constructor() {
    afterNextRender(() => this.initMap());
    inject(DestroyRef).onDestroy(() => {
      this.animToken++;
      this.notice?.dismiss();
      this.map?.remove();
    });

    effect(() => {
      if (!this.mapReady()) return;
      const id = this.profileId();
      untracked(() => {
        this.clearRoute();
        void this.loadRoute(id);
      });
    });

    effect(() => {
      this.settings.palette();
      untracked(() => {
        if (this.map?.getLayer('route') && this.maxCount()) {
          this.map.setPaintProperty('route', 'line-color', this.rampColorExpr());
          this.map.setPaintProperty('route', 'line-width', this.widthExpr());
        }
      });
    });
  }

  protected selectProfile(profile: string | null): void {
    if (profile === this.profileId()) return;
    void this.router.navigate(profile ? [profile] : ['/'], {queryParamsHandling: 'preserve'});
  }

  private initMap(): void {
    const m = new maplibregl.Map({
      container: this.container().nativeElement,
      style: 'https://tiles.openfreemap.org/styles/dark',
      attributionControl: {compact: true},
      center: [0, 20],
      zoom: 2,
      maxZoom: 19,
    });
    this.map = m;
    m.on('load', () => {
      m.addSource('orm', {
        type: 'raster',
        tiles: ['https://tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: ORM_ATTRIBUTION,
      });
      m.addLayer({id: 'orm', type: 'raster', source: 'orm', paint: {'raster-opacity': 0.05}});
      this.container().nativeElement.querySelector('.maplibregl-compact-show')
        ?.classList.remove('maplibregl-compact-show');
      this.bindRouteHover(m);
      this.mapReady.set(true);
    });
  }

  private showNotice(text: string, retry = false): void {
    this.notice = this.snackBar.open(text, retry ? 'Retry' : undefined, {duration: retry ? undefined : 4000});
    if (retry) {
      this.notice.onAction().subscribe(() => {
        this.clearRoute();
        void this.loadRoute(this.profileId());
      });
    }
  }

  private async loadRoute(id: string | null): Promise<void> {
    const seq = ++this.loadSeq;
    this.notice?.dismiss();
    this.loading.set(true);
    try {
      const url = await this.trainy.polylineUrl(id, this.requireQuality);
      if (seq !== this.loadSeq) return;
      const cachedText = await this.trainy.readCache(url);
      if (seq !== this.loadSeq) return;
      let rendered = false;
      if (cachedText) {
        try {
          this.renderRoute(JSON.parse(cachedText), true, id);
          rendered = true;
          this.loading.set(false);
        } catch {}
      }
      try {
        const text = await this.trainy.fetchText(url);
        if (seq !== this.loadSeq) return;
        if (text !== cachedText) {
          this.renderRoute(JSON.parse(text), !rendered, id);
          void this.trainy.writeCache(url, text);
        }
        this.loading.set(false);
      } catch (err) {
        if (!rendered) throw err;
        if (seq !== this.loadSeq) return;
        this.showNotice('Offline: showing saved tracks');
      }
    } catch (err) {
      if (seq !== this.loadSeq) return;
      this.loading.set(false);
      this.showNotice(`Failed to load tracks: ${errorMessage(err)}`, true);
    }
  }

  private rampColorExpr(): ExpressionSpecification | string {
    const ramp = this.settings.ramp();
    const maxCount = this.maxCount();
    if (this.settings.isPlain()) return PLAIN_COLOR;
    if (maxCount <= 1) return ramp[0];
    const lnMax = Math.log(maxCount);
    return ['interpolate', ['linear'], ['ln', ['get', 'count']],
      ...ramp.flatMap((c, i) => [i / (ramp.length - 1) * lnMax, c])] as ExpressionSpecification;
  }

  private widthExpr(): ExpressionSpecification {
    const zoomScaled = (w: number | ExpressionSpecification): ExpressionSpecification => [
      'interpolate', ['linear'], ['zoom'],
      4, typeof w === 'number' ? w * 0.6 : ['*', w, 0.6],
      9, w,
      14, typeof w === 'number' ? w * 1.6 : ['*', w, 1.6],
    ];
    const maxCount = this.maxCount();
    if (this.settings.isPlain() || maxCount <= 1) return zoomScaled(2.5);
    return zoomScaled(['interpolate', ['linear'], ['ln', ['get', 'count']], 0, 2, Math.log(maxCount), 5]);
  }

  private classIndex(count: number): number {
    const maxCount = this.maxCount();
    if (maxCount <= 1) return 0;
    const t = Math.log(Math.min(Math.max(count, 1), maxCount)) / Math.log(maxCount);
    return Math.round(t * (this.settings.ramp().length - 1));
  }

  private renderRoute(geojson: GeoJSON, fit: boolean, id: string | null): void {
    const m = this.map!;
    this.clearRouteHover();
    const segmented = countSegments(geojson);
    this.maxCount.set(segmented.maxCount);
    this.stats.set(segmented.stats);

    const source = m.getSource<GeoJSONSource>('route');
    if (source) {
      source.setData(segmented.geojson);
      m.setPaintProperty('route', 'line-color', this.rampColorExpr());
      m.setPaintProperty('route', 'line-width', this.widthExpr());
    } else {
      m.addSource('route', {type: 'geojson', data: segmented.geojson, lineMetrics: true});
      m.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: {'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'count']},
        paint: {'line-color': this.rampColorExpr(), 'line-width': this.widthExpr()},
      });
      m.addLayer({
        id: 'route-hit',
        type: 'line',
        source: 'route',
        layout: {'line-cap': 'round', 'line-join': 'round'},
        paint: {'line-color': '#ffffff', 'line-opacity': 0, 'line-width': HIT_WIDTH},
      });
      if (id) this.startDrawAnimation(geojson);
    }
    this.legendVisible.set(true);

    if (fit) {
      const bounds = geojsonBounds(geojson);
      if (bounds) m.fitBounds(bounds, {padding: 20, animate: true});
    }
  }

  private clearRoute(): void {
    const m = this.map!;
    this.clearRouteHover();
    this.animToken++;
    const tracers = m.getStyle().layers.map(l => l.id).filter(id => id.startsWith('route-tracer'));
    for (const layer of [...tracers, 'route-hit', 'route']) {
      if (m.getLayer(layer)) m.removeLayer(layer);
    }
    for (const source of ['trips', 'route']) {
      if (m.getSource(source)) m.removeSource(source);
    }
    this.legendVisible.set(false);
  }

  private bindRouteHover(m: maplibregl.Map): void {
    const popup = new maplibregl.Popup({closeButton: false, closeOnClick: false, className: 'count-popup'});
    let hovered: { lngLat: maplibregl.LngLat; count: number; trip: string | null | undefined } | null = null;

    const updatePopup = (shiftKey: boolean) => {
      if (!hovered) return;
      const {count, trip} = hovered;
      popup.setLngLat(hovered.lngLat)
        .setText(shiftKey ? `${count}× · Trip ID: ${trip ?? 'unavailable'}` : `${count}×`)
        .addTo(m);
    };

    m.on('mousemove', 'route-hit', (e: MapLayerMouseEvent) => {
      m.getCanvas().style.cursor = 'crosshair';
      const features = e.features ?? [];
      const count = features.reduce((max, f) => Math.max(max, f.properties['count']), 0);
      const trip = features.find(f => f.properties['trip'] != null)?.properties['trip'];
      hovered = {lngLat: e.lngLat, count, trip};
      updatePopup(e.originalEvent.shiftKey);
      this.hoverCount.set(this.maxCount() > 1 ? count : null);
    });

    this.clearRouteHover = () => {
      hovered = null;
      m.getCanvas().style.cursor = '';
      popup.remove();
      this.hoverCount.set(null);
    };
    m.on('mouseleave', 'route-hit', () => this.clearRouteHover());

    const onBlur = () => this.clearRouteHover();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Shift') updatePopup(e.shiftKey);
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    m.once('remove', () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    });
  }

  private startDrawAnimation(tripsGeojson: GeoJSON, duration = 1600): void {
    if (!this.settings.animate()) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const m = this.map!;
    const token = ++this.animToken;
    const colored = this.settings.coloredTrace();
    const plain = this.settings.isPlain();
    const ramp = this.settings.ramp();

    const showRoute = () => {
      try {
        m.setPaintProperty('route', 'line-opacity', 1);
      } catch {}
    };
    const tracerColor = (k: number) => !colored ? '#ffffff' : plain ? PLAIN_COLOR : ramp[k];

    let classes: number[] = [];
    try {
      const lines = extractLines(tripsGeojson);
      const classed: GeoJSON = {
        type: 'FeatureCollection',
        features: lines.map(l => ({
          type: 'Feature',
          properties: {cls: colored && !plain ? this.classIndex(l.count) : 0},
          geometry: {type: 'LineString', coordinates: l.coords},
        })),
      };
      classes = [...new Set(classed.features.map(f => f.properties!['cls'] as number))].sort((a, b) => a - b);
      m.setPaintProperty('route', 'line-opacity-transition', {duration: 0});
      m.setPaintProperty('route', 'line-opacity', 0);
      m.addSource('trips', {type: 'geojson', data: classed, lineMetrics: true});
      for (const k of classes) {
        m.addLayer({
          id: `route-tracer-${k}`,
          type: 'line',
          source: 'trips',
          filter: ['==', ['get', 'cls'], k],
          layout: {'line-cap': 'round', 'line-join': 'round'},
          paint: {
            'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.5, 9, 2.5, 14, 4],
            'line-opacity': 0.9,
            'line-gradient': tracerGradient(tracerColor(k), 0),
          },
        });
      }
    } catch {
      showRoute();
      return;
    }

    let started = false;
    const run = () => {
      if (started || token !== this.animToken) return;
      started = true;
      let start: number | null = null;
      const ease = (t: number) => 1 - (1 - t) ** 3;
      const frame = (now: number) => {
        if (token !== this.animToken) return;
        start ??= now;
        const t = Math.min((now - start) / duration, 1);
        try {
          for (const k of classes) {
            m.setPaintProperty(`route-tracer-${k}`, 'line-gradient', tracerGradient(tracerColor(k), ease(t)));
          }
        } catch {
          showRoute();
          return;
        }
        if (t < 1) {
          requestAnimationFrame(frame);
          return;
        }
        setTimeout(() => {
          if (token !== this.animToken) return;
          m.setPaintProperty('route', 'line-opacity-transition', {duration: 500});
          showRoute();
          for (const k of classes) {
            m.setPaintProperty(`route-tracer-${k}`, 'line-opacity-transition', {duration: 500});
            m.setPaintProperty(`route-tracer-${k}`, 'line-opacity', 0);
          }
          setTimeout(() => {
            if (token !== this.animToken) return;
            for (const k of classes) {
              if (m.getLayer(`route-tracer-${k}`)) m.removeLayer(`route-tracer-${k}`);
            }
            if (m.getSource('trips')) m.removeSource('trips');
          }, 600);
        }, 250);
      };
      requestAnimationFrame(frame);
    };
    m.once('idle', run);
    setTimeout(run, 4000);
  }
}
