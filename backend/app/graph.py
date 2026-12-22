from typing import TypedDict
from langgraph.graph import StateGraph, START, END
from .agents import run_agent

class WorkflowState(TypedDict, total=False):
    business_type: str
    task: str
    details: str
    expected_output: str
    contact_name: str
    contact_title: str
    contact_company: str
    contact_phone: str
    contact_email: str
    research: str
    plan: str
    communication: str
    report: str

def context(state: WorkflowState) -> str:
    task_context = (
        f"Business type: {state['business_type']}\n"
        f"Requested task: {state['task']}\n"
        f"User details: {state['details']}\n"
        f"Expected output: {state['expected_output']}\n"
    )
    contact_fields = [
        ("Name", state.get("contact_name", "")),
        ("Title", state.get("contact_title", "")),
        ("Company", state.get("contact_company", "")),
        ("Phone", state.get("contact_phone", "")),
        ("Email", state.get("contact_email", "")),
    ]
    contact_details = [f"{label}: {value.strip()}" for label, value in contact_fields if value.strip()]
    if contact_details:
        task_context += "Contact details:\n" + "\n".join(contact_details) + "\n"
    return task_context

def research_node(state: WorkflowState):
    output = run_agent(
        "Research Agent",
        "Extract the research questions, organize relevant background knowledge, identify likely information gaps, "
        "and list claims that require current external verification. Do not pretend to browse the web.",
        context(state),
    )
    return {"research": output}

def planning_node(state: WorkflowState):
    output = run_agent(
        "Planning Agent",
        "Create a prioritized, practical step-by-step business plan. Include owner/role, expected outcome, "
        "dependencies, and suggested success measures where appropriate.",
        context(state) + "\nResearch Agent notes:\n" + state.get("research", ""),
    )
    return {"plan": output}

def communication_node(state: WorkflowState):
    output = run_agent(
        "Communication Agent",
        "Create a suitable professional communication draft relevant to the task. Clearly label it as a draft. "
        "Do not send it. If no email/message is relevant, provide a short suggested communication template.",
        context(state) + "\nPlan:\n" + state.get("plan", ""),
    )
    return {"communication": output}

def reporting_node(state: WorkflowState):
    output = run_agent(
        "Reporting Agent",
        "Prepare a polished operational report with executive summary, work completed by agents, findings, "
        "recommendations, limitations/verification needs, and next steps. Do not claim unperformed actions.",
        context(state)
        + "\nResearch notes:\n" + state.get("research", "")
        + "\nPlan:\n" + state.get("plan", "")
        + "\nCommunication draft:\n" + state.get("communication", ""),
    )
    return {"report": output}

def build_workflow():
    builder = StateGraph(WorkflowState)
    builder.add_node("research", research_node)
    builder.add_node("planning", planning_node)
    builder.add_node("communication", communication_node)
    builder.add_node("reporting", reporting_node)
    builder.add_edge(START, "research")
    builder.add_edge("research", "planning")
    builder.add_edge("planning", "communication")
    builder.add_edge("communication", "reporting")
    builder.add_edge("reporting", END)
    return builder.compile()

workflow = build_workflow()

def execute_workflow(payload: dict) -> dict:
    return workflow.invoke(payload)
