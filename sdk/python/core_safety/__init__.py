"""Standard-library clients and optional application adapters."""

import asyncio
import json
from urllib.request import Request, urlopen


class CoreSafetyClient:
    def __init__(self, base_url="http://localhost:8787", timeout=15):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def _post(self, path, payload):
        request = Request(
            self.base_url + "/v1/" + path,
            data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json"},
        )
        with urlopen(request, timeout=self.timeout) as response:
            return json.load(response)

    def moderate(self, value):
        return self._post("moderate", {"prompt": value} if isinstance(value, str) else value)

    def evaluate(self, value):
        return self._post("evaluate", {"prompt": value} if isinstance(value, str) else value)

    def openai_moderations(self, value, model="core-safety"):
        return self._post("moderations", {"input": value, "model": model})


class AsyncCoreSafetyClient:
    def __init__(self, *args, **kwargs):
        self.client = CoreSafetyClient(*args, **kwargs)

    async def moderate(self, value):
        return await asyncio.to_thread(self.client.moderate, value)

    async def evaluate(self, value):
        return await asyncio.to_thread(self.client.evaluate, value)

    async def openai_moderations(self, value, model="core-safety"):
        return await asyncio.to_thread(self.client.openai_moderations, value, model)


def fastapi_middleware(client):
    from fastapi.responses import JSONResponse

    async def moderate_request(request, call_next):
        body = await request.body()
        if body:
            decision = await client.moderate(body.decode())
            if not decision["allowed"]:
                return JSONResponse(decision, status_code=403)
        return await call_next(request)

    return moderate_request


async def screen_mcp_tool(client, name, arguments, invoke, description=""):
    request = dict(name=name, arguments=arguments, description=description,
                   direction="tool", untrusted=True)
    decision = await client.moderate(request)
    if not decision["allowed"]:
        raise PermissionError(decision["reason"])
    result = await invoke()
    decision = await client.moderate(dict(response=result, untrusted=True))
    if not decision["allowed"]:
        raise PermissionError(decision["reason"])
    return result
