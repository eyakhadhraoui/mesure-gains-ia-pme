import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Filters, Kind, Period, STATUS_LABELS, periodStart } from './api.service';

/** Barre de filtres commune : période, agent et (optionnellement) statut, sur une seule ligne. */
@Component({
  selector: 'app-filter-bar',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <div class="filters">
    <div class="seg" role="group" aria-label="Période">
      <button *ngFor="let p of periods" [class.on]="period === p.value" (click)="setPeriod(p.value)">{{ p.label }}</button>
    </div>
    <ng-container *ngIf="period === 'custom'">
      <input type="date" [(ngModel)]="dateFrom" (change)="emit()" aria-label="Du">
      <input type="date" [(ngModel)]="dateTo" (change)="emit()" aria-label="Au">
    </ng-container>
    <select [(ngModel)]="kind" (change)="emit()" aria-label="Agent">
      <option value="">Tous les agents</option>
      <option value="email">Email</option>
      <option value="document">Documents</option>
    </select>
    <select *ngIf="showStatus" [(ngModel)]="status" (change)="emit()" aria-label="Statut">
      <option value="all">Tous les statuts</option>
      <option *ngFor="let s of statuses" [value]="s[0]">{{ s[1] }}</option>
    </select>
    <ng-content></ng-content>
  </div>
  `,
  styles: [`
    .filters { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:16px; }
    .seg { display:inline-flex; border:1px solid var(--line); border-radius:6px; overflow:hidden; }
    .seg button { border:0; border-radius:0; border-right:1px solid var(--line); }
    .seg button:last-child { border-right:0; }
    .seg button.on { background:var(--accent); color:#fff; }
    select, input[type=date] { width:auto; font:inherit; border:1px solid var(--line); border-radius:6px; padding:6px 8px; background:var(--card); }
  `],
})
export class FilterBarComponent implements OnInit {
  @Input() showStatus = false;
  @Input() initialPeriod: Period = '30';
  @Output() changed = new EventEmitter<Filters>();

  periods: { value: Period; label: string }[] = [
    { value: '7', label: '7 j' }, { value: '30', label: '30 j' }, { value: '90', label: '90 j' },
    { value: 'all', label: 'Tout' }, { value: 'custom', label: 'Dates…' },
  ];
  statuses = Object.entries(STATUS_LABELS);

  period: Period = '30';
  dateFrom = '';
  dateTo = '';
  kind: Kind | '' = '';
  status = 'all';

  ngOnInit() { this.setPeriod(this.initialPeriod); }

  setPeriod(p: Period) {
    this.period = p;
    if (p !== 'custom') { this.dateFrom = periodStart(p); this.dateTo = ''; }
    this.emit();
  }

  emit() {
    this.changed.emit({
      kind: this.kind, date_from: this.dateFrom, date_to: this.dateTo,
      ...(this.showStatus ? { status: this.status } : {}),
    });
  }
}
