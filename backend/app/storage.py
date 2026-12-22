import json
from pathlib import Path
from datetime import datetime, timezone
from typing import Any
from .config import settings

DATA_FILE = Path(__file__).resolve().parent.parent / "local_tasks.json"
_firestore_client = None

def _now() -> str:
    return datetime.now(timezone.utc).isoformat()

def _get_firestore():
    global _firestore_client
    if _firestore_client is not None:
        return _firestore_client
    if not settings.firebase_service_account_path:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_PATH is not configured.")
    import firebase_admin
    from firebase_admin import credentials, firestore
    if not firebase_admin._apps:
        cred = credentials.Certificate(settings.firebase_service_account_path)
        firebase_admin.initialize_app(cred)
    _firestore_client = firestore.client()
    return _firestore_client

def _read_local() -> dict[str, Any]:
    if not DATA_FILE.exists():
        return {}
    return json.loads(DATA_FILE.read_text(encoding="utf-8"))

def _write_local(data: dict[str, Any]) -> None:
    DATA_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

def save_task(task_id: str, task_data: dict) -> None:
    if settings.use_local_storage:
        records = _read_local()
        records[task_id] = task_data
        _write_local(records)
    else:
        _get_firestore().collection(settings.firebase_collection).document(task_id).set(task_data)

def get_task(task_id: str):
    if settings.use_local_storage:
        return _read_local().get(task_id)
    doc = _get_firestore().collection(settings.firebase_collection).document(task_id).get()
    return doc.to_dict() if doc.exists else None

def list_tasks(limit: int = 25):
    if settings.use_local_storage:
        records = list(_read_local().values())
        records.sort(key=lambda x: x.get("created_at", ""), reverse=True)
        return records[:limit]
    docs = (_get_firestore().collection(settings.firebase_collection)
            .order_by("created_at", direction="DESCENDING").limit(limit).stream())
    return [doc.to_dict() for doc in docs]

def update_task(task_id: str, updates: dict) -> None:
    if settings.use_local_storage:
        records = _read_local()
        if task_id not in records:
            raise KeyError(task_id)
        records[task_id].update(updates)
        _write_local(records)
    else:
        _get_firestore().collection(settings.firebase_collection).document(task_id).update(updates)

def delete_task(task_id: str) -> bool:
    if settings.use_local_storage:
        records = _read_local()
        if task_id not in records:
            return False
        del records[task_id]
        _write_local(records)
        return True

    reference = _get_firestore().collection(settings.firebase_collection).document(task_id)
    if not reference.get().exists:
        return False
    reference.delete()
    return True

def delete_all_tasks() -> int:
    if settings.use_local_storage:
        records = _read_local()
        count = len(records)
        if count:
            _write_local({})
        return count

    client = _get_firestore()
    documents = client.collection(settings.firebase_collection).stream()
    batch = client.batch()
    count = 0
    pending = 0
    for document in documents:
        batch.delete(document.reference)
        count += 1
        pending += 1
        if pending == 500:
            batch.commit()
            batch = client.batch()
            pending = 0
    if pending:
        batch.commit()
    return count
