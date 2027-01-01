import asyncio
import importlib.util
from pathlib import Path

import pytest


MODULE_PATH = Path(__file__).with_name("server.py")
SPEC = importlib.util.spec_from_file_location("chatbot_mcp_server_metrics_scope_test", MODULE_PATH)
server = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(server)


@pytest.mark.parametrize("kind", ["sales", "marketing", "analytics"])
def test_company_metrics_send_the_case_id_the_views_read(monkeypatch, kind):
    # The Django views scope by caseId only; without it every call is a 400.
    async def fake_get(_ctx, path, params):
        return {"path": path, **params}

    monkeypatch.setattr(server, "_get", fake_get)

    sent = asyncio.run(getattr(server, f"get_seriesai_{kind}_metrics")(object(), "juristai", "4"))

    assert sent["path"] == f"/api/metrics/{kind}/"
    assert sent["caseId"] == "juristai"
