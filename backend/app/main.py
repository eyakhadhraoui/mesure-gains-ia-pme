"""API FastAPI : point d'entrée unique appelé par n8n et par l'interface Angular."""
from __future__ import annotations

import csv
import io
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from datetime import time as dt_time
from typing import Literal

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import func, select

from .agents.document_agent import build_document_graph
from .agents.email_agent import build_email_graph
from .config import settings
from .db import LLMCall, SessionLocal, Task, init_db, now
from .rag import get_kb

@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Agents IA PME", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins,
                   allow_methods=["*"], allow_headers=["*"])

email_graph = build_email_graph()
document_graph = build_document_graph()


def check_key(x_api_key: str = Header(default="")) -> None:
    if settings.api_key and x_api_key != settings.api_key:
        raise HTTPException(401, "Clé API invalide")


def _save(kind: str, ref: str, category: str, status: str, output: dict, ms: int, calls: list) -> Task:
    with SessionLocal() as db:
        t = Task(kind=kind, source_ref=ref, category=category, status=status,
                 agent_output=output, processing_ms=ms)
        db.add(t)
        db.flush()
        db.add_all(LLMCall(task_id=t.id, **c) for c in calls)
        db.commit()
        return t


# ---------- Agents ----------

class EmailIn(BaseModel):
    sender: str = ""
    subject: str = ""
    body: str
    message_id: str = ""


@app.post("/agents/email", dependencies=[Depends(check_key)])
def run_email_agent(email: EmailIn) -> dict:
    t0 = time.perf_counter()
    s = email_graph.invoke({"sender": email.sender, "subject": email.subject, "body": email.body})
    ms = int((time.perf_counter() - t0) * 1000)
    output = {k: s.get(k) for k in ("category", "urgency", "references", "summary", "draft")}
    output["sources"] = [c["source"] for c in s.get("context", [])]
    output["email"] = email.model_dump()
    task = _save("email", email.message_id, s.get("category", ""), s.get("status", "echec"),
                 output, ms, s.get("llm_calls", []))
    return {"task_id": task.id, "status": task.status, **output}


class DocumentTextIn(BaseModel):
    filename: str = "document.txt"
    text: str


def _run_doc(state: dict, filename: str) -> dict:
    t0 = time.perf_counter()
    s = document_graph.invoke(state)
    ms = int((time.perf_counter() - t0) * 1000)
    output = {"fields": s.get("fields", {}), "errors": s.get("errors", []),
              "ocr_used": s.get("ocr_used", False), "filename": filename}
    task = _save("document", filename, s.get("fields", {}).get("document_type", ""),
                 s.get("status", "echec"), output, ms, s.get("llm_calls", []))
    return {"task_id": task.id, "status": task.status, **output}


@app.post("/agents/document", dependencies=[Depends(check_key)])
async def run_document_agent(file: UploadFile = File(...)) -> dict:
    return _run_doc({"filename": file.filename, "pdf_bytes": await file.read()}, file.filename)


@app.post("/agents/document/text", dependencies=[Depends(check_key)])
def run_document_agent_text(doc: DocumentTextIn) -> dict:
    return _run_doc({"filename": doc.filename, "text": doc.text}, doc.filename)


# ---------- Base de connaissances ----------

class KnowledgeIn(BaseModel):
    source: str
    text: str


@app.post("/kb", dependencies=[Depends(check_key)])
def add_knowledge(k: KnowledgeIn) -> dict:
    return {"chunks": get_kb().add(k.text, k.source)}


@app.get("/kb/search", dependencies=[Depends(check_key)])
def search_knowledge(q: str, k: int = 4) -> list[dict]:
    return get_kb().search(q, k)


# ---------- Validation humaine ----------

REVIEWED = ("valide", "corrige", "rejete")
Kind = Literal["email", "document"]


def _filtered(q, kind: str | None = None, status: str | None = None,
              date_from: date | None = None, date_to: date | None = None):
    """Applique les filtres communs (agent, statut, période) à une requête sur Task."""
    if kind:
        q = q.where(Task.kind == kind)
    if status and status != "all":
        q = q.where(Task.status == status)
    if date_from:
        q = q.where(Task.created_at >= datetime.combine(date_from, dt_time.min, timezone.utc))
    if date_to:  # date de fin incluse
        q = q.where(Task.created_at < datetime.combine(date_to + timedelta(days=1), dt_time.min,
                                                       timezone.utc))
    return q


def _costs(db, task_ids: list[int]) -> dict[int, tuple[float, int, int]]:
    """Coût USD et tokens (entrée, sortie) par tâche."""
    if not task_ids:
        return {}
    rows = db.execute(
        select(LLMCall.task_id, func.sum(LLMCall.cost_usd), func.sum(LLMCall.input_tokens),
               func.sum(LLMCall.output_tokens))
        .where(LLMCall.task_id.in_(task_ids)).group_by(LLMCall.task_id)).all()
    return {tid: (c or 0.0, i or 0, o or 0) for tid, c, i, o in rows}


def _saved_minutes(t: Task) -> float:
    """Minutes gagnées par rapport au traitement manuel (mesure de référence)."""
    if t.status in ("valide", "corrige"):
        baseline = settings.baseline_min_email if t.kind == "email" else settings.baseline_min_document
        return baseline - (t.review_seconds or 0) / 60
    if t.status == "ignore":  # un spam ignoré automatiquement économise un tri manuel (~0,5 min)
        return 0.5
    return 0.0


def _task_dict(t: Task, full: bool = False) -> dict:
    d = {"id": t.id, "kind": t.kind, "category": t.category, "status": t.status,
         "agent_output": t.agent_output, "created_at": t.created_at.isoformat()}
    if full:
        d.update(source_ref=t.source_ref, final_output=t.final_output,
                 processing_ms=t.processing_ms, review_seconds=t.review_seconds,
                 reviewed_at=t.reviewed_at.isoformat() if t.reviewed_at else None)
    return d


@app.get("/tasks", dependencies=[Depends(check_key)])
def list_tasks(status: str | None = "a_valider", kind: Kind | None = None,
               date_from: date | None = None, date_to: date | None = None,
               limit: int = Query(50, ge=1, le=500), offset: int = Query(0, ge=0)) -> list[dict]:
    """Liste les tâches. `status=all` (ou vide) renvoie tous les statuts (historique)."""
    with SessionLocal() as db:
        q = _filtered(select(Task), kind, status, date_from, date_to)
        q = q.order_by(Task.created_at.desc(), Task.id.desc()).offset(offset).limit(limit)
        return [_task_dict(t, full=True) for t in db.scalars(q)]


EXPORT_COLUMNS = ["id", "agent", "reference", "categorie", "statut", "cree_le", "relu_le",
                  "traitement_ms", "relecture_s", "tokens_entree", "tokens_sortie",
                  "cout_ia_eur", "temps_gagne_min"]


@app.get("/tasks/export.csv", dependencies=[Depends(check_key)])
def export_tasks(status: str | None = "all", kind: Kind | None = None,
                 date_from: date | None = None, date_to: date | None = None) -> Response:
    """Export CSV (séparateur `;`, UTF-8 avec BOM pour Excel) des tâches filtrées."""
    with SessionLocal() as db:
        tasks = list(db.scalars(_filtered(select(Task), kind, status, date_from, date_to)
                                .order_by(Task.created_at, Task.id)))
        costs = _costs(db, [t.id for t in tasks])
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";", lineterminator="\n")
    w.writerow(EXPORT_COLUMNS)
    for t in tasks:
        c_usd, tin, tout = costs.get(t.id, (0.0, 0, 0))
        w.writerow([t.id, t.kind, t.source_ref, t.category, t.status, t.created_at.isoformat(),
                    t.reviewed_at.isoformat() if t.reviewed_at else "", t.processing_ms,
                    "" if t.review_seconds is None else t.review_seconds, tin, tout,
                    f"{c_usd * settings.usd_to_eur:.6f}".replace(".", ","),
                    f"{_saved_minutes(t):.2f}".replace(".", ",")])
    return Response("\ufeff" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="taches.csv"'})


@app.get("/tasks/{task_id}", dependencies=[Depends(check_key)])
def get_task(task_id: int) -> dict:
    with SessionLocal() as db:
        t = db.get(Task, task_id)
        if not t:
            raise HTTPException(404, "Tâche introuvable")
        out = _task_dict(t, full=True)
        c_usd, tin, tout = _costs(db, [t.id]).get(t.id, (0.0, 0, 0))
        out.update(llm_cost_eur=round(c_usd * settings.usd_to_eur, 6),
                   input_tokens=tin, output_tokens=tout)
        return out


class ReviewIn(BaseModel):
    decision: Literal["valide", "corrige", "rejete"]
    final_output: dict | None = None
    review_seconds: float


@app.post("/tasks/{task_id}/review", dependencies=[Depends(check_key)])
def review_task(task_id: int, r: ReviewIn) -> dict:
    with SessionLocal() as db:
        t = db.get(Task, task_id)
        if not t:
            raise HTTPException(404, "Tâche introuvable")
        t.status, t.final_output = r.decision, r.final_output or t.agent_output
        t.review_seconds, t.reviewed_at = r.review_seconds, now()
        db.commit()
        return {"id": t.id, "status": t.status}


# ---------- Indicateurs ----------

def _summary(tasks: list[Task], costs: dict[int, tuple[float, int, int]]) -> dict:
    by_status: dict[str, int] = {}
    for t in tasks:
        by_status[t.status] = by_status.get(t.status, 0) + 1
    total = len(tasks)
    reviewed = sum(by_status.get(k, 0) for k in REVIEWED)
    automated = total - by_status.get("echec", 0)
    cost_usd = sum(costs.get(t.id, (0.0, 0, 0))[0] for t in tasks)
    saved_min = sum(_saved_minutes(t) for t in tasks)
    review_times = [t.review_seconds for t in tasks if t.review_seconds is not None]
    cost_eur = cost_usd * settings.usd_to_eur
    saved_eur = saved_min / 60 * settings.hourly_cost_eur
    return {
        "tasks_total": total,
        "by_status": by_status,
        "automation_rate": round(automated / total, 3) if total else None,
        "error_rate": round((by_status.get("corrige", 0) + by_status.get("rejete", 0)) / reviewed, 3)
        if reviewed else None,
        "time_saved_hours": round(saved_min / 60, 2),
        "llm_cost_eur": round(cost_eur, 4),
        "cost_per_task_eur": round(cost_eur / total, 5) if total else None,
        "input_tokens": sum(costs.get(t.id, (0.0, 0, 0))[1] for t in tasks),
        "output_tokens": sum(costs.get(t.id, (0.0, 0, 0))[2] for t in tasks),
        "avg_review_seconds": round(sum(review_times) / len(review_times), 1) if review_times else None,
        "avg_processing_ms": round(sum(t.processing_ms for t in tasks) / total) if total else None,
        "net_gain_eur": round(saved_eur - cost_eur, 2),
    }


@app.get("/metrics", dependencies=[Depends(check_key)])
def metrics(kind: Kind | None = None, date_from: date | None = None,
            date_to: date | None = None) -> dict:
    """Indicateurs globaux, par agent et par jour, sur la période et l'agent demandés."""
    with SessionLocal() as db:
        tasks = list(db.scalars(_filtered(select(Task), kind, None, date_from, date_to)))
        costs = _costs(db, [t.id for t in tasks])

    by_day: dict[str, list[Task]] = {}
    for t in tasks:
        by_day.setdefault(t.created_at.date().isoformat(), []).append(t)
    daily = []
    for day in sorted(by_day):
        s = _summary(by_day[day], costs)
        daily.append({"date": day, "tasks": s["tasks_total"], "time_saved_hours": s["time_saved_hours"],
                      "llm_cost_eur": s["llm_cost_eur"], "net_gain_eur": s["net_gain_eur"]})

    return {
        **_summary(tasks, costs),
        "filters": {"kind": kind, "date_from": date_from, "date_to": date_to},
        "by_kind": {k: _summary([t for t in tasks if t.kind == k], costs)
                    for k in ("email", "document") if not kind or kind == k},
        "daily": daily,
    }


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "provider": settings.llm_provider}
