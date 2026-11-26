import {computed, effect, Injectable, signal} from '@angular/core';

export type PaletteId = 'heat' | 'red' | 'plain';

export interface Settings {
  animate: boolean;
  coloredTrace: boolean;
  palette: PaletteId;
}

export const PALETTES: Record<Exclude<PaletteId, 'plain'>, string[]> = {
  heat: ['#423c81', '#33628d', '#25858d', '#26a584', '#53c468', '#a5da35', '#fde725', '#ff9d2e', '#e6332a'],
  red: ['#7c2a23', '#9c362c', '#bc4338', '#d95548', '#f06f5f', '#f89282', '#ffb3a6'],
};

export const PLAIN_COLOR = '#e6332a';

const SETTINGS_KEY = 'trainy-settings';
const DEFAULTS: Settings = {animate: true, coloredTrace: false, palette: 'heat'};

function loadSettings(): Settings {
  let settings = {...DEFAULTS};
  try {
    settings = {...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null')};
  } catch {}
  if (!(settings.palette in PALETTES) && settings.palette !== 'plain') settings.palette = 'heat';
  return settings;
}

@Injectable({providedIn: 'root'})
export class SettingsService {
  readonly settings = signal<Settings>(loadSettings());

  readonly animate = computed(() => this.settings().animate);
  readonly coloredTrace = computed(() => this.settings().coloredTrace);
  readonly palette = computed(() => this.settings().palette);
  readonly isPlain = computed(() => this.palette() === 'plain');
  readonly ramp = computed(() => {
    const p = this.palette();
    return p === 'plain' ? PALETTES.heat : PALETTES[p];
  });

  constructor() {
    effect(() => {
      const value = this.settings();
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
      } catch {}
    });
  }

  update(patch: Partial<Settings>): void {
    this.settings.update(s => ({...s, ...patch}));
  }
}
