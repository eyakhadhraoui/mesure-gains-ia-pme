import { Component, EventEmitter, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from './api.service';

/** Soumission manuelle d'un email ou d'un document aux agents (démo, sans passer par n8n). */
@Component({
  selector: 'app-submit',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <div class="seg" role="group" aria-label="Agent">
    <button [class.on]="mode === 'email'" (click)="mode = 'email'; result.set(null)">Email</button>
    <button [class.on]="mode === 'document'" (click)="mode = 'document'; result.set(null)">Document</button>
  </div>

  <form class="card" *ngIf="mode === 'email'" (ngSubmit)="sendEmail()">
    <label>Expéditeur<input name="sender" [(ngModel)]="email.sender" placeholder="client@exemple.fr"></label>
    <label>Objet<input name="subject" [(ngModel)]="email.subject"></label>
    <label>Message<textarea name="body" rows="8" [(ngModel)]="email.body" required></textarea></label>
    <div class="actions">
      <button class="primary" type="submit" [disabled]="busy() || !email.body.trim()">Envoyer à l'agent Email</button>
      <span class="muted" *ngIf="busy()">Traitement en cours…</span>
    </div>
  </form>

  <form class="card" *ngIf="mode === 'document'" (ngSubmit)="sendDocument()">
    <label>Fichier PDF (ou image scannée)
      <input type="file" accept=".pdf,image/*" (change)="pickFile($event)">
    </label>
    <p class="muted">… ou collez le texte du document :</p>
    <label>Nom du fichier<input name="filename" [(ngModel)]="docName"></label>
    <label>Texte<textarea name="text" rows="8" [(ngModel)]="docText" [disabled]="!!file"></textarea></label>
    <div class="actions">
      <button class="primary" type="submit" [disabled]="busy() || (!file && !docText.trim())">Envoyer à l'agent Documents</button>
      <button type="button" *ngIf="file" (click)="file = null">Retirer le fichier</button>
      <span class="muted" *ngIf="busy()">Traitement en cours…</span>
    </div>
  </form>

  <p class="error" *ngIf="error()">{{ error() }}</p>

  <section class="card" *ngIf="result() as r">
    <p><b>Tâche n° {{ r.task_id }}</b> — statut : {{ r.status }}
      <ng-container *ngIf="r.category"> · catégorie : {{ r.category }}</ng-container>
      <ng-container *ngIf="r.urgency"> · urgence : {{ r.urgency }}</ng-container></p>
    <p class="muted" *ngIf="r.summary">{{ r.summary }}</p>
    <pre *ngIf="r.draft">{{ r.draft }}</pre>
    <pre *ngIf="r.fields">{{ r.fields | json }}</pre>
    <p class="warn" *ngFor="let e of r.errors">⚠ {{ e }}</p>
    <p class="muted" *ngIf="r.status === 'a_valider'">La tâche a été ajoutée à la file de validation.</p>
  </section>
  `,
  styles: [`
    .seg { display:inline-flex; border:1px solid var(--line); border-radius:6px; overflow:hidden; margin-bottom:16px; }
    .seg button { border:0; border-radius:0; } .seg button.on { background:var(--accent); color:#fff; }
    .card { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:16px; display:flex; flex-direction:column; gap:12px; margin-bottom:16px; }
    label { display:flex; flex-direction:column; gap:4px; font-size:13px; color:var(--muted); }
    .actions { display:flex; gap:8px; align-items:center; }
    .muted { color:var(--muted); font-size:13px; margin:0; } .warn { color:var(--warn); margin:0; } .error { color:var(--bad); }
    pre { white-space:pre-wrap; background:var(--bg); padding:12px; border-radius:6px; margin:0; font-family:inherit; }
    p { margin:0; }
  `],
})
export class SubmitComponent {
  private api = inject(ApiService);
  /** Émis quand une nouvelle tâche est créée, pour rafraîchir la file de validation. */
  @Output() created = new EventEmitter<void>();

  mode: 'email' | 'document' = 'email';
  email = { sender: '', subject: '', body: '' };
  file: File | null = null;
  docName = 'document.txt';
  docText = '';

  busy = signal(false);
  result = signal<any>(null);
  error = signal('');

  pickFile(ev: Event) {
    this.file = (ev.target as HTMLInputElement).files?.[0] ?? null;
  }

  sendEmail() {
    this.run(this.api.submitEmail(this.email));
  }

  sendDocument() {
    this.run(this.file ? this.api.submitDocumentFile(this.file)
                       : this.api.submitDocumentText(this.docName || 'document.txt', this.docText));
  }

  private run(obs: ReturnType<ApiService['submitEmail']>) {
    this.busy.set(true);
    this.error.set('');
    this.result.set(null);
    obs.subscribe({
      next: r => { this.result.set(r); this.busy.set(false); this.created.emit(); },
      error: e => { this.error.set(`Erreur ${e.status || ''} : ${e.error?.detail ?? e.message}`); this.busy.set(false); },
    });
  }
}
