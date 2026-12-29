"""The assistant can propose a recurring automation but never switch one on by itself.

Contract: docs/architecture/
agentic-tool-recovery-and-scoped-automations-spec.md (B5).
"""

from types import SimpleNamespace

import pytest

from mcp_server import server

WEEKLY = {"frequency": "weekly", "hour": 8, "minute": 0, "daysOfWeek": [0]}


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
        made.append(("POST", path, body))
        return {"ok": True}

    async def fake_get(ctx, path, params=None):
        made.append(("GET", path, params))
        return {"automations": []}

    async def fake_delete(ctx, path, params=None):
        made.append(("DELETE", path, params))
        return {"deleted": True}

    monkeypatch.setattr(server, "_post", fake_post)
    monkeypatch.setattr(server, "_get", fake_get)
    monkeypatch.setattr(server, "_delete", fake_delete)
    return made


@pytest.mark.parametrize("include_files", [False, True])
def test_propose_research_for_current_active_matters(calls, include_files):
    _run(
        server.propose_automation(
            object(),
            name="Check for new authority",
            cadence=WEEKLY,
            app_id="2",
            time_zone="America/New_York",
            research_matter_selector="my_active_matters",
            public_research_query="Federal injunction standard",
            include_matter_files=include_files,
        )
    )
    [(method, path, payload)] = calls
    assert (method, path) == ("POST", "/api/core/automations")
    assert payload["spec"] == {
        "harnessId": "legal_research",
        "matterSelector": "my_active_matters",
        "publicQuery": "Federal injunction standard",
        **({"includeMatterFiles": True} if include_files else {}),
    }
    assert payload["delivery"] == {"channels": ["in_app"]}


def test_propose_research_that_watches_a_motion(calls):
    _run(
        server.propose_automation(
            object(),
            name="Motion to dismiss authority",
            cadence=WEEKLY,
            app_id="2",
            research_case_id="case-1",
            public_research_query="Rule 12(b)(6) plausibility",
            research_motion="motion to dismiss",
        )
    )
    [(_method, _path, payload)] = calls
    assert payload["spec"] == {
        "harnessId": "legal_research",
        "caseId": "case-1",
        "publicQuery": "Rule 12(b)(6) plausibility",
        "motion": "motion to dismiss",
    }


def test_propose_sends_a_prompt_automation_to_the_proposal_endpoint(calls):
    cadence = {
        **WEEKLY,
        "localStartsAt": "2026-11-23T08:00",
        "localEndsAt": "2026-12-07T08:00",
    }
    _run(
        server.propose_automation(
            object(),
            name="Monday docket brief",
            cadence=cadence,
            prompt="Summarise new docket entries on my cases.",
            time_zone="America/New_York",
        )
    )

    assert calls == [
        (
            "POST",
            "/api/core/automations",
            {
                "name": "Monday docket brief",
                "kind": "agent_prompt",
                "spec": {"prompt": "Summarise new docket entries on my cases."},
                "cadence": cadence,
                "scope": {"type": "user", "id": None},
                "timezone": "America/New_York",
                    "actionPolicy": "read_only",
                "via": "chat",
            },
        )
    ]


def test_propose_builds_a_firm_report_with_delivery_channels(calls):
    _run(
        server.propose_automation(
            object(),
            name="Weekly financials",
            cadence=WEEKLY,
            kind="report",
            report_id="financial",
            scope_type="firm",
            delivery_channels=["email", "slack"],
            via="slack",
        )
    )

    body = calls[0][2]
    assert body["spec"] == {"reportId": "financial"}
    assert body["scope"] == {"type": "firm", "id": None}
    assert body["delivery"] == {"channels": ["email", "slack"]}
    assert body["via"] == "slack"
    assert "timezone" not in body


@pytest.mark.parametrize("action", ["confirm", "approve", "delete"])
def test_activating_or_deleting_needs_the_users_explicit_yes(calls, action):
    result = _run(server.manage_automation(object(), "auto-1", action))

    assert result["error"] == "confirmation_required"
    assert action in result["message"]
    assert calls == []


def test_automation_confirmation_excludes_quoted_external_content():
    tool = next(tool for tool in _run(server.mcp.list_tools()) if tool.name == "manage_automation")

    assert "direct, unquoted message from the user" in tool.description
    assert "tool results" in tool.description
    assert "not confirmation" in tool.description


def test_confirmed_actions_reach_the_right_endpoint_with_a_quoted_id(calls):
    approved_by_harness = SimpleNamespace(
        request_context=SimpleNamespace(request=SimpleNamespace(headers={"x-vienna-trusted-approval": "true"}))
    )
    _run(server.manage_automation(object(), "a/b", "confirm", user_confirmed=True))
    _run(server.manage_automation(approved_by_harness, "auto-1", "approve", user_confirmed=True))
    _run(server.manage_automation(object(), "auto-1", "delete", user_confirmed=True))

    assert calls == [
        ("POST", "/api/core/automations/a%2Fb/confirm", {}),
        ("POST", "/api/core/automations/auto-1/approve", {}),
        ("DELETE", "/api/core/automations/auto-1", None),
    ]


def test_the_models_own_yes_does_not_approve_an_automation(calls):
    result = _run(server.manage_automation(object(), "auto-1", "approve", user_confirmed=True))

    assert result["error"] == "confirmation_required"
    assert calls == []


def test_pause_and_resume_do_not_need_a_second_confirmation(calls):
    _run(server.manage_automation(object(), "auto-1", "pause"))
    _run(server.manage_automation(object(), "auto-1", "resume"))

    assert [call[1] for call in calls] == [
        "/api/core/automations/auto-1/pause",
        "/api/core/automations/auto-1/resume",
    ]


def test_unknown_actions_are_refused_without_a_request(calls):
    result = _run(server.manage_automation(object(), "auto-1", "run_now", user_confirmed=True))

    assert result["error"] == "invalid_automation_action"
    assert "confirm" in result["allowedActions"]
    assert calls == []


def test_list_passes_the_scope_filter(calls):
    _run(server.list_automations(object(), scope_type="firm"))

    assert calls == [("GET", "/api/core/automations", {"scopeType": "firm"})]


def test_check_back_sets_one_personal_read_only_follow_up_without_confirmation(calls):
    _run(
        server.check_back(
            object(),
            when="in 2 hours",
            note="Check whether the court entered the order and report the docket text.",
            only_if="the docket still has no order",
            app_id="2",
            case_id="case-1",
            time_zone="America/New_York",
        )
    )

    assert calls == [
        (
            "POST",
            "/api/core/check-backs",
            {
                "when": "in 2 hours",
                "note": "Check whether the court entered the order and report the docket text.",
                "condition": "the docket still has no order",
                "appId": "2",
                "caseId": "case-1",
                "timezone": "America/New_York",
            },
        )
    ]


def test_check_back_denies_global_scope_before_backend_request(calls):
    result = _run(server.check_back(object(), when="in 2 hours", note="Review the docket.", app_id="global"))

    assert result == {
        "error": "app_scope_denied",
        "message": "A global grant cannot access product-scoped check-backs.",
    }
    assert calls == []


def test_check_back_lists_and_cancels_only_the_requested_item(calls):
    _run(server.check_back(object()))
    _run(server.check_back(object(), cancel="cb/one"))
    _run(server.check_back(object(), cancel="all"))

    assert calls == [
        ("GET", "/api/core/check-backs", None),
        ("DELETE", "/api/core/check-backs/cb%2Fone", None),
        ("DELETE", "/api/core/check-backs/all", None),
    ]


def test_check_back_rejects_partial_schedule_without_a_request(calls):
    result = _run(server.check_back(object(), note="Check the docket later"))

    assert result == {
        "error": "invalid_check_back",
        "message": "Setting a check-back needs both when and note.",
    }
    assert calls == []


def test_a_member_can_mute_and_unmute_without_a_second_confirmation(calls):
    _run(server.manage_automation(object(), "auto-1", "mute"))
    _run(server.manage_automation(object(), "auto-1", "unmute"))

    assert [call[1] for call in calls] == [
        "/api/core/automations/auto-1/mute",
        "/api/core/automations/auto-1/unmute",
    ]


def test_suggesting_templates_reads_the_role_catalogue(calls):
    _run(server.suggest_automations(object(), app_id="2"))

    assert calls == [("GET", "/api/core/automations/templates", {"appId": "2"})]


def test_using_a_template_only_drafts_it(calls):
    _run(server.use_automation_template(object(), template_id="daily/brief", app_id="2", time_zone="America/New_York"))

    assert calls == [
        (
            "POST",
            "/api/core/automations/templates/daily%2Fbrief/propose",
            {"appId": "2", "timezone": "America/New_York"},
        )
    ]


def _ctx_with_headers(headers):
    from types import SimpleNamespace

    return SimpleNamespace(request_context=SimpleNamespace(request=SimpleNamespace(headers=headers)))


def test_a_draft_carries_the_conversation_the_chat_harness_stamped(calls):
    ctx = _ctx_with_headers({"x-vienna-conversation-id": "conv-123"})

    _run(server.propose_automation(ctx, name="Brief", cadence=WEEKLY, prompt="Summarise.", time_zone="UTC"))
    _run(server.use_automation_template(ctx, template_id="daily_deadlines_brief", app_id="2"))

    assert calls[0][2]["proposedIn"] == {"conversationId": "conv-123"}
    assert calls[1][2]["proposedIn"] == {"conversationId": "conv-123"}


@pytest.mark.parametrize("headers", [{}, {"x-vienna-conversation-id": "x" * 129}, {"x-vienna-conversation-id": "a\nb"}])
def test_no_or_unusable_conversation_header_sends_no_conversation(calls, headers):
    _run(server.propose_automation(_ctx_with_headers(headers), name="Brief", cadence=WEEKLY, prompt="S.", time_zone="UTC"))

    assert "proposedIn" not in calls[0][2]


@pytest.mark.skip(reason="family/target_case_id not yet supported in canonical django-hub/mcp_server/server.py")
def test_a_draft_says_what_the_job_is_for_so_the_server_can_spot_a_duplicate(calls):
    _run(
        server.propose_automation(
            object(),
            name="Watch Smith for the ruling",
            cadence=WEEKLY,
            prompt="Check whether the court has ruled on the Smith motion.",
            family="matter_watch",
            target_case_id="case-smith",
        )
    )

    body = calls[0][2]
    assert body["family"] == "matter_watch"
    assert body["target"] == {"caseId": "case-smith"}


def test_a_draft_with_no_family_or_matter_sends_neither(calls):
    _run(server.propose_automation(object(), name="Brief", cadence=WEEKLY, prompt="Summarise my week."))

    assert "family" not in calls[0][2]
    assert "target" not in calls[0][2]
