import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';

export const API_URL = 'http://localhost:8000';
export const API_KEY = localStorage.getItem('apiKey') ?? '';

export type Kind = 'email' | 'document';

export interface Task {
  id: number;
  kind: Kind;
  category: string;
  status: string;
  agent_output: any;
  created_at: string;
  source_ref?: string;
  final_output?: any;
  processing_ms?: number;
  review_seconds?: number | null;
  reviewed_at?: string | null;
}

export interface Summary {
  tasks_total: number;
  by_status: Record<string, number>;
  automation_rate: number | null;
  error_rate: number | null;
  time_saved_hours: number;
  llm_cost_eur: number;
  cost_per_task_eur: number | null;
  input_tokens: number;
  output_tokens: number;
  avg_review_seconds: number | null;
  avg_processing_ms: number | null;
  net_gain_eur: number;
}

export interface DailyPoint {
  date: string;
  tasks: number;
  time_saved_hours: number;
  llm_cost_eur: number;
  net_gain_eur: number;
}

export interface Metrics extends Summary {
  by_kind: Partial<Record<Kind, Summary>>;
  daily: DailyPoint[];
}

/** Filtres communs : agent, statut et période (dates au format AAAA-MM-JJ). */
export interface Filters {
  kind?: Kind | '';
  status?: string;
  date_from?: string;
  date_to?: string;
}

export type Period = '7' | '30' | '90' | 'all' | 'custom';

/** Convertit un raccourci de période en date de début (AAAA-MM-JJ, heure locale). */
export function periodStart(period: Period): string {
  if (period === 'all' || period === 'custom') return '';
  const d = new Date();
  d.setDate(d.getDate() - Number(period) + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const STATUS_LABELS: Record<string, string> = {
  a_valider: 'À valider', valide: 'Validé', corrige: 'Corrigé', rejete: 'Rejeté',
  ignore: 'Ignoré (spam)', echec: 'Échec',
};

function toParams(f: Filters & { limit?: number; offset?: number }): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(f)) {
    if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
  }
  return p;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  private headers = new HttpHeaders(API_KEY ? { 'X-API-Key': API_KEY } : {});

  pending() {
    return this.http.get<Task[]>(`${API_URL}/tasks?status=a_valider`, { headers: this.headers });
  }

  tasks(f: Filters, limit = 50, offset = 0) {
    return this.http.get<Task[]>(`${API_URL}/tasks`,
      { headers: this.headers, params: toParams({ status: 'all', ...f, limit, offset }) });
  }

  review(id: number, decision: 'valide' | 'corrige' | 'rejete', finalOutput: any, reviewSeconds: number) {
    return this.http.post(`${API_URL}/tasks/${id}/review`,
      { decision, final_output: finalOutput, review_seconds: reviewSeconds }, { headers: this.headers });
  }

  metrics(f: Filters = {}) {
    return this.http.get<Metrics>(`${API_URL}/metrics`, { headers: this.headers, params: toParams(f) });
  }

  /** Télécharge l'export CSV (la clé API passe en en-tête, d'où le passage par un Blob). */
  exportCsv(f: Filters) {
    this.http.get(`${API_URL}/tasks/export.csv`,
      { headers: this.headers, params: toParams({ status: 'all', ...f }), responseType: 'blob' })
      .subscribe(blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `taches_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      });
  }

  submitEmail(email: { sender: string; subject: string; body: string }) {
    return this.http.post<any>(`${API_URL}/agents/email`, email, { headers: this.headers });
  }

  submitDocumentFile(file: File) {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<any>(`${API_URL}/agents/document`, form, { headers: this.headers });
  }

  submitDocumentText(filename: string, text: string) {
    return this.http.post<any>(`${API_URL}/agents/document/text`, { filename, text }, { headers: this.headers });
  }
}
