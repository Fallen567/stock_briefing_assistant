import sqlite3
from threading import Lock
from time import monotonic


def purge_expired(conn: sqlite3.Connection):
    with conn:
        conn.execute("DELETE FROM holdings WHERE owner IN (SELECT owner FROM visitors WHERE expires<=unixepoch())")
        conn.execute("DELETE FROM visitors WHERE expires<=unixepoch()")


class RefreshQueue:
    """Coalesce duplicate requests before the scheduler visits any PSX page."""
    def __init__(self, sync):
        self.sync = sync
        self.pending = {}
        self.recent = {}
        self.lock = Lock()

    def add(self, symbols):
        with self.lock:
            now = monotonic()
            for symbol in symbols:
                if self.recent.get(symbol, 0) <= now:
                    self.pending[symbol] = None

    def flush(self):
        with self.lock:
            batch = list(self.pending)[:10]
            for symbol in batch:
                del self.pending[symbol]
                self.recent[symbol] = monotonic() + 600
        if batch:
            self.sync(batch)


class WriteLimit:
    """Bound public writes per client IP on the single-worker deployment."""
    def __init__(self):
        self.windows = {}

    def allow(self, client):
        now = monotonic()
        if len(self.windows) >= 4096:
            self.windows = {k: v for k, v in self.windows.items() if v[0] > now}
            if client not in self.windows and len(self.windows) >= 4096:
                return False
        end, count = self.windows.get(client, (0, 0))
        if end <= now:
            end, count = now + 60, 0
        self.windows[client] = (end, count + 1)
        return count < 60
