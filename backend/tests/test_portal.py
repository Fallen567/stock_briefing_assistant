from pathlib import Path

import httpx
import pytest

from app.data.base import IndexConstituent, IndexSnapshot
from app.data.psx_portal import PortalError, PsxPortalClient, USER_AGENT

FX = Path(__file__).parent / "fixtures"


class FakeClock:
    """Time only moves when the client 'sleeps', so spacing tests are instant and exact."""

    def __init__(self):
        self.now = 1000.0
        self.sleeps: list[float] = []

    def time(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


def make_client(handler, **kw):
    clock = FakeClock()
    http = httpx.Client(transport=httpx.MockTransport(handler), headers={"User-Agent": USER_AGENT})
    client = PsxPortalClient(client=http, sleep=clock.sleep, clock=clock.time, **kw)
    return client, clock


def serve_fixtures(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if path == "/company/OGDC":
        return httpx.Response(200, content=(FX / "company_OGDC.html").read_bytes())
    if path == "/indices/KSE100":
        return httpx.Response(200, content=(FX / "indices_KSE100.html").read_bytes())
    return httpx.Response(404)


def test_company_and_kse100_fetch_and_parse():
    client, _ = make_client(serve_fixtures)
    assert client.company("ogdc").price == 312.55
    assert len(client.kse100().constituents) == 100


def test_403_raises_portal_error_and_is_not_retried():
    calls = []

    def handler(request):
        calls.append(request.url.path)
        return httpx.Response(403)

    client, clock = make_client(handler)
    with pytest.raises(PortalError, match="403"):
        client.company("OGDC")
    assert len(calls) == 1  # we never hammer a server that refused us
    assert clock.sleeps == []


@pytest.mark.parametrize("bad", ["", "O", "OGDC/../admin", "OG DC", "ogdc?x=1", "A" * 13])
def test_invalid_symbol_never_reaches_the_network(bad):
    calls = []
    client, _ = make_client(lambda r: calls.append(r) or httpx.Response(200))
    with pytest.raises(ValueError):
        client.company(bad)
    assert calls == []


def test_requests_are_spaced_at_least_min_interval_apart():
    stamps = []
    clock_holder = {}

    def handler(request):
        stamps.append(clock_holder["clock"].now)
        return serve_fixtures(request)

    client, clock = make_client(handler, min_interval=2.0)
    clock_holder["clock"] = clock
    client.company("OGDC")
    client.kse100()
    client.company("OGDC")
    assert len(stamps) == 3
    assert stamps[1] - stamps[0] >= 2.0
    assert stamps[2] - stamps[1] >= 2.0


def test_first_request_does_not_wait():
    client, clock = make_client(serve_fixtures)
    client.company("OGDC")
    assert clock.sleeps == []


def test_one_retry_after_network_error_then_success():
    attempts = []

    def handler(request):
        attempts.append(1)
        if len(attempts) == 1:
            raise httpx.ConnectTimeout("slow", request=request)
        return serve_fixtures(request)

    client, clock = make_client(handler, retry_delay=3.0)
    assert client.company("OGDC").symbol == "OGDC"
    assert len(attempts) == 2
    assert 3.0 in clock.sleeps  # backed off before retrying


def test_gives_up_after_second_network_error():
    attempts = []

    def handler(request):
        attempts.append(1)
        raise httpx.ConnectError("down", request=request)

    client, _ = make_client(handler)
    with pytest.raises(PortalError, match="could not reach"):
        client.company("OGDC")
    assert len(attempts) == 2  # exactly one retry, not a loop


def row(symbol, change, points):
    return IndexConstituent(symbol, symbol, 100, 100 + change, change, change, 1.0, points, 1000, None, None)


def test_index_snapshot_math():
    snap = IndexSnapshot([row("A", 1, 30.5), row("B", -1, -10.25), row("C", 0, 0.0), row("D", 2, -5.0)])
    assert snap.points_change == 15.25
    assert (snap.advancers, snap.decliners, snap.unchanged) == (2, 1, 1)
    assert snap.breadth_up_pct == 50.0
    assert snap.change_pct(previous_close=1525.0) == pytest.approx(1.0)
    assert [c.symbol for c in snap.top_movers(2)] == ["A", "B"]


def test_index_snapshot_from_real_fixture():
    client, _ = make_client(serve_fixtures)
    snap = client.kse100()
    assert snap.advancers + snap.decliners + snap.unchanged == 100
    assert 0 <= snap.breadth_up_pct <= 100
    assert len(snap.top_movers(3)) == 3
