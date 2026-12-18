import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService, Filters, STATUS_LABELS, Task } from './api.service';
import { FilterBarComponent } from './filter-bar.component';

const PAGE = 50;
const FIELDS = ['document_type', 'supplier', 'document_number', 'date', 'total_ht', 'tva', 'total_ttc'];

/** Historique de toutes les tâches, avec filtres, détail (agent vs version finale) et export CSV. */
@Component({
  selector: 'app-history',
  standalone: true,
  imports: [CommonModule, FilterBarComponent],
  template: `
  <app-filter-bar [showStatus]="true" (changed)="apply($event)">
    <button class="right" (click)="api.exportCsv(filters)">Exporter en CSV</button>
  </app-filter-bar>

  <p class="muted" *ngIf="!tasks().length && !loading()">Aucune tâche pour ces filtres.</p>

  <section class="card" *ngFor="let t of tasks()">
    <div class="row" (click)="openId = openId === t.id ? null : t.id">
      <span class="badge">{{ t.kind }}</span>
      <span class="badge st" [attr.data-st]="t.status">{{ label(t.status) }}</span>
      <strong>{{ t.kind === 'email' ? t.agent_output?.email?.subject : t.agent_output?.filename }}</strong>
      <span class="muted right">
        <ng-container *ngIf="t.review_seconds != null">relu en {{ t.review_seconds | number:'1.0-0' }} s · </ng-container>
        {{ t.created_at | date:'dd/MM/yy HH:mm' }}
      </span>
    </div>

    <div *ngIf="openId === t.id" class="detail">
      <p class="muted">
        Catégorie : {{ t.category || '—' }} · traitement agent : {{ (t.processing_ms ?? 0) / 1000 | number:'1.1-1' }} s
        <ng-container *ngIf="t.reviewed_at"> · relu le {{ t.reviewed_at | date:'dd/MM/yy HH:mm' }}</ng-container>
      </p>

      <ng-container *ngIf="t.kind === 'email'">
        <pre class="original">{{ t.agent_output?.email?.body }}</pre>
        <div class="cmp">
          <div><label>Brouillon de l'agent</label><pre>{{ t.agent_output?.draft || '—' }}</pre></div>
          <div *ngIf="t.final_output"><label>Version finale</label>
            <pre [class.changed]="t.final_output.draft !== t.agent_output?.draft">{{ t.final_output.draft || '—' }}</pre></div>
        </div>
      </ng-container>

      <ng-container *ngIf="t.kind === 'document'">
        <p class="warn" *ngFor="let e of t.agent_output?.errors">⚠ {{ e }}</p>
        <table>
          <tr><th>Champ</th><th>Agent</th><th *ngIf="t.final_output">Final</th></tr>
          <tr *ngFor="let f of fields" [class.changed]="t.final_output && str(t.final_output.fields?.[f]) !== str(t.agent_output?.fields?.[f])">
            <td>{{ f }}</td><td>{{ t.agent_output?.fields?.[f] ?? '—' }}</td>
            <td *ngIf="t.final_output">{{ t.final_output.fields?.[f] ?? '—' }}</td>
          </tr>
        </table>
      </ng-container>
    </div>
  </section>

  <button *ngIf="hasMore()" (click)="more()" [disabled]="loading()">Charger plus</button>
  `,
  styles: [`
    .right { margin-left:auto; } .muted { color:var(--muted); font-size:13px; }
    .card { background:var(--card); border:1px solid var(--line); border-radius:8px; margin-bottom:8px; }
    .row { display:flex; gap:8px; align-items:center; padding:10px 16px; cursor:pointer; flex-wrap:wrap; }
    .badge { font-size:12px; padding:2px 8px; border-radius:10px; background:var(--bg); border:1px solid var(--line); }
    .st[data-st=valide] { color:var(--ok); } .st[data-st=corrige] { color:var(--warn); }
    .st[data-st=rejete], .st[data-st=echec] { color:var(--bad); }
    .detail { padding:0 16px 16px; display:flex; flex-direction:column; gap:8px; }
    pre { white-space:pre-wrap; background:var(--bg); padding:12px; border-radius:6px; margin:4px 0 0; font-family:inherit; }
    .cmp { display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:12px; }
    .changed { outline:2px solid var(--warn); }
    tr.changed { outline:none; background:#fff6e5; }
    label { font-size:13px; color:var(--muted); } .warn { color:var(--warn); margin:0; }
    table { width:100%; border-collapse:collapse; } td, th { text-align:left; padding:6px 10px; border-bottom:1px solid var(--line); }
  `],
})
export class HistoryComponent {
  api = inject(ApiService);
  tasks = signal<Task[]>([]);
  loading = signal(false);
  hasMore = signal(false);
  filters: Filters = {};
  openId: number | null = null;
  fields = FIELDS;

  label(s: string) { return STATUS_LABELS[s] ?? s; }
  str(v: unknown) { return String(v ?? ''); }

  apply(f: Filters) {
    this.filters = f;
    this.openId = null;
    this.fetch(0);
  }

  more() { this.fetch(this.tasks().length); }

  private fetch(offset: number) {
    this.loading.set(true);
    this.api.tasks(this.filters, PAGE, offset).subscribe({
      next: list => {
        this.tasks.set(offset ? [...this.tasks(), ...list] : list);
        this.hasMore.set(list.length === PAGE);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }
}
