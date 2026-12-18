# adapters/crm_api.py
"""
Calls the CRM backend API *as the user who is chatting*.

The Node backend forwards that user's access token with every chat request. Going
through the API (instead of reading MongoDB directly) means the chatbot uses the
same rules and permissions as the CRM screens: leave balances computed from the
leave policy, attendance days in the office time zone, department-manager scoping.
"""

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from contextvars import ContextVar

BACKEND_API_URL = os.getenv("BACKEND_API_URL", "http://127.0.0.1:5000").rstrip("/")

_auth_token: ContextVar = ContextVar("crm_auth_token", default=None)


def set_auth_token(token):
    """Called once per incoming chat / tool request (see app.py)."""
    _auth_token.set(token or None)


def has_auth_token():
    return bool(_auth_token.get())


class CrmApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def api_get(path, params=None, timeout=15):
    return _request("GET", path, params=params, timeout=timeout)


def api_post(path, body=None, params=None, timeout=15):
    """Create / action call (e.g. POST /api/leads/:id/claim). `body` is sent as JSON."""
    return _request("POST", path, params=params, body=body, timeout=timeout)


def api_patch(path, body=None, params=None, timeout=15):
    """Partial update (e.g. PATCH /api/leads/:id). `body` is sent as JSON."""
    return _request("PATCH", path, params=params, body=body, timeout=timeout)


def _request(method, path, params=None, body=None, timeout=15):
    token = _auth_token.get()
    if not token:
        raise CrmApiError(401, "No signed-in user for this request.")

    query = ""
    if params:
        clean = {k: v for k, v in params.items() if v is not None and v != ""}
        if clean:
            query = "?" + urllib.parse.urlencode(clean)

    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    data = None
    if body is not None or method in ("POST", "PATCH"):
        # Always send a JSON body on writes, so the backend's JSON parser and
        # validators run even for action calls that take no fields.
        data = json.dumps(body if body is not None else {}).encode("utf-8")
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(
        f"{BACKEND_API_URL}{path}{query}",
        data=data,
        headers=headers,
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        message = f"CRM API returned {e.code}"
        try:
            err_body = json.loads(e.read().decode("utf-8"))
            message = (err_body.get("error") or {}).get("message") or err_body.get("message") or message
        except Exception:
            pass
        raise CrmApiError(e.code, message)
    except urllib.error.URLError as e:
        raise CrmApiError(503, f"Could not reach the CRM API at {BACKEND_API_URL}: {e.reason}")
