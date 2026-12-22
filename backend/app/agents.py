from langchain_groq import ChatGroq
from langchain_core.messages import HumanMessage, SystemMessage
from .config import settings

def get_llm():
    if not settings.groq_api_key:
        raise RuntimeError(
            "GROQ_API_KEY is missing. Add it to backend/.env and restart the backend."
        )
    return ChatGroq(
        api_key=settings.groq_api_key,
        model=settings.groq_model,
        temperature=0.2,
        max_retries=2,
    )

def run_agent(role: str, instructions: str, task_context: str) -> str:
    llm = get_llm()
    response = llm.invoke([
        SystemMessage(content=(
            f"You are the {role} in a coordinated business automation system. "
            "Be accurate, structured, practical, and concise. "
            "Do not invent sources, statistics, citations, or actions. "
            "If information is missing or needs current external verification, say so explicitly. "
            "Never claim to have sent messages, accessed private systems, or performed external actions."
            f"\nYour responsibility: {instructions}"
        )),
        HumanMessage(content=task_context),
    ])
    return str(response.content)
