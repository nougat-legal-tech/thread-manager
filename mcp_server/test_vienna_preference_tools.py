"""The assistant can read Vienna settings but saves a change only after an explicit yes."""

import pytest

from mcp_server import server

PREFS = "/api/core/vienna/preferences"


def _run(coroutine):
    try:
        yielded = coroutine.send(None)
    except StopIteration as completed:
        return completed.value
    coroutine.close()
    message = f"Mocked MCP operation unexpectedly suspended: {yielded!r}"
    raise AssertionError(message)


@pytest.fixture
def calls(monkeypatch):
    made = []

    async def fake_post(ctx, path, body):
        made.append((path, body))
        return {"ok": True}

    async def fake_get(ctx, path, params=None):
        made.append((path, params))
        return {"ok": True}

    monkeypatch.setattr(server, "_post", fake_post)
    monkeypatch.setattr(server, "_get", fake_get)
    return made


def test_reading_returns_settings_and_the_allowed_values(calls):
    _run(server.get_vienna_preferences(object(), app_id="2", case_id="case-1"))
    assert calls == [(PREFS, {"appId": "2", "caseId": "case-1"}), ("/api/core/vienna/harnesses", None)]


def test_preference_tool_explains_registry_controls_and_stage_confirmation():
    tool = next(tool for tool in _run(server.mcp.list_tools()) if tool.name == "manage_vienna_preference")
    assert "supportedControls" in tool.description
    assert "do not invent stages or controls" in tool.description
    assert "active and suppressed stages" in tool.description


def test_unconfirmed_set_only_previews(calls):
    result = _run(server.manage_vienna_preference(object(), "set", "draft.mode", "off", app_id="2"))
    assert result["error"] == "confirmation_required"
    assert [body["action"] for _, body in calls] == ["preview"]


@pytest.mark.parametrize("action", ["reset", "forget", "undo"])
def test_other_unconfirmed_changes_call_nothing(calls, action):
    result = _run(server.manage_vienna_preference(object(), action, "draft.mode"))
    assert result["error"] == "confirmation_required"
    assert calls == []


def test_confirmed_set_is_saved_as_a_chat_choice(calls):
    _run(
        server.manage_vienna_preference(
            object(),
            "set",
            "draft.mode",
            "off",
            app_id="2",
            case_id="case-1",
            expected_revision=0,
            user_confirmed=True,
        )
    )
    assert calls == [
        (
            PREFS,
            {
                "action": "set",
                "key": "draft.mode",
                "scope": "account",
                "appId": "2",
                "expectedRevision": 0,
                "sourceSurface": "chat",
                "value": "off",
            },
        )
    ]


def test_temporary_choice_previews_and_saves_expiration(calls):
    kwargs = {"scope": "sub_harness", "sub_harness": "email_drafting", "expires_at": "2099-12-03T16:30:00Z"}
    _run(server.manage_vienna_preference(object(), "set", "draft.mode", "off", **kwargs))
    _run(server.manage_vienna_preference(object(), "set", "draft.mode", "off", user_confirmed=True, **kwargs))
    assert [body["action"] for _, body in calls] == ["preview", "set"]
    assert all(body["expiresAt"] == kwargs["expires_at"] for _, body in calls)


def test_matter_scope_sends_the_matter(calls):
    _run(
        server.manage_vienna_preference(
            object(), "reset", "draft.mode", scope="matter", app_id="2", case_id="case-1", user_confirmed=True
        )
    )
    assert calls[0][1]["caseId"] == "case-1"


def test_sub_harness_scope_is_previewed_then_saved_for_that_workflow(calls):
    result = _run(server.manage_vienna_preference(
        object(),
        "set",
        "draft.mode",
        "off",
        scope="sub_harness",
        app_id="2",
        sub_harness="email_drafting",
        expected_revision=4,
    ))
    assert result["error"] == "confirmation_required"
    assert calls[0][1]["action"] == "preview"
    assert calls[0][1]["scope"] == "sub_harness"
    assert calls[0][1]["subHarness"] == "email_drafting"
    calls.clear()

    _run(server.manage_vienna_preference(
        object(),
        "set",
        "draft.mode",
        "off",
        scope="sub_harness",
        app_id="2",
        sub_harness="email_drafting",
        expected_revision=4,
        user_confirmed=True,
    ))

    assert calls[0][1] == {
        "action": "set",
        "key": "draft.mode",
        "scope": "sub_harness",
        "appId": "2",
        "subHarness": "email_drafting",
        "expectedRevision": 4,
        "sourceSurface": "chat",
        "value": "off",
    }


def test_chat_cannot_change_firm_rules_or_unknown_actions(calls):
    for kwargs in ({"action": "set", "scope": "firm_policy"}, {"action": "require"}):
        result = _run(server.manage_vienna_preference(object(), key="draft.mode", user_confirmed=True, **kwargs))
        assert "error" in result
    result = _run(server.manage_vienna_default_job(object(), "job", "require", user_confirmed=True))
    assert result["error"] == "invalid_default_job_action"
    assert calls == []


def test_built_in_job_needs_a_yes_and_escapes_the_id(calls):
    assert _run(server.manage_vienna_default_job(object(), "a/b", "pause"))["error"] == "confirmation_required"
    assert calls == []
    _run(server.manage_vienna_default_job(object(), "a/b", "pause", user_confirmed=True))
    assert calls == [("/api/core/vienna/defaults/a%2Fb/pause", {})]


def test_built_in_job_override_previews_then_saves_the_confirmed_revision(calls, monkeypatch):
    async def fake_post(_ctx, path, body):
        calls.append((path, dict(body)))
        if path.endswith("/preview_override"):
            return {"builtIn": {"revision": 7}, "outputOverrides": body["outputOverrides"]}
        return {"ok": True}

    monkeypatch.setattr(server, "_post", fake_post)
    kwargs = {
        "app_id": "2",
        "output_overrides": {"draft.mode": "off"},
        "expected_revision": 6,
    }
    preview = _run(
        server.manage_vienna_default_job(object(), "builtin.nightly_email_drafts", "override", **kwargs)
    )
    assert preview["error"] == "confirmation_required"
    assert preview["preview"]["outputOverrides"] == {"draft.mode": "off"}
    assert calls == [
        (
            "/api/core/vienna/defaults/builtin.nightly_email_drafts/preview_override",
            {"appId": "2", "outputOverrides": {"draft.mode": "off"}, "expectedRevision": 6},
        )
    ]

    calls.clear()
    saved = _run(
        server.manage_vienna_default_job(
            object(), "builtin.nightly_email_drafts", "override", user_confirmed=True, **kwargs
        )
    )
    assert saved == {"ok": True}
    assert calls == [
        (
            "/api/core/vienna/defaults/builtin.nightly_email_drafts/preview_override",
            {"appId": "2", "outputOverrides": {"draft.mode": "off"}, "expectedRevision": 6},
        ),
        (
            "/api/core/vienna/defaults/builtin.nightly_email_drafts/override",
            {"appId": "2", "outputOverrides": {"draft.mode": "off"}, "expectedRevision": 7},
        ),
    ]


def test_a_global_grant_is_refused(calls):
    results = [
        _run(server.get_vienna_preferences(object(), app_id="global")),
        _run(server.manage_vienna_preference(object(), "reset", "draft.mode", app_id="global", user_confirmed=True)),
        _run(server.manage_vienna_default_job(object(), "job", "pause", app_id="global", user_confirmed=True)),
    ]
    assert {result["error"] for result in results} == {"app_scope_denied"}
    assert calls == []


def test_a_suggestion_is_posted_as_chat_and_only_for_personal_scopes(calls):
    result = _run(server.suggest_vienna_preference(object(), "draft.mode", "off", 2, "Asked twice", scope="firm_policy"))
    assert result["error"] == "invalid_preference_scope"
    _run(server.suggest_vienna_preference(object(), "draft.mode", "off", 2, "Asked twice", case_id="case-1"))
    [(path, body)] = calls
    assert path == f"{PREFS}/suggestions"
    assert body["sourceSurface"] == "chat"
    assert "caseId" not in body
