import json
import logging

import pytest

from tornado.httpclient import AsyncHTTPClient
from tornado.httpserver import HTTPServer
from tornado.netutil import bind_sockets
from tornado.web import Application

from qtoggleserver.core import api as core_api
from qtoggleserver.web.base import APIHandler


async def refused(request, thing_id, params):
    raise core_api.APIError(400, "invalid-field", field="params.port")


async def crashed(request, thing_id, params):
    raise RuntimeError("oops")


class Handler(APIHandler):
    async def prepare(self):
        pass  # no authentication

    async def patch(self, name):
        await self.call_api_func({"refused": refused, "crashed": crashed}[name], thing_id="thing1")


class TestCallAPIFunc:
    @pytest.fixture
    async def call(self, caplog):
        sockets = bind_sockets(0, "127.0.0.1")
        server = HTTPServer(Application([("/(.*)", Handler)]))
        server.add_sockets(sockets)

        async def call_(name):
            url = f"http://127.0.0.1:{sockets[0].getsockname()[1]}/{name}"
            body = json.dumps({"params": {"password": "s3cret"}})
            headers = {"Content-Type": "application/json"}
            with caplog.at_level(logging.DEBUG):
                response = await AsyncHTTPClient().fetch(
                    url, method="PATCH", body=body, headers=headers, raise_error=False
                )
            return response.code, [r for r in caplog.records if r.name == "qtoggleserver.web.base"]

        yield call_
        server.stop()

    async def test_refused(self, call, caplog):
        """A refused call is logged once, with what is wrong, but without the body."""

        code, (record,) = await call("refused")
        assert code == 400
        assert (record.levelname, record.exc_info) == ("ERROR", None)
        for text in ("refused", "invalid-field", "params.port", "thing1"):
            assert text in record.getMessage()
        assert "s3cret" not in caplog.text

    async def test_crashed(self, call, caplog):
        """An unexpected error is logged with its stack trace, but without the body."""

        code, (record,) = await call("crashed")
        assert code == 500
        assert record.exc_info
        assert "thing1" in record.getMessage()
        assert "s3cret" not in caplog.text
