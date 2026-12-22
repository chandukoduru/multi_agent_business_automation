from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from datetime import datetime, timezone
from uuid import uuid4
from .config import settings
from .schemas import TaskCreate
from .graph import execute_workflow
from . import storage
from .auth import router as auth_router

app = FastAPI(
    title="Multi-Agent Business Process Automation API",
    description="LangGraph agents powered by Groq, with Firebase/local task storage and human approval.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],
)
app.include_router(auth_router)

@app.get("/")
def root():
    return {"message": "Multi-Agent Business Automation API is running", "docs": "/docs"}

@app.get("/api/health")
def health():
    return {"status": "ok", "storage": "local-json" if settings.use_local_storage else "firebase"}

@app.post("/api/tasks")
def create_task(payload: TaskCreate):
    task_id = str(uuid4())
    created_at = datetime.now(timezone.utc).isoformat()
    record = {
        "task_id": task_id,
        "status": "processing",
        "business_type": payload.business_type,
        "task": payload.task,
        "details": payload.details,
        "expected_output": payload.expected_output,
        "contact_name": payload.contact_name,
        "contact_title": payload.contact_title,
        "contact_company": payload.contact_company,
        "contact_phone": payload.contact_phone,
        "contact_email": payload.contact_email,
        "result": None,
        "approved": False,
        "created_at": created_at,
    }
    try:
        storage.save_task(task_id, record)
        result = execute_workflow({
            "business_type": payload.business_type,
            "task": payload.task,
            "details": payload.details,
            "expected_output": payload.expected_output,
            "contact_name": payload.contact_name,
            "contact_title": payload.contact_title,
            "contact_company": payload.contact_company,
            "contact_phone": payload.contact_phone,
            "contact_email": payload.contact_email,
        })
        record["result"] = {
            "research": result.get("research", ""),
            "plan": result.get("plan", ""),
            "communication": result.get("communication", ""),
            "report": result.get("report", ""),
        }
        record["status"] = "awaiting_approval"
        storage.save_task(task_id, record)
        return record
    except Exception as exc:
        try:
            record["status"] = "failed"
            record["error"] = str(exc)
            storage.save_task(task_id, record)
        except Exception:
            pass
        raise HTTPException(status_code=500, detail=str(exc))

@app.get("/api/tasks")
def get_tasks():
    try:
        return storage.list_tasks()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))

@app.delete("/api/tasks")
def delete_all_tasks():
    try:
        return {"deleted": storage.delete_all_tasks()}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))

@app.delete("/api/tasks/{task_id}")
def delete_one_task(task_id: str):
    try:
        if not storage.delete_task(task_id):
            raise HTTPException(status_code=404, detail="Task not found")
        return {"task_id": task_id, "deleted": True}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))

@app.get("/api/tasks/{task_id}")
def get_one_task(task_id: str):
    try:
        record = storage.get_task(task_id)
        if not record:
            raise HTTPException(status_code=404, detail="Task not found")
        return record
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))

@app.post("/api/tasks/{task_id}/approve")
def approve_task(task_id: str):
    try:
        record = storage.get_task(task_id)
        if not record:
            raise HTTPException(status_code=404, detail="Task not found")
        if record.get("status") != "awaiting_approval":
            raise HTTPException(status_code=400, detail="Only tasks awaiting approval can be approved.")
        storage.update_task(task_id, {
            "approved": True,
            "status": "approved",
            "approved_at": datetime.now(timezone.utc).isoformat(),
        })
        return {"task_id": task_id, "status": "approved", "message": "Human review recorded."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
