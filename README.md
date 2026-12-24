# Multi-Agent AI System for Autonomous Business Process Automation

A starter implementation using:
- Python + FastAPI
- LangGraph + LangChain
- Groq API (free tier, subject to Groq limits)
- Firebase Firestore (Spark/free quotas, subject to Firebase limits)
- React + Vite

## What it does

A user submits one business task. A LangGraph workflow runs four specialized agents:
1. Research agent — organizes available information and clearly flags facts that need verification.
2. Planning agent — creates actionable steps.
3. Communication agent — drafts (but never sends) a message.
4. Reporting agent — compiles a final report.

The workflow pauses at a human-approval gate. After approval, BizAgent emails the generated PDF report to the address in **Contact details → Email**. Approval requires that recipient address and succeeds only if the report email is delivered. The system does not spend money or perform other external actions.

After the workflow generates its results, download a PDF report containing the task details and outputs from all four agents.

## Important limitations

- The Research Agent does not have live web browsing in this starter. It uses the task details and model knowledge, and must mark time-sensitive or externally verifiable claims for checking. Do not present its output as verified market research.
- Groq and Firebase have free tiers/quotas, not unlimited free usage. Check their current terms and limits.
- Firebase credentials and Groq API keys must remain private. Never put them in React/frontend code or commit them to Git.
- For local development, Firebase can be disabled and tasks are stored in a local JSON file. Set `USE_LOCAL_STORAGE=true`.
- The demo includes account access, but it is not production-ready. Enforce authorization on task APIs and add appropriate logging, validation, and deployment security before real business use.

## Account access

Sign-up verifies the email with a one-time code and lets the user create a 12-128 character password. Users can sign in with that password or choose email-code sign-in. Passwords are stored as scrypt hashes.

To deliver email codes and approved PDF reports, configure `OTP_PEPPER` with a random secret of at least 32 characters and set the `SMTP_*` values in `backend/.env` (see `backend/.env.example`). For Gmail, use `smtp.gmail.com` on port `587` with TLS, set `SMTP_USERNAME` and `SMTP_FROM_EMAIL` to the sender account, and use a Google App Password for `SMTP_PASSWORD`. Keep the app password private and never commit it.

## 1. Requirements

Install:
- Python 3.10+
- Node.js 18+
- A Groq API key: https://console.groq.com/keys
- A Firebase project with Firestore enabled: https://console.firebase.google.com/

## 2. Backend setup

Open a terminal in `backend/`:

### Windows PowerShell
```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

### macOS/Linux
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env`:
```env
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=openai/gpt-oss-20b
USE_LOCAL_STORAGE=true
FIREBASE_SERVICE_ACCOUNT_PATH=
FIREBASE_COLLECTION=business_tasks
```

If using Firebase:
1. In Firebase Console, create a project and enable Cloud Firestore.
2. Create a service account key in Project settings > Service accounts.
3. Save the downloaded JSON securely outside the source folder if possible.
4. Set `USE_LOCAL_STORAGE=false`.
5. Set `FIREBASE_SERVICE_ACCOUNT_PATH` to the absolute path of that JSON file.
6. Never upload the service-account JSON to GitHub or share it.

Run:
```bash
uvicorn app.main:app --reload
```
Backend: http://127.0.0.1:8000<br>
API docs: http://127.0.0.1:8000/docs

## 3. Frontend setup

Open another terminal in `frontend/`:
```bash
npm install
```

Create `.env` from `.env.example` (or copy it):
```env
VITE_API_URL=http://127.0.0.1:8000
```

Run:
```bash
npm run dev
```
Open the URL printed by Vite (usually http://localhost:5173).

## 4. Try a task

Example:
> Research five competitors for an online clothing store, compare their positioning, and prepare a marketing action plan and a supplier email draft.

The system will produce:
- Research notes (with verification caveats)
- A plan
- An email draft
- A consolidated report
- A pending human approval status

## 5. Project structure

```text
multi_agent_business_automation/
├── backend/
│   ├── app/
│   │   ├── agents.py
│   │   ├── config.py
│   │   ├── graph.py
│   │   ├── main.py
│   │   ├── schemas.py
│   │   └── storage.py
│   ├── .env.example
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── App.jsx
    │   ├── main.jsx
    │   └── styles.css
    ├── .env.example
    ├── index.html
    └── package.json
```

## 6. Troubleshooting

- `GROQ_API_KEY is missing`: check `backend/.env` and restart FastAPI.
- Firebase credential error: temporarily use `USE_LOCAL_STORAGE=true`, or verify the service-account path and Firestore setup.
- CORS error: ensure frontend runs on `http://localhost:5173`; add its origin to `BACKEND_CORS_ORIGINS` if you change ports.
- Model unavailable/rate limited: check Groq Console for currently available model IDs and your account limits, then update `GROQ_MODEL`.
- Frontend cannot connect: verify FastAPI is running on port 8000 and `VITE_API_URL` is correct.

## 7. Next improvements

1. Add Firebase Authentication and user-specific task access.
2. Add a web-search provider for sourced, current research.
3. Add document upload and extraction (PDF/CSV/XLSX).
4. Add agent-level retries, evaluation, and audit logs.
5. Add role-based approval and secure deployment.
