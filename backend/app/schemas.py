import re
from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator

class TaskCreate(BaseModel):
    business_type: str = Field(min_length=2, max_length=160)
    task: str = Field(min_length=5, max_length=500)
    details: str = Field(min_length=5, max_length=5000)
    expected_output: str = Field(default="Detailed business report", max_length=160)
    contact_name: str = Field(default="", max_length=120)
    contact_title: str = Field(default="", max_length=120)
    contact_company: str = Field(default="", max_length=160)
    contact_phone: str = Field(default="", max_length=32)
    contact_email: str = Field(default="", max_length=254)

    @field_validator("contact_email")
    @classmethod
    def normalize_contact_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", normalized):
            raise ValueError("Enter a valid contact email address.")
        return normalized

class TaskResponse(BaseModel):
    task_id: str
    status: str
    business_type: str
    task: str
    details: str
    expected_output: str
    contact_name: str = ""
    contact_title: str = ""
    contact_company: str = ""
    contact_phone: str = ""
    contact_email: str = ""
    result: Optional[dict[str, Any]] = None
    approved: bool = False
    created_at: str
