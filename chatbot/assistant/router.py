import re
import json

# Define the logical tool domains
# get_employee is included in every domain since many tools require an employee ID
TOOL_DOMAINS = {
    "HR": [
        "get_employee", "update_employee", "add_employee", "remove_employee",
        "get_leave_balance", "update_leave_balance", "apply_for_leave",
        "get_pending_leave_requests", "approve_leave_request", "reject_leave_request",
        "generate_leave_image",
        "get_attendance_status", "get_team_attendance", "update_attendance_status", "get_salary_details",
        "get_role_access", "get_employee_performance_summary",
        "generate_analytical_image"
    ],
    "SALES": [
        "get_employee", "add_lead", "get_leads", "update_lead", "claim_lead",
        "generate_quotation_pdf", "get_quotations", "update_quotation"
    ],
    "OPS": [
        "get_employee", "generate_po_pdf", "get_purchase_orders",
        "get_sites", "get_bookings", "book_site", "get_vendors", "get_campaigns",
        "get_company_finance_summary", "get_recent_activity"
    ],
    "TASKS": [
        "get_employee", "get_my_tasks", "update_task_status", "reassign_tasks", "create_task",
        "get_escalations", "acknowledge_escalation", "get_employee_performance_summary"
    ],
    "GENERAL": [
        "get_role_access", "get_recent_activity", "get_employee",
        "remove_employee", "add_employee", "update_employee",
        "get_leave_balance", "update_leave_balance", "apply_for_leave", "get_attendance_status", "get_team_attendance", 
        "get_my_tasks", "reassign_tasks", "create_task", "get_leads", "get_purchase_orders", "get_sites",
        "get_bookings", "book_site", "get_escalations", "get_employee_performance_summary",
        "get_salary_details", "update_salary", "generate_analytical_image"
    ]
}

def route_intent(question):
    """
    Uses a lightweight LLM call or fast keyword heuristic to classify the user's intent.
    This saves massive amounts of tokens by avoiding sending all 33 tools to the main LLM.
    """
    q_lower = question.lower()
    
    # Fast keyword shortcuts
    if any(w in q_lower for w in ["attendance", "office aaya", "office aayi", "office aaye", "checked in", "check in", "who is present", "who is absent", "late today", "leave balance", "my leave"]):
        return "HR"
    if any(w in q_lower for w in ["access", "permission", "permissions", "privilege", "audit", "recent update", "recent activity", "who updated", "who made", "who did", "who changed"]):
        return "GENERAL"
    if any(w in q_lower for w in ["image", "graph", "chart", "analytical image", "generate image", "visualize", "visualization"]):
        return "GENERAL"
        
    from assistant.assistant import call_llm
    
    prompt = f"""
You are an intent router for a corporate CRM assistant.
Your job is to read the user's request and classify it into exactly ONE of the following tool categories:

- HR: leave, attendance, salary, adding/removing employees, role changes.
- SALES: leads, quotations, prospects.
- OPS: purchase orders, sites, vendors, bookings, campaigns, finances.
- TASKS: tasks, escalations, tickets.
- GENERAL: Use this for questions about permissions, access levels, roles, audit logs/recent updates, questions spanning multiple categories (e.g. PO and tasks), or general CRM inquiries.

User Request: "{question}"

Reply ONLY with the exact category name (HR, SALES, OPS, TASKS, or GENERAL). Do not add any punctuation or explanation.
"""

    messages = [{"role": "user", "content": prompt}]
    
    try:
        response, provider = call_llm(messages, tools=[])
        category = response.get("content", "").strip().upper()
        
        # Clean up possible LLM noise
        for valid in ["HR", "SALES", "OPS", "TASKS", "GENERAL"]:
            if valid in category:
                return valid
                
        return "GENERAL"
    except Exception as e:
        print(f"[Router Error] Falling back to GENERAL due to: {e}")
        return "GENERAL"

def filter_tools_by_domain(allowed_tools, domain, question=""):
    """
    Intersects the user's allowed tools with the domain's tools, while ensuring
    any explicitly requested entities (e.g. POs or tasks in hybrid queries) retain their tools.
    """
    domain_tool_names = set(TOOL_DOMAINS.get(domain, TOOL_DOMAINS["GENERAL"]))
    
    q_lower = (question or "").lower()
    # Hybrid query retention: ensure explicitly mentioned items are kept if allowed
    if any(k in q_lower for k in ["remove", "delete", "fire", "terminate", "offboard", "dismiss", "sompany", "company"]):
        domain_tool_names.add("remove_employee")
        domain_tool_names.add("get_employee")
    if any(k in q_lower for k in ["assign", "reassign", "stask", "task", "tasks"]):
        domain_tool_names.add("create_task")
        domain_tool_names.add("reassign_tasks")
        domain_tool_names.add("get_my_tasks")
        domain_tool_names.add("get_employee")
    if any(k in q_lower for k in ["add employee", "onboard", "hire", "new employee"]):
        domain_tool_names.add("add_employee")
        domain_tool_names.add("create_task")
        domain_tool_names.add("get_employee")
    if any(k in q_lower for k in ["update employee", "change role", "change department", "promote"]):
        domain_tool_names.add("update_employee")
        domain_tool_names.add("get_employee")
    if any(k in q_lower for k in ["po", "po-", "purchase order", "purchase orders"]):
        domain_tool_names.add("get_purchase_orders")
    if any(k in q_lower for k in ["leave", "leaves", "apply", "allocated", "attendance"]):
        domain_tool_names.add("apply_for_leave")
        domain_tool_names.add("get_leave_balance")
        domain_tool_names.add("update_leave_balance")
        if any(k in q_lower for k in ["image", "graph", "chart", "analytical", "visualize"]):
            domain_tool_names.add("generate_leave_image")
    if any(k in q_lower for k in ["attendance", "office", "aaya", "aayi", "aaye", "present", "absent", "checked in", "check in", "check-in", "late", "kaun", "kon "]):
        domain_tool_names.add("get_team_attendance")
        domain_tool_names.add("get_attendance_status")
    if any(k in q_lower for k in ["book", "booking", "double-booking", "overlapping", "site", "hoarding"]):
        domain_tool_names.add("book_site")
        domain_tool_names.add("get_bookings")
        domain_tool_names.add("get_sites")
    if any(k in q_lower for k in ["performance", "performer", "performers", "lowest", "highest", "poor", "kpi", "rating", "rank"]):
        domain_tool_names.add("get_employee_performance_summary")
        domain_tool_names.add("get_employee")
        domain_tool_names.add("get_my_tasks")
    if any(k in q_lower for k in ["salary", "ctc", "pay", "compensation", "increase", "raise", "increment"]):
        domain_tool_names.add("update_salary")
        domain_tool_names.add("get_salary_details")
        domain_tool_names.add("get_employee")
        if any(k in q_lower for k in ["image", "graph", "chart", "analytical", "visualize", "visualization"]):
            domain_tool_names.add("generate_salary_image")
    if any(k in q_lower for k in ["image", "graph", "chart", "analytical", "visualize", "visualization", "generate image", "show image", "visual"]):
        domain_tool_names.add("generate_analytical_image")
        domain_tool_names.add("generate_salary_image")
        domain_tool_names.add("generate_leave_image")
        domain_tool_names.add("generate_lead_source_image")
        domain_tool_names.add("get_employee_performance_summary")

    
    filtered = []
    for tool in allowed_tools:
        if getattr(tool, "name", None) in domain_tool_names:
            filtered.append(tool)
            
    # If for some reason filtering left them with no tools, fallback to a minimal safe set
    if not filtered:
        return [t for t in allowed_tools if getattr(t, "name", None) == "get_employee"] or allowed_tools[:5]
        
    return filtered




# ============================================================
# SCOPE GUARD: only company / CRM questions are answered
# ============================================================

OFF_TOPIC_REPLY = (
    "Sorry, I can only help with Media Octus company and CRM data — for example employees, "
    "attendance, leave, salaries, leads, quotations, campaigns, vendors, purchase orders, "
    "invoices and reports.\n\n"
    "Please ask me something about those, and I'll be happy to help."
)

# Unambiguous company / CRM words (whole words): no model call needed. Everyday words
# like "present", "team" or "report" are left to the model, since "who is the present PM?"
# is not a CRM question.
_CRM_WORDS_RE = re.compile(
    r"\b(employees?|attendance|check(ed)?[ -]?in|check(ed)?[ -]?out|leaves?|chutti|salary|salaries|ctc|payroll|"
    r"payslip|probation|interns?|department|leads?|quotations?|invoices?|campaigns?|vendors?|purchase orders?|"
    r"hoardings?|atrs?|proofs?|crm|media octus|octus|reports to me|my team|office aaya|office aayi|office aaye)\b"
)

# Greetings / thanks / "what can you do": let the assistant reply normally.
_SMALL_TALK = [
    "hi", "hello", "hey", "hii", "namaste", "good morning", "good afternoon", "good evening",
    "thanks", "thank you", "ok", "okay", "bye", "who are you", "what can you do", "help",
]


def _norm(text):
    return " ".join(str(text or "").lower().split())


def is_off_topic(question, previous_question=None):
    """True when the question is not about the company, its people or its CRM data.
    Clear CRM wording skips the check; otherwise a short model call decides, using the
    previous question so follow-ups ("what about USA?") are judged in context.
    Any failure lets the question through (never blocks real work)."""
    q = _norm(question)
    if not q:
        return False
    if _CRM_WORDS_RE.search(q):
        return False
    if q.strip(" ?!.") in _SMALL_TALK:
        return False

    from assistant.assistant import call_llm

    context = f'Previous question: "{previous_question}"\n' if previous_question else ""
    prompt = f"""You decide whether a message to a company's internal CRM assistant is in scope.

IN SCOPE (answer CRM): anything about the company Media Octus, its employees, departments, attendance,
leave, salaries, clients, leads, quotations, campaigns, sites/hoardings, vendors, purchase orders, invoices,
payments, finance, reports, tasks, permissions, or using the CRM. Follow-ups to such questions are in scope.

OUT OF SCOPE (answer OFF_TOPIC): general knowledge, news, politics, world leaders, sports, weather,
entertainment, coding help, recipes, health, travel, maths/homework, jokes, or anything else not about
this company's own data.

{context}Message: "{question}"

Reply with exactly one word: CRM or OFF_TOPIC."""

    try:
        response, _provider = call_llm([{"role": "user", "content": prompt}], tools=[])
        verdict = (response.get("content") or "").strip().upper()
        return "OFF_TOPIC" in verdict or "OFF TOPIC" in verdict
    except Exception as e:
        print(f"[Scope Guard] check failed, allowing question: {e}")
        return False
