import pytest

from mcp_server import server


def _run_immediate(coroutine):
    try:
        coroutine.send(None)
    except StopIteration as completed:
        return completed.value
    finally:
        coroutine.close()
    raise AssertionError("Expected the mocked contact mutation to complete immediately")


def test_update_case_individual_previews_then_uses_authenticated_scoped_mutation(monkeypatch):
    calls = []
    updated = {"email": "person@example.com", "displayName": "Updated Person", "caseIds": ["case-a", "case-b"]}

    async def fake_post(ctx, path, body):
        calls.append((ctx, path, body))
        return {"data": {"upsertEmailIndividual": {"emailIndividual": updated}}}

    monkeypatch.setattr(server, "_post", fake_post)
    context = object()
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

    result = _run_immediate(server.update_case_individual(context, **arguments, confirm=True))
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
    context = object()

    preview = _run_immediate(
        server.delete_case_individual(context, case_id="case-a", app_id="2", email=" Person@Example.com ")
    )
    assert preview["status"] == "confirmation_required"
    assert "Other case and integration links will be preserved" in preview["message"]
    assert calls == []

    result = _run_immediate(
        server.delete_case_individual(
            context, case_id="case-a", app_id="2", email=" Person@Example.com ", confirm=True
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
        raise AssertionError("Invalid contact importance must not reach Django")

    monkeypatch.setattr(server, "_post", unexpected_post)
    with pytest.raises(ValueError, match="integer from 1 to 5"):
        _run_immediate(
            server.update_case_individual(
                object(), case_id="case-a", app_id="2", email="person@example.com",
                case_importance_ranking=ranking, confirm=True,
            )
        )
