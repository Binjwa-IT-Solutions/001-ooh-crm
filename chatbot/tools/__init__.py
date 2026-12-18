# tools/__init__.py

from tools.employee_tools import (
    get_employee,
    update_employee,
    add_employee,
    remove_employee,
    get_employee_performance_summary
)

from tools.leave_tools import (
    get_leave_balance,
    update_leave_balance
)

from tools.attendance_tools import (
    get_attendance_status,
    get_team_attendance
)

from tools.salary_tools import (
    get_salary_details,
    generate_salary_image
)

from tools.finance_tools import (
    get_company_finance_summary
)

from tools.lead_tools import (
    add_lead,
    get_leads,
    update_lead,
    claim_lead,
    generate_lead_source_image
)

from tools.quotation_tools import (
    generate_quotation_pdf,
    get_quotations,
    update_quotation
)

from tools.po_tools import (
    generate_po_pdf,
    get_purchase_orders
)

from tools.operations_tools import (
    get_sites,
    get_bookings,
    get_vendors,
    get_campaigns
)

from tools.leave_tools import (
    apply_for_leave,
    get_pending_leave_requests,
    approve_leave_request,
    reject_leave_request,
    generate_leave_image
)

from tools.task_tools import (
    get_my_tasks
)

from tools.escalation_tools import (
    get_escalations
)

from tools.system_tools import (
    get_role_access,
    get_recent_activity,
    generate_analytical_image
)


ALL_TOOLS = {
    # System & Permissions
    "get_role_access": get_role_access,
    "get_recent_activity": get_recent_activity,
    "generate_analytical_image": generate_analytical_image,

    # Employee
    "get_employee": get_employee,
    "update_employee": update_employee,
    "add_employee": add_employee,
    "remove_employee": remove_employee,
    "get_employee_performance_summary": get_employee_performance_summary,

    # Leave
    "get_leave_balance": get_leave_balance,
    "update_leave_balance": update_leave_balance,
    "apply_for_leave": apply_for_leave,
    "get_pending_leave_requests": get_pending_leave_requests,
    "approve_leave_request": approve_leave_request,
    "reject_leave_request": reject_leave_request,
    "generate_leave_image": generate_leave_image,

    # Attendance
    "get_attendance_status": get_attendance_status,
    "get_team_attendance": get_team_attendance,

    # Salary / Finance
    "get_salary_details": get_salary_details,
    "get_company_finance_summary": get_company_finance_summary,
    "generate_salary_image": generate_salary_image,

    # Leads
    "add_lead": add_lead,
    "get_leads": get_leads,
    "update_lead": update_lead,
    "claim_lead": claim_lead,
    "generate_lead_source_image": generate_lead_source_image,

    # Quotations
    "generate_quotation_pdf": generate_quotation_pdf,
    "get_quotations": get_quotations,
    "update_quotation": update_quotation,

    # Purchase Orders
    "generate_po_pdf": generate_po_pdf,
    "get_purchase_orders": get_purchase_orders,

    # Operations
    "get_sites": get_sites,
    "get_bookings": get_bookings,
    "get_vendors": get_vendors,
    "get_campaigns": get_campaigns,

    # Tasks
    "get_my_tasks": get_my_tasks,

    # Escalations
    "get_escalations": get_escalations,
}

# Tools switched off because they wrote MongoDB directly in shapes the CRM backend no
# longer uses (or for features the backend no longer has). The functions still exist
# in tools/ and adapters/ so they can be rebuilt on the CRM API later. The assistant
# answers with these messages instead of calling them or claiming "no permission".
DISABLED_TOOLS = {
    "update_salary": (
        "Salary changes can't be made from the chat. Salary is a structure (basic, HRA, "
        "travel and other allowances, PF / ESI) that HR sets on the Salary page under HR."
    ),
    "update_attendance_status": (
        "Attendance can't be edited from the chat. HR can correct check-in and check-out "
        "times on the Attendance page."
    ),
    "book_site": (
        "Sites can't be booked from the chat. Sites are booked by adding them to a campaign "
        "(with its dates) on the Campaigns page."
    ),
    "create_task": "Tasks can't be created from the chat. Use the Marketing page in the CRM.",
    "update_task_status": "Task status can't be changed from the chat. Use the Marketing page in the CRM.",
    "reassign_tasks": (
        "Tasks can't be reassigned from the chat. To hand someone's work over, use "
        "\"Transfer work\" on their employee profile."
    ),
    "acknowledge_escalation": "Escalations can't be acknowledged from the chat.",
}
