"""The MCP bridge must preserve the authenticated caller for Django policy checks."""

import json
import re
from pathlib import Path
from types import SimpleNamespace

import mcp_server.server as server
from mcp_server.callable_function_registry import MCP_FUNCTION_METADATA


def test_librechat_config_sends_a_chat_token_and_the_trace_id():
    config = (Path(__file__).resolve().parents[1] / "librechat.yaml").read_text(encoding="utf-8")
    server_config = re.search(r"(?ms)^  juristai-django:\r?\n(.*?)(?=^  [^ ]|\Z)", config)
    assert server_config is not None
    # A chat token minted per call: Django refuses LibreChat's own session token.
    assert 'Authorization: "Bearer {{LIBRECHAT_JURISTAI_CHAT_TOKEN}}"' in server_config.group(1)
    assert 'X-Trace-Conversation-Id: "{{LIBRECHAT_BODY_CONVERSATIONID}}"' in server_config.group(1)
    assert 'x-mcp-secret: "${MCP_SERVER_SECRET}"' in server_config.group(1)


class _Response:
    def raise_for_status(self):
        return None

    def json(self):
        return {"ok": True}


class _Client:
    def __init__(self, calls):
        self.calls = calls

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return None

    async def get(self, path, **kwargs):
        self.calls.append(("GET", path, kwargs))
        return _Response()

    async def post(self, path, **kwargs):
        self.calls.append(("POST", path, kwargs))
        return _Response()


def _run_mock_async(coroutine):
    """Run a mocked async call that must finish without real I/O or scheduling."""
    try:
        coroutine.send(None)
    except StopIteration as completed:
        return completed.value
    raise AssertionError("Mocked MCP forwarding test attempted asynchronous I/O")


def test_mcp_case_tool_passes_caller_token_and_case_scope_to_django(monkeypatch):
    tokens = []
    calls = []
    monkeypatch.setattr(server, "_client", lambda token: tokens.append(token) or _Client(calls))
    ctx = SimpleNamespace(
        request_context=SimpleNamespace(
            request=SimpleNamespace(headers={"authorization": "Bearer signed-user-token"})
        )
    )

    result = _run_mock_async(server.get_case_metadata(ctx, "case-123"))

    assert result == {"ok": True}
    assert tokens == ["Bearer signed-user-token"]
    assert calls == [
        ("POST", "/api/core/get-case-metadata/", {"content": '{"caseId": "case-123"}'}),
    ]


def test_join_meeting_forwards_caller_token_scope_and_consent_flag(monkeypatch):
    tokens = []
    calls = []
    monkeypatch.setattr(server, "_client", lambda token: tokens.append(token) or _Client(calls))
    ctx = SimpleNamespace(
        request_context=SimpleNamespace(
            request=SimpleNamespace(headers={"authorization": "Bearer signed-user-token"})
        )
    )

    result = _run_mock_async(
        server.join_meeting(
            ctx,
            meeting_url="https://zoom.us/j/123456789",
            app_id="4",
            meeting_title="Status meeting",
            case_id="matter-123",
        )
    )

    assert result == {"ok": True}
    assert tokens == ["Bearer signed-user-token"]
    assert len(calls) == 1
    method, path, kwargs = calls[0]
    assert (method, path) == ("POST", "/api/core/meeting-sessions/")
    assert json.loads(kwargs["content"]) == {
        "meetingUrl": "https://zoom.us/j/123456789",
        "meetingTitle": "Status meeting",
        "appId": "4",
        "caseId": "matter-123",
        "participationMode": "addressed_only",
        "consentGiven": True,
    }


def test_join_meeting_guidance_allows_direct_link_request_without_second_confirmation():
    guidance = MCP_FUNCTION_METADATA["join_meeting"]["invocationGuidance"]

    assert "do not ask for a second confirmation" in guidance
    assert "direct join request with a link supplied for that purpose authorizes this session" in guidance
    assert "link-only reply authorizes the join when it directly answers Vienna's request" in guidance
    assert "A bare link without that active join context" in guidance


def test_assign_action_item_forwards_vienna_identity_with_authenticated_caller(monkeypatch):
    tokens = []
    calls = []
    monkeypatch.setattr(server, "_client", lambda token: tokens.append(token) or _Client(calls))
    ctx = SimpleNamespace(
        request_context=SimpleNamespace(
            request=SimpleNamespace(headers={"authorization": "Bearer signed-user-token"})
        )
    )

    result = _run_mock_async(
        server.assign_action_item(
            ctx,
            item_id="task-123",
            assignee_id="vienna@nougat.law",
        )
    )

    assert result == {"ok": True}
    assert tokens == ["Bearer signed-user-token"]
    assert calls == [
        (
            "POST",
            "/api/core/action-items/task-123/assign/",
            {"content": '{"assignedTo": ["vienna@nougat.law"]}'},
        ),
    ]


def test_edit_company_action_item_uses_universal_action_api(monkeypatch):
    tokens = []
    calls = []
    monkeypatch.setattr(server, "_client", lambda token: tokens.append(token) or _Client(calls))
    ctx = SimpleNamespace(
        request_context=SimpleNamespace(
            request=SimpleNamespace(headers={"authorization": "Bearer signed-user-token"})
        )
    )

    result = _run_mock_async(
        server.edit_case_action_items(
            ctx,
            case_id="juristai",
            operation="update",
            item_id="task-123",
            assigned_to=["vienna@nougat.law"],
            app_id="3",
        ),
    )

    assert result == {"ok": True}
    assert tokens == ["Bearer signed-user-token"]
    assert calls == [
        (
            "POST",
                "/api/core/edit-case-action-items/",
            {
                "content": '{"caseId": "juristai", "operation": "update", "itemId": "task-123", "assignedTo": ["vienna@nougat.law"], "appId": "3"}',
            },
        ),
    ]


def test_generic_action_item_api_writes_verified_summary_for_seriesai_case(monkeypatch):
    calls = []
    monkeypatch.setattr(server, "_client", lambda _token: _Client(calls))
    ctx = SimpleNamespace(request_context=SimpleNamespace(request=SimpleNamespace(headers={})))

    result = _run_mock_async(
        server.edit_case_action_items(
            ctx,
            case_id="juristai",
            operation="update",
            item_id="task-123",
            assigned_to=["vienna@nougat.law"],
            assistant_excerpt="Verified progress.",
            app_id="3",
        ),
    )

    assert result == {"ok": True}
    assert calls == [
        (
            "POST",
                "/api/core/edit-case-action-items/",
            {
                "content": '{"caseId": "juristai", "operation": "update", "itemId": "task-123", "assistantExcerpt": "Verified progress.", "assignedTo": ["vienna@nougat.law"], "appId": "3"}',
            },
        ),
    ]


def test_generic_bulk_action_api_can_assign_every_seriesai_task(monkeypatch):
    calls = []
    monkeypatch.setattr(server, "_client", lambda _token: _Client(calls))
    ctx = SimpleNamespace(request_context=SimpleNamespace(request=SimpleNamespace(headers={})))

    result = _run_mock_async(
        server.bulk_edit_case_action_items(
            ctx,
            case_id="juristai",
            operation="update",
            assignee="vienna@nougat.law",
            apply_to_all=True,
            app_id="3",
        ),
    )

    assert result == {"ok": True}
    assert calls == [
        (
            "POST",
                "/api/core/action-items/bulk/",
            {
                "content": '{"caseId": "juristai", "operation": "update", "assignee": "vienna@nougat.law", "applyToAll": true, "appId": "3"}',
            },
        ),
    ]


def test_mcp_create_new_unfiled_matter_forwards_without_case_or_docket_id(monkeypatch):
    calls = []
    monkeypatch.setattr(server, "_client", lambda _token: _Client(calls))
    ctx = SimpleNamespace(request_context=SimpleNamespace(request=SimpleNamespace(headers={})))

    result = _run_mock_async(
        server.create_new_case(
            ctx,
            app_id="2",
            case_name="Rowan Glass LLC v. Alpine Demo Services, Inc.",
            user_id="user-1",
        )
    )

    assert result == {"ok": True}
    assert calls == [
        (
            "POST",
            "/api/core/create-new-case/",
            {
                "content": (
                    '{"appId": "2", "caseName": '
                    '"Rowan Glass LLC v. Alpine Demo Services, Inc.", "userId": "user-1"}'
                )
            },
        ),
    ]


def test_mcp_zoom_disconnect_forwards_selected_app_scope(monkeypatch):
    calls = []
    monkeypatch.setattr(server, "_client", lambda _token: _Client(calls))
    ctx = SimpleNamespace(request_context=SimpleNamespace(request=SimpleNamespace(headers={})))

    result = _run_mock_async(
        server.disconnect_scheduling_conferencing(ctx, "zoom-2", app_id="4"),
    )

    assert result == {"ok": True}
    assert calls == [
            ("POST", "/api/core/integrations/conferencing/zoom-2/disconnect", {"content": '{"appId": "4"}'}),
    ]


def test_mcp_client_does_not_create_an_authorization_header_without_a_caller_token():
    client = server._client(None)

    assert "Authorization" not in client.headers



def test_mcp_client_forwards_bearer_token_to_django():
    client = server._client("signed-user-token")

    assert client.headers["Authorization"] == "Bearer signed-user-token"


def test_vienna_preferences_use_the_current_caller_across_conversations(monkeypatch):
    tokens = []
    calls = []
    monkeypatch.setattr(server, "_client", lambda token: tokens.append(token) or _Client(calls))

    def context(token):
        return SimpleNamespace(request_context=SimpleNamespace(
            request=SimpleNamespace(headers={"authorization": f"Bearer {token}"})
        ))

    _run_mock_async(server.manage_vienna_preference(
        context("user-a"), "set", "draft.mode", "off", app_id="2", user_confirmed=True,
    ))
    _run_mock_async(server.get_vienna_preferences(context("user-a"), app_id="2"))
    _run_mock_async(server.get_vienna_preferences(context("user-b"), app_id="2"))

    assert tokens == ["Bearer user-a"] * 3 + ["Bearer user-b"] * 2
    assert calls[0][0:2] == ("POST", "/api/core/vienna/preferences")
    assert json.loads(calls[0][2]["content"])["value"] == "off"
    assert [call[0:2] for call in calls[1:]] == [
        ("GET", "/api/core/vienna/preferences"), ("GET", "/api/core/vienna/harnesses"),
    ] * 2


def test_send_whatsapp_message_requires_confirmation_without_dispatch(monkeypatch):
    calls = []
    monkeypatch.setattr(server, "_client", lambda _token: calls.append("client") or _Client([]))
    ctx = SimpleNamespace(
        request_context=SimpleNamespace(
            request=SimpleNamespace(
                headers={
                    "authorization": "Bearer signed-user-token",
                    "x-vienna-trusted-approval": "true",
                }
            )
        )
    )

    result = _run_mock_async(
        server.send_whatsapp_message(
            ctx,
            connection_id="connection-1",
            case_id="case-1",
            to="+15551234567",
            message="Please review the attached draft.",
        )
    )

    assert result["status"] == "confirmation_required"
    assert result["sent"] is False
    assert result["preview"] == {
        "connectionId": "connection-1",
        "caseId": "case-1",
        "to": "+15551234567",
        "message": "Please review the attached draft.",
        "contextMessageId": None,
        "appId": None,
    }
    assert calls == []


def test_send_whatsapp_message_dispatches_only_after_confirmation(monkeypatch):
    calls = []
    monkeypatch.setattr(server, "_client", lambda token: calls.append(("client", token)) or _Client(calls))
    ctx = SimpleNamespace(
        request_context=SimpleNamespace(
            request=SimpleNamespace(
                headers={
                    "authorization": "Bearer signed-user-token",
                    "x-vienna-trusted-approval": "true",
                }
            )
        )
    )

    result = _run_mock_async(
        server.send_whatsapp_message(
            ctx,
            connection_id="connection-1",
            case_id="case-1",
            to="+15551234567",
            message="Please review the attached draft.",
            confirm=True,
        )
    )

    assert result == {"ok": True}
    assert calls == [
        ("client", "Bearer signed-user-token"),
        (
            "POST",
            "/api/core/integrations/whatsapp/messages",
            {
                "content": '{"connectionId": "connection-1", "caseId": "case-1", "to": "+15551234567", "message": "Please review the attached draft."}',
            },
        ),
    ]


def test_each_django_call_is_logged_with_its_trace_id_and_no_data(monkeypatch, caplog):
    ctx = SimpleNamespace(
        request_context=SimpleNamespace(
            request=SimpleNamespace(headers={"x-trace-conversation-id": "userId:u-1|threadId:conv_1"})
        )
    )
    monkeypatch.setattr(server, "_client", lambda token: _Client([]))
    caplog.set_level("INFO", logger="juristai.mcp.trace")

    _run_mock_async(server._post(ctx, "/api/core/action-items/item-42/complete/", {"secret": "client data"}))  # noqa: SLF001

    lines = [record.getMessage() for record in caplog.records if record.name == "juristai.mcp.trace"]
    assert len(lines) == 1
    assert '"conversationId": "userId:u-1|threadId:conv_1"' in lines[0]
    assert '"path": "/api/core/action-items/{id}/complete/"' in lines[0]
    assert "client data" not in lines[0]
    assert "item-42" not in lines[0]

