import '@fontsource/limelight/400.css';
import '@fontsource/jost/400.css';
import '@fontsource/jost/500.css';
import '@fontsource/special-elite/400.css';
import './style.css';
import type { Persona } from '../game';
import { record, saveSettings, settings, type Quality } from '../engine/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Table {
  name: string;
  strangers: Persona[];
  chambers: 6 | 8;
  bullets: 1 | 2 | 3;
}

export interface Outcome {
  verdict: string;
  name: string;
  station: string;
  table: Table;
  turns: number;
  number: number;
}

const TABLE_KEY = 'last-stop.table';
const ALL: Persona[] = ['gambler', 'widow', 'kid'];

export class Interface {
  readonly hud = $('hud');
  onTable: (table: Table) => void = () => {};
  onSettings: () => void = () => {};
  onPaper: () => void = () => {};
  private sub = $('subtitle');
  private subTimer = 0;
  private stationTimer = 0;
  private ring = document.getElementById('ring')!;
  private promptBox = $('prompt');
  private lobby = $<HTMLFormElement>('lobby');

  constructor() {
    this.restoreTable();
    this.lobby.addEventListener('input', () => {
      this.showOdds();
      this.onTable(this.table());
      this.onPaper();
    });
    for (const button of document.querySelectorAll<HTMLElement>('[data-open]')) {
      button.addEventListener('click', () => {
        const back = button.closest('section')!;
        const panel = $(button.dataset.open!);
        back.hidden = true;
        panel.hidden = false;
        this.onPaper();
        const close = panel.querySelector<HTMLElement>('[data-close]');
        if (close) close.onclick = () => {
          panel.hidden = true;
          back.hidden = false;
          this.onPaper();
        };
      });
    }
    this.bindSettings();
  }

  private restoreTable() {
    let saved: Partial<Table> = {};
    try {
      saved = JSON.parse(localStorage.getItem(TABLE_KEY) ?? '{}');
    } catch {
      // Start from the defaults.
    }
    const set = (name: string, value: string) => {
      const input = this.lobby.querySelector<HTMLInputElement>(`[name=${name}][value="${value}"]`);
      if (input) input.checked = true;
    };
    this.lobby.querySelector<HTMLInputElement>('[name=name]')!.value = saved.name ?? 'Passenger';
    for (const who of saved.strangers?.length ? saved.strangers : ['gambler']) set('who', who);
    set('chambers', String(saved.chambers ?? 6));
    set('bullets', String(saved.bullets ?? 1));
    this.showOdds();
  }

  table(): Table {
    const form = new FormData(this.lobby);
    const picked = form.getAll('who') as Persona[];
    return {
      name: String(form.get('name')).trim() || 'Passenger',
      strangers: ALL.filter((p) => picked.includes(p)),
      chambers: Number(form.get('chambers')) as 6 | 8,
      bullets: Number(form.get('bullets')) as 1 | 2 | 3,
    };
  }

  private showOdds() {
    const { strangers, chambers, bullets } = this.table();
    const go = this.lobby.querySelector<HTMLButtonElement>('.main')!;
    go.disabled = strangers.length === 0;
    $('odds').textContent = strangers.length === 0 ? 'Someone has to sit across from you.' : `Every pull is ${bullets} in ${chambers}. It is spun fresh each turn.`;
  }

  private bindSettings() {
    const panel = $('settings');
    const input = (name: string) => panel.querySelector<HTMLInputElement>(`[name=${name}]`)!;
    input('volume').value = String(settings.volume);
    input('sensitivity').value = String(settings.sensitivity);
    input('subtitles').checked = settings.subtitles;
    input('calmLights').checked = settings.calmLights;
    panel.querySelector<HTMLInputElement>(`[name=quality][value=${settings.quality}]`)!.checked = true;
    panel.addEventListener('input', () => {
      settings.volume = Number(input('volume').value);
      settings.sensitivity = Number(input('sensitivity').value);
      settings.subtitles = input('subtitles').checked;
      settings.calmLights = input('calmLights').checked;
      settings.quality = panel.querySelector<HTMLInputElement>('[name=quality]:checked')!.value as Quality;
      saveSettings();
      this.onSettings();
    });
  }

  loading(k: number) {
    document.querySelector<HTMLElement>('#bar i')!.style.width = `${Math.round(k * 100)}%`;
  }

  fail(message: string) {
    $('loading-text').textContent = message;
  }

  ready(): Promise<void> {
    $('loading').classList.add('ready');
    const board = $('board');
    board.hidden = false;
    board.focus();
    return new Promise((resolve) => {
      board.onclick = () => {
        $('loading').hidden = true;
        resolve();
      };
    });
  }

  menu(): Promise<Table> {
    this.hud.hidden = true;
    this.touchVisible(false);
    $('end').hidden = true;
    $('menu').hidden = false;
    $('record').textContent = record.rides ? `${record.survived} of ${record.rides} rides survived. Longest: ${record.longest} turns.` : '';
    return new Promise((resolve) => {
      this.lobby.onsubmit = (event) => {
        event.preventDefault();
        const table = this.table();
        try {
          localStorage.setItem(TABLE_KEY, JSON.stringify(table));
        } catch {
          // Not remembered, still playable.
        }
        $('menu').hidden = true;
        resolve(table);
      };
    });
  }

  black(on: boolean, seconds: number) {
    const el = $('black');
    el.style.transition = seconds ? `opacity ${seconds}s linear` : 'none';
    el.style.opacity = on ? '1' : '0';
  }

  prompt(text: string | null, hold = false) {
    this.promptBox.classList.toggle('on', text !== null);
    if (text !== null) {
      $('prompt-text').textContent = text;
      this.promptBox.classList.toggle('hold', hold);
    }
    this.pull(0);
  }

  pull(k: number) {
    this.ring.style.strokeDasharray = `${k} 1`;
  }

  say(who: string, line: string, seconds: number) {
    if (!settings.subtitles) return;
    this.sub.querySelector('b')!.textContent = who;
    this.sub.querySelector('span')!.textContent = line;
    this.sub.classList.add('on');
    this.subTimer = seconds;
  }

  hush() {
    this.subTimer = 0;
    this.sub.classList.remove('on');
  }

  station(name: string, detail: string) {
    const el = $('station');
    el.querySelector('b')!.textContent = name;
    el.querySelector('span')!.textContent = detail;
    el.classList.add('on');
    this.stationTimer = 4.2;
  }

  tick(dt: number) {
    if (this.subTimer > 0 && (this.subTimer -= dt) <= 0) this.sub.classList.remove('on');
    if (this.stationTimer > 0 && (this.stationTimer -= dt) <= 0) $('station').classList.remove('on');
  }

  touchVisible(on: boolean) {
    if (matchMedia('(pointer: coarse)').matches) $('touch').hidden = !on;
  }

  paused(on: boolean) {
    $('pause').hidden = !on;
    if (!on) $('settings').hidden = true;
  }

  onPauseChoice(resume: () => void, leave: () => void) {
    $('resume').onclick = resume;
    $('leave').onclick = leave;
  }

  /** Shows the ticket. Resolves with what to do next. */
  end(outcome: Outcome, stampSound: () => void, again = true): Promise<'again' | 'change'> {
    this.hud.hidden = true;
    this.touchVisible(false);
    $('verdict').textContent = outcome.verdict;
    $('t-name').textContent = outcome.name;
    $('t-to').textContent = outcome.station;
    $('t-gun').textContent = `${outcome.table.bullets} in ${outcome.table.chambers}`;
    $('t-turns').textContent = String(outcome.turns);
    $('t-no').textContent = `No. ${String(outcome.number).padStart(4, '0')}`;
    const stamp = $('stamp');
    const after = $('after');
    stamp.classList.remove('hit');
    after.classList.remove('on');
    $('end').hidden = false;
    $('again').hidden = !again;
    $('change').textContent = again ? 'Change the table' : 'Leave the table';
    setTimeout(() => {
      stamp.classList.add('hit');
      stampSound();
    }, 1900);
    setTimeout(() => {
      after.classList.add('on');
      (again ? $('again') : $('change')).focus({ preventScroll: true });
    }, 2600);
    return new Promise((resolve) => {
      const done = (choice: 'again' | 'change') => () => {
        $('end').hidden = true;
        resolve(choice);
      };
      $('again').onclick = done('again');
      $('change').onclick = done('change');
    });
  }
}
