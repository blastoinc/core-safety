import asyncio
import io
import json
from unittest.mock import AsyncMock, patch

import pytest
from core_safety import CoreSafetyClient, AsyncCoreSafetyClient, screen_mcp_tool


@pytest.mark.parametrize("method", ["moderate", "evaluate", "openai_moderations"])
def test_clients(method):
    with patch("core_safety.urlopen", side_effect=lambda *a, **k: io.BytesIO(b'{"allowed":true}')) as call:
        assert getattr(CoreSafetyClient(), method)("hello")["allowed"]
        assert asyncio.run(getattr(AsyncCoreSafetyClient(), method)("hello"))["allowed"]
        assert "hello" in json.loads(call.call_args.args[0].data).values()


def test_mcp():
    client = AsyncMock()
    client.moderate.return_value = {"allowed": False, "reason": "blocked"}
    invoke = AsyncMock()
    with pytest.raises(PermissionError):
        asyncio.run(screen_mcp_tool(client, "read", {}, invoke))
    invoke.assert_not_called()
