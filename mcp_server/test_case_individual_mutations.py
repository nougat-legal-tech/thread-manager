from types import SimpleNamespace

import pytest

from mcp_server import server

ASYNC_COMPLETION_EXPECTED = "Expected the mocked contact mutation to complete immediately"
INVALID_IMPORTANCE_EXPECTED = "Invalid contact importance must not reach Django"


def _run_immediate(coroutine):
    try:
        coroutine.send(None)
    except StopIteration as completed:
        return completed.value
    finally:
        coroutine.close()
    raise AssertionError(ASYNC_COMPLETION_EXPECTED)


def _context(*, trusted_approval=False):
    headers = {"x-vienna-trusted-approval": "true"} if trusted_approval else {}
    return SimpleNamespace(request_context=SimpleNamespace(request=SimpleNamespace(headers=headers)))


def test_update_case_individual_previews_then_uses_authenticated_scoped_mutation(monkeypatch):
    calls = []
    updated = {"email": "person@example.com", "displayName": "Updated Person", "caseIds": ["case-a", "case-b"]}

    async def fake_post(ctx, path, body):
        calls.append((ctx, path, body))
        return {"data": {"upsertEmailIndividual": {"emailIndividual": updated}}}

    monkeypatch.setattr(server, "_post", fake_post)
    context = _context()
    arguments = {
        "case_id": "case-a",
        "app_id": "2",
        "email": " Person@Example.com ",
        "display_name": "Updated Person",
        "counsel_for": ["Acme"],
    }

    preview = _run_immediate(server.update_case_individual(context, **arguments))
    assert preview["status"] == "confirmation_required"
    assert preview["changes"] == {"displayName": "Updated Person", "counselFor": ["Acme"]}
    assert calls == []

    result = _run_immediate(
        server.update_case_individual(_context(trusted_approval=True), **arguments, confirm=True)
    )
    assert result == {"status": "updated", "caseId": "case-a", "appId": "2", "individual": updated}
    assert len(calls) == 1
    _, path, body = calls[0]
    assert path == "/api/core/graphql/"
    assert body["operationName"] == "UpsertEmailIndividual"
    assert body["variables"] == {
        "caseId": "case-a",
        "input": {
            "appId": "2",
            "caseId": "case-a",
            "email": "person@example.com",
            "displayName": "Updated Person",
            "counselFor": ["Acme"],
        },
    }
    assert "userId" not in body["variables"]["input"]
    assert "caseIds" not in body["variables"]["input"]


def test_delete_case_individual_previews_then_removes_only_case_membership(monkeypatch):
    calls = []

    async def fake_post(ctx, path, body):
        calls.append((ctx, path, body))
        return {"data": {"deleteEmailIndividual": {"success": True}}}

    monkeypatch.setattr(server, "_post", fake_post)
    context = _context()

    preview = _run_immediate(
        server.delete_case_individual(context, case_id="case-a", app_id="2", email=" Person@Example.com ")
    )
    assert preview["status"] == "confirmation_required"
    assert "Other case and integration links will be preserved" in preview["message"]
    assert calls == []

    result = _run_immediate(
        server.delete_case_individual(
            _context(trusted_approval=True),
            case_id="case-a", app_id="2", email=" Person@Example.com ", confirm=True,
        )
    )
    assert result == {
        "status": "removed",
        "caseId": "case-a",
        "appId": "2",
        "email": "person@example.com",
        "caseMembershipRemoved": True,
    }
    assert len(calls) == 1
    _, path, body = calls[0]
    assert path == "/api/core/graphql/"
    assert body["operationName"] == "DeleteEmailIndividual"
    assert body["variables"] == {"appId": "2", "email": "person@example.com", "caseId": "case-a"}
    assert "userId" not in body["variables"]


@pytest.mark.parametrize("ranking", [0, 6])
def test_update_case_individual_rejects_invalid_importance_before_mutation(monkeypatch, ranking):
    async def unexpected_post(*_args, **_kwargs):
        raise AssertionError(INVALID_IMPORTANCE_EXPECTED)

    monkeypatch.setattr(server, "_post", unexpected_post)
    with pytest.raises(ValueError, match="integer from 1 to 5"):
        _run_immediate(
            server.update_case_individual(
                _context(trusted_approval=True),
                case_id="case-a",
                app_id="2",
                email="person@example.com",
                case_importance_ranking=ranking,
                confirm=True,
            )
        )


@pytest.mark.parametrize("name", ["update_case_individual", "delete_case_individual"])
def test_model_confirmation_argument_without_trusted_harness_header_is_rejected(monkeypatch, name):
    async def unexpected_post(*_args, **_kwargs):
        raise AssertionError("Untrusted contact mutation must not reach Django")

    monkeypatch.setattr(server, "_post", unexpected_post)
    with pytest.raises(ValueError, match="needs the person's own confirmation"):
        if name == "update_case_individual":
            _run_immediate(
                server.update_case_individual(
                    _context(), case_id="case-a", app_id="2", email="person@example.com",
                    display_name="Updated", confirm=True,
                )
            )
        else:
            _run_immediate(
                server.delete_case_individual(
                    _context(), case_id="case-a", app_id="2", email="person@example.com", confirm=True,
                )
            )


def test_contact_mutations_are_mcp_callable_map_records_with_trusted_scope_and_confirmation():
    registered = {
        tool.name: tool
        for tool in server.mcp._tool_manager.list_tools()  # noqa: SLF001 - verify registered MCP surface.
    }
    names = ("update_case_individual", "delete_case_individual")
    records = server.universal_function_records(
        [
            {"name": name, "description": registered[name].description, "inputSchema": registered[name].parameters}
            for name in names
        ],
        include_chat_run_records=True,
    )
    records = {record["name"]: record for record in records}

    for name in names:
        record = records[name]
        assert record["mcpCallable"] is True
        assert {"mcp", "chat_proxy", "intent_handler"} <= set(record["surfaces"])
        assert record["requiresCaseId"] is True
        assert record["mutatesState"] is True
        assert record["requiresExplicitConfirmation"] is True
        assert record["trustedScopeBindings"] == {"case_id": "caseId", "app_id": "appId"}
        assert record["dispatchTargetsBySurface"]["mcp"] == {
            "transport": "django_mcp",
            "operation": name,
        }
