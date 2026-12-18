import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService, DailyPoint, Filters, Metrics, STATUS_LABELS } from './api.service';
import { FilterBarComponent } from './filter-bar.component';

const CHART_H = 160;

/** Indicateurs : filtres période / agent, tuiles globales, détail par agent et activité par jour. */
@Component({
  selector: 'app-kpi',
  standalone: true,
  imports: [CommonModule, FilterBarComponent],
  template: `
  <app-filter-bar (changed)="load($event)">
    <button class="right" (click)="api.exportCsv(filters)">Exporter en CSV</button>
  </app-filter-bar>

  <ng-container *ngIf="metrics() as m">
    <div class="kpis">
      <div class="kpi"><span>Tâches traitées</span><b>{{ m.tasks_total }}</b></div>
      <div class="kpi"><span>Taux d'automatisation</span><b>{{ m.automation_rate ?? 0 | percent:'1.0-0' }}</b></div>
      <div class="kpi"><span>Taux d'erreur</span><b>{{ m.error_rate ?? 0 | percent:'1.0-0' }}</b></div>
      <div class="kpi"><span>Temps gagné</span><b>{{ m.time_saved_hours | number:'1.1-1' }} h</b></div>
      <div class="kpi"><span>Coût IA</span><b>{{ m.llm_cost_eur | number:'1.2-2' }} €</b></div>
      <div class="kpi"><span>Gain net</span><b>{{ m.net_gain_eur | number:'1.0-0' }} €</b></div>
    </div>

    <h2>Par agent</h2>
    <table>
      <tr><th>Indicateur</th><th *ngFor="let k of kinds(m)">{{ k === 'email' ? 'Email' : 'Documents' }}</th></tr>
      <tr><td>Tâches</td><td *ngFor="let k of kinds(m)">{{ m.by_kind[k]!.tasks_total }}</td></tr>
      <tr><td>Automatisation</td><td *ngFor="let k of kinds(m)">{{ pct(m.by_kind[k]!.automation_rate) }}</td></tr>
      <tr><td>Erreurs (corrigé + rejeté)</td><td *ngFor="let k of kinds(m)">{{ pct(m.by_kind[k]!.error_rate) }}</td></tr>
      <tr><td>Relecture moyenne</td><td *ngFor="let k of kinds(m)">{{ m.by_kind[k]!.avg_review_seconds != null ? (m.by_kind[k]!.avg_review_seconds | number:'1.0-0') + ' s' : '—' }}</td></tr>
      <tr><td>Traitement agent moyen</td><td *ngFor="let k of kinds(m)">{{ m.by_kind[k]!.avg_processing_ms != null ? ((m.by_kind[k]!.avg_processing_ms! / 1000) | number:'1.1-1') + ' s' : '—' }}</td></tr>
      <tr><td>Temps gagné</td><td *ngFor="let k of kinds(m)">{{ m.by_kind[k]!.time_saved_hours | number:'1.1-1' }} h</td></tr>
      <tr><td>Coût IA</td><td *ngFor="let k of kinds(m)">{{ m.by_kind[k]!.llm_cost_eur | number:'1.2-4' }} €</td></tr>
      <tr><td>Coût par tâche</td><td *ngFor="let k of kinds(m)">{{ m.by_kind[k]!.cost_per_task_eur != null ? (m.by_kind[k]!.cost_per_task_eur | number:'1.4-4') + ' €' : '—' }}</td></tr>
      <tr><td>Gain net</td><td *ngFor="let k of kinds(m)">{{ m.by_kind[k]!.net_gain_eur | number:'1.0-0' }} €</td></tr>
    </table>

    <h2>Tâches par jour</h2>
    <p class="muted" *ngIf="!m.daily.length">Aucune activité sur la période.</p>
    <div class="chart" *ngIf="m.daily.length">
      <svg [attr.width]="width(m.daily)" [attr.height]="chartH + 24" role="img" aria-label="Nombre de tâches par jour">
        <line x1="0" [attr.x2]="width(m.daily)" [attr.y1]="chartH" [attr.y2]="chartH" class="axis" />
        <g *ngFor="let d of m.daily; let i = index" (mouseenter)="hover.set(d)" (mouseleave)="hover.set(null)">
          <rect class="hit" [attr.x]="i * step" y="0" [attr.width]="step" [attr.height]="chartH + 24" />
          <path class="bar" [class.dim]="hover() && hover() !== d" [attr.d]="barPath(i, d.tasks, max(m.daily))" />
          <text *ngIf="showLabel(i, m.daily.length)" [attr.x]="i * step + step / 2" [attr.y]="chartH + 16" class="tick">{{ d.date | date:'dd/MM' }}</text>
        </g>
      </svg>
      <div class="tip" *ngIf="hover() as h">
        <b>{{ h.date | date:'dd/MM/yy' }}</b> · {{ h.tasks }} tâche(s) · {{ h.time_saved_hours | number:'1.1-1' }} h gagnées
        · coût {{ h.llm_cost_eur | number:'1.2-4' }} € · gain net {{ h.net_gain_eur | number:'1.0-0' }} €
      </div>
      <p class="muted" *ngIf="!hover()">Survolez une barre pour le détail du jour. Valeur max : {{ max(m.daily) }} tâche(s).</p>
    </div>

    <details>
      <summary>Tableau par jour</summary>
      <table>
        <tr><th>Jour</th><th>Tâches</th><th>Temps gagné</th><th>Coût IA</th><th>Gain net</th></tr>
        <tr *ngFor="let d of m.daily"><td>{{ d.date | date:'dd/MM/yy' }}</td><td>{{ d.tasks }}</td>
          <td>{{ d.time_saved_hours | number:'1.1-1' }} h</td><td>{{ d.llm_cost_eur | number:'1.2-4' }} €</td>
          <td>{{ d.net_gain_eur | number:'1.0-0' }} €</td></tr>
      </table>
    </details>

    <h2>Par statut</h2>
    <table>
      <tr><th>Statut</th><th>Nombre</th></tr>
      <tr *ngFor="let s of m.by_status | keyvalue"><td>{{ label(s.key) }}</td><td>{{ s.value }}</td></tr>
    </table>
  </ng-container>
  `,
  styles: [`
    .right { margin-left:auto; } .muted { color:var(--muted); font-size:13px; }
    h2 { font-size:15px; margin:24px 0 8px; }
    .kpis { display:grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap:12px; }
    .kpi { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:16px; display:flex; flex-direction:column; gap:6px; }
    .kpi span { color:var(--muted); font-size:13px; } .kpi b { font-size:24px; }
    table { width:100%; border-collapse:collapse; background:var(--card); } td, th { text-align:left; padding:8px 12px; border-bottom:1px solid var(--line); }
    .chart { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:12px; overflow-x:auto; }
    svg { display:block; }
    .axis { stroke:var(--line); stroke-width:1; }
    .bar { fill:var(--accent); transition:opacity .1s; } .bar.dim { opacity:.35; }
    .hit { fill:transparent; }
    .tick { fill:var(--muted); font-size:11px; text-anchor:middle; }
    .tip { font-size:13px; margin-top:8px; }
    details { margin-top:8px; } summary { cursor:pointer; color:var(--muted); font-size:13px; margin-bottom:8px; }
  `],
})
export class KpiComponent {
  api = inject(ApiService);
  metrics = signal<Metrics | null>(null);
  hover = signal<DailyPoint | null>(null);
  filters: Filters = {};
  chartH = CHART_H;
  step = 28;

  load(f: Filters) {
    this.filters = f;
    this.hover.set(null);
    this.api.metrics(f).subscribe(m => this.metrics.set(m));
  }

  kinds(m: Metrics) { return (['email', 'document'] as const).filter(k => m.by_kind[k]); }
  label(s: string) { return STATUS_LABELS[s] ?? s; }
  pct(v: number | null) { return v == null ? '—' : `${Math.round(v * 100)} %`; }
  max(d: DailyPoint[]) { return Math.max(1, ...d.map(x => x.tasks)); }
  width(d: DailyPoint[]) { return Math.max(d.length * this.step, 280); }
  showLabel(i: number, n: number) { return n <= 14 || i % Math.ceil(n / 14) === 0; }

  /** Barre fine posée sur l'axe, coins supérieurs arrondis (4 px), 2 px d'espace de chaque côté. */
  barPath(i: number, value: number, max: number) {
    const w = this.step - 8, x = i * this.step + 4;
    const h = Math.max(value ? 2 : 0, (value / max) * (this.chartH - 8));
    const r = Math.min(4, h, w / 2), y = this.chartH - h;
    return `M${x},${this.chartH} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${this.chartH} Z`;
  }
}
