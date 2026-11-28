"""The production MCP sidecar must expose and execute calendar itineraries as a batch."""

import mcp_server.server as server


def _run(coroutine):
    try:
        return coroutine.send(None)
    except StopIteration as completed:
        return completed.value
    coroutine.close()
    raise AssertionError("Mocked MCP calendar call unexpectedly suspended")


def test_add_calendar_events_writes_every_entry_and_reports_partial_failure(monkeypatch):
    events = [
        {
            "title": f"Summit itinerary entry {index}",
            "startAt": f"2026-11-{index + 10:02d}T10:00:00",
            "timeZone": "America/Phoenix" if index == 3 else "America/New_York",
            "endAt": f"2026-11-{index + 10:02d}T11:00:00",
            "location": f"Summit location {index}",
            "description": f"Agenda item {index}",
            "integrationId": "calendar-1",
        }
        for index in range(1, 11)
    ]
    calls = []

    async def fake_post(ctx, path, body):
        calls.append((ctx, path, body))
        if body["title"] == "Summit itinerary entry 5":
            raise RuntimeError("provider response may contain sensitive data")
        return {"status": "created", "eventId": body["title"]}

    monkeypatch.setattr(server, "_post", fake_post)
    ctx = object()

    result = _run(server.add_calendar_events(ctx, "4", events))

    assert result["status"] == "partial"
    assert result["createdCount"] == 9
    assert result["failedCount"] == 1
    assert len(calls) == 10
    assert all(path == "/api/core/integrations/calendar/events" for _, path, _ in calls)
    assert [body["title"] for _, _, body in calls] == [event["title"] for event in events]
    assert calls[2][2]["timeZone"] == "America/Phoenix"
    assert calls[2][2]["location"] == "Summit location 3"
    assert calls[4][2]["integrationId"] == "calendar-1"
    assert result["results"][4] == {
        "index": 5,
        "title": "Summit itinerary entry 5",
        "status": "failed",
        "errorCode": "calendar_write_failed",
    }
    assert result["results"][5]["status"] == "created"
    assert "sensitive" not in repr(result)


def test_add_calendar_events_rejects_invalid_items_without_writing(monkeypatch):
    calls = []
    monkeypatch.setattr(server, "_post", lambda *_args, **_kwargs: calls.append(True))

    result = _run(
        server.add_calendar_events(
            object(),
            "4",
            [
                {"title": "No date"},
                {"title": "Bad location", "startAt": "2026-11-12T10:00:00", "timeZone": "America/Phoenix", "location": 42},
            ],
        )
    )

    assert result["status"] == "failed"
    assert result["createdCount"] == 0
    assert result["failedCount"] == 2
    assert [item["errorCode"] for item in result["results"]] == ["invalid_event", "invalid_event"]
    assert calls == []


def test_add_calendar_events_schema_exposes_batch_event_fields():
    tool = next(
        item
        for item in server.mcp._tool_manager.list_tools()  # noqa: SLF001 - verify the public MCP schema.
        if item.name == "add_calendar_events"
    )
    schema = tool.model_dump()["parameters"]
    event_ref = schema["properties"]["events"]["items"]["$ref"]
    definition_name = event_ref.rsplit("/", 1)[-1]
    event_schema = schema["$defs"][definition_name]

    assert schema["required"] == ["app_id", "events"]
    assert {"title", "startAt", "timeZone"} <= set(event_schema["required"])
    assert {"endAt", "description", "integrationId", "location"} <= set(event_schema["properties"])
