# Mesurer les gains de l'IA dans une PME

> **Comment savoir, chiffres à l'appui, ce que des agents IA rapportent à une PME de services ?**

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-API-009688?logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-agents-1C3C3C)
![Angular](https://img.shields.io/badge/Angular-18-DD0031?logo=angular&logoColor=white)
![n8n](https://img.shields.io/badge/n8n-orchestration-EA4B71?logo=n8n&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-données-4169E1?logo=postgresql&logoColor=white)

Ce projet propose une **méthode de mesure** du retour sur investissement de l'IA, testée sur deux agents pilotes : un agent **Email** et un agent **Documents**. Ils sont orchestrés par n8n, et **un humain valide toujours** leur travail. Chaque tâche est mesurée : temps gagné, erreurs, coût et ROI.

---

## Sommaire

- [Premiers résultats](#premiers-résultats)
- [Fonctionnalités](#fonctionnalités)
- [Architecture](#architecture)
- [Démarrage rapide](#démarrage-rapide-sans-clé-api)
- [Utiliser Gemini](#utiliser-gemini-fournisseur-principal)
- [Configuration](#configuration)
- [API](#api)
- [Comment les gains sont calculés](#comment-les-gains-sont-calculés)
- [Évaluation](#évaluation)
- [n8n](#n8n) · [Power BI](#power-bi)
- [Arborescence](#arborescence)

---

## Premiers résultats

Jeu de test **synthétique** : 40 emails et 10 factures.

| Approche | Classification des emails | Extraction des factures |
| --- | :---: | :---: |
| Règles, sans IA | 77,5 % | 97,1 % |
| **Gemini 3.5 Flash-Lite** | **97,5 %** | **100 %** |

> [!IMPORTANT]
> Ces données sont synthétiques, y compris `baseline_times.csv`. Avant de citer des chiffres dans le mémoire, remplacez-les par le chronométrage réel et par des emails et documents anonymisés de la PME pilote.

## Fonctionnalités

**Agents**
- 📧 **Agent Email** : masquage des données personnelles → classification (catégorie, urgence) → recherche dans la base de connaissances (RAG) → brouillon de réponse. Les spams sont ignorés automatiquement.
- 📄 **Agent Documents** : lecture du PDF (OCR si besoin) → extraction JSON (fournisseur, numéro, date, HT, TVA, TTC) → contrôles de cohérence → indexation.
- 🔒 **RGPD** : les emails, téléphones et IBAN sont masqués avant tout envoi au LLM.

**Interface de validation (Angular)**
- ✅ **File de validation** : l'humain valide, corrige ou rejette. La relecture est **chronométrée automatiquement**.
- ✍️ **Soumettre** : envoyer un email, un PDF ou un texte directement à un agent, sans passer par n8n (idéal pour les démos).
- 🕓 **Historique** : toutes les tâches, filtrables par statut, agent et période, avec la comparaison entre la sortie de l'agent et la version finale.
- 📊 **Indicateurs** : automatisation, erreurs, temps gagné, coût IA et gain net, sur une période donnée, par agent et par jour.
- ⬇️ **Export CSV** : un fichier prêt pour Excel ou Power BI.

**Mesure**
- Chaque appel LLM est journalisé : tokens, coût, latence.
- Les fournisseurs sont interchangeables (Gemini, Claude, GPT, ou un mode `mock` sans clé) pour comparer la qualité et le coût.

## Architecture

```
 Emails / PDF / demandes
          │
          ▼
        n8n ──────────► API FastAPI ──┬──► Agent Email (LangGraph) ──────┐
                            ▲         └──► Agent Documents (LangGraph) ──┼──► LLM (Gemini, Claude ou GPT)
                            │                        │                   └──► ChromaDB (RAG)
                            │                        ▼
                            │          PostgreSQL (tâches, appels LLM, décisions)
                            │                        │
                Angular (validation, historique,     └──► Power BI (ROI)
                     indicateurs, export)
```

| Couche | Technologie |
| --- | --- |
| Orchestration | n8n (IMAP → agent, PDF déposé → agent) |
| API & agents | FastAPI, LangGraph |
| LLM | Gemini (principal), Claude et OpenAI (comparaison), `mock` (règles) |
| Recherche | ChromaDB |
| Données | PostgreSQL (SQLite en local) |
| Interface | Angular 18 |
| Reporting | Power BI |

## Démarrage rapide (sans clé API)

En mode `mock`, des règles remplacent le LLM. Tout fonctionne en local, sans clé ni Docker.

```bash
python -m venv .venv
.venv\Scripts\activate            # Windows  (source .venv/bin/activate sous Linux/macOS)
pip install -r backend/requirements.txt

cd backend
pytest -q                          # tests de bout en bout
uvicorn app.main:app --reload      # API + documentation sur http://localhost:8000/docs
```

Dans un second terminal, lancez l'interface :

```bash
cd frontend
npm install
npm start                          # http://localhost:4200
```

Pour remplir la file de validation avec des exemples (API lancée) :

```bash
python evaluation/seed_demo.py
```

> [!TIP]
> Si `API_KEY` est définie côté backend, enregistrez-la dans le navigateur. Ouvrez la console sur `localhost:4200` et tapez `localStorage.setItem('apiKey', 'votre-clé')`, puis rechargez la page.

## Utiliser Gemini (fournisseur principal)

1. Créez une clé gratuite sur https://aistudio.google.com/apikey.
2. Configurez et lancez :

```bash
copy .env.example .env             # puis LLM_PROVIDER=gemini et GEMINI_API_KEY=...
                                   # (le backend lit .env automatiquement, même hors Docker)
docker compose up --build          # API :8000, n8n :5678, PostgreSQL :5432
```

Choix techniques :
- `gemini-3.5-flash-lite` (`GEMINI_FAST_MODEL`) pour classer et extraire : rapide et peu cher ;
- `gemini-3.5-flash` (`GEMINI_MODEL`) pour rédiger les brouillons ;
- nouvelles tentatives automatiques en cas de surcharge (503) ou de quota dépassé (429) ;
- réponses forcées en JSON (`response_mime_type="application/json"` + schéma dans les instructions) ;
- une réponse bloquée par les filtres de sécurité fait passer la tâche en `echec`, donc en traitement manuel ;
- chaque appel est journalisé (tokens, y compris ceux de réflexion, coût en USD, latence) dans la table `llm_calls`.

> [!WARNING]
> Ajoutez les prix de `gemini-3.5-flash` et `gemini-3.5-flash-lite` dans `PRICES_USD_PER_MTOK` ([backend/app/llm.py](backend/app/llm.py)). Sinon, leur coût est compté à 0 €.

Claude (`LLM_PROVIDER=claude`) et GPT (`LLM_PROVIDER=openai`) restent disponibles pour le chapitre de comparaison.

## Configuration

Toutes les variables se trouvent dans `.env` (modèle : [.env.example](.env.example)).

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `LLM_PROVIDER` | `gemini`, `claude`, `openai` ou `mock` | `mock` |
| `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | Clés des fournisseurs | — |
| `API_KEY` | Clé demandée dans l'en-tête `X-API-Key` (vide = pas d'authentification) | — |
| `DATABASE_URL` | Base de données | `sqlite:///./agents.db` |
| `CORS_ORIGINS` | Origines autorisées pour l'interface | `http://localhost:4200` |
| `BASELINE_MIN_EMAIL` | Minutes de traitement manuel d'un email | `6.0` |
| `BASELINE_MIN_DOCUMENT` | Minutes de traitement manuel d'un document | `9.0` |
| `HOURLY_COST_EUR` | Coût horaire chargé d'un employé | `35` |
| `USD_TO_EUR` | Taux de conversion des coûts LLM | `0.92` |

## API

La documentation interactive est sur http://localhost:8000/docs.

| Méthode | Route | Rôle |
| --- | --- | --- |
| `POST` | `/agents/email` | Traiter un email |
| `POST` | `/agents/document` | Traiter un PDF ou une image (envoi de fichier) |
| `POST` | `/agents/document/text` | Traiter un document déjà sous forme de texte |
| `POST` | `/kb` · `GET` `/kb/search` | Alimenter et interroger la base de connaissances |
| `GET` | `/tasks` | Lister les tâches. Filtres : `status` (`all` pour l'historique), `kind`, `date_from`, `date_to`, `limit`, `offset` |
| `GET` | `/tasks/{id}` | Détail d'une tâche, avec son coût et ses tokens |
| `POST` | `/tasks/{id}/review` | Décision humaine : `valide`, `corrige` ou `rejete` |
| `GET` | `/tasks/export.csv` | Export CSV (séparateur `;`, compatible Excel), avec les mêmes filtres |
| `GET` | `/metrics` | Indicateurs globaux, par agent (`by_kind`) et par jour (`daily`). Filtres : `kind`, `date_from`, `date_to` |
| `GET` | `/health` | État de l'API et fournisseur actif |

Cycle de vie d'une tâche :

```
                ┌──► ignore (spam)
agent ──► a_valider ──► valide | corrige | rejete      (décision humaine)
                └──► echec (erreur ou réponse bloquée → traitement manuel)
```

## Comment les gains sont calculés

| Indicateur | Formule |
| --- | --- |
| Temps gagné par tâche validée ou corrigée | `temps manuel de référence − temps de relecture mesuré` |
| Temps gagné par spam ignoré | 0,5 min (tri manuel évité) |
| Taux d'automatisation | `tâches hors échec / tâches totales` |
| Taux d'erreur | `(corrigées + rejetées) / tâches relues` |
| Coût IA | somme des coûts des appels LLM × `USD_TO_EUR` |
| **Gain net** | `temps gagné × coût horaire − coût IA` |

## Évaluation

```bash
python evaluation/evaluate.py --provider mock        # baseline par règles (point de comparaison)
python evaluation/evaluate.py --provider gemini      # ~50 appels, quelques centimes
python evaluation/evaluate.py --provider claude      # comparaison (optionnel)
python evaluation/evaluate.py --provider openai      # comparaison (optionnel)

python evaluation/kpi.py --emails-month 600 --docs-month 250 --project-cost-eur 6000   # projection du ROI
python evaluation/kpi.py --from-api http://localhost:8000                               # chiffres réels du pilote
```

Les rapports JSON sont écrits dans `evaluation/results/`.

## n8n

1. Ouvrez http://localhost:5678, puis *Import from file*, et choisissez les fichiers de `n8n/workflows/`.
2. Renseignez les identifiants IMAP et SMTP.
3. Les nœuds HTTP lisent `API_URL` et `API_KEY` dans les variables d'environnement du conteneur.

## Power BI

1. Exécutez [powerbi/vues_kpi.sql](powerbi/vues_kpi.sql) sur la base PostgreSQL.
2. Dans Power BI : *Obtenir les données* → *PostgreSQL* → `localhost:5432/agents`.
3. Choisissez les vues `v_taches_jour`, `v_cout_jour` et `v_gain_temps`.

Pour une analyse rapide sans Power BI, utilisez le bouton **Exporter en CSV** de l'interface.

## Arborescence

```
mesure-gains-ia-pme/
├── backend/
│   ├── app/
│   │   ├── agents/
│   │   │   ├── email_agent.py      # masquer → classer → RAG → brouillon
│   │   │   └── document_agent.py   # lecture/OCR → extraction JSON → contrôles → indexation
│   │   ├── main.py                 # API FastAPI (agents, tâches, export, indicateurs)
│   │   ├── llm.py                  # fournisseurs gemini / claude / openai / mock + coût par appel
│   │   ├── privacy.py              # masquage RGPD (emails, téléphones, IBAN)
│   │   ├── rag.py                  # base de connaissances (ChromaDB)
│   │   ├── db.py                   # modèles Task et LLMCall
│   │   └── config.py               # configuration lue depuis .env
│   └── tests/                      # tests de bout en bout en mode mock
├── frontend/src/app/               # Angular : validation, soumission, historique, indicateurs
├── evaluation/                     # jeu de test étiqueté, evaluate.py, kpi.py, seed_demo.py
├── n8n/workflows/                  # workflows à importer
├── powerbi/vues_kpi.sql            # vues pour le rapport Power BI
├── docker-compose.yml              # PostgreSQL + API + n8n
└── .env.example
```
