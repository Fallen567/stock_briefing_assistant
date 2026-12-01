"""When is the Pakistan Stock Exchange open? Driven by config/market.yaml (Asia/Karachi).

Used by the scheduler so quote refreshes only run while trading is possible, and so the
"market open / closed" badge in the UI and /health can be shown.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


def _t(text: str) -> time:
    h, m = text.split(":")
    return time(int(h), int(m))


class MarketCalendar:
    def __init__(self, cfg: dict):
        self.tz = ZoneInfo(cfg.get("timezone", "Asia/Karachi"))
        self.sessions: dict[int, tuple[time, time]] = {
            _DAYS.index(day): (_t(span[0]), _t(span[1])) for day, span in (cfg.get("sessions") or {}).items()
        }
        self.holidays: set[date] = {date.fromisoformat(str(d)) for d in (cfg.get("holidays") or [])}
        self.after_close_delay = timedelta(minutes=int(cfg.get("after_close_delay_minutes", 30)))

    def now(self) -> datetime:
        return datetime.now(self.tz)

    def is_trading_day(self, d: date) -> bool:
        return d.weekday() in self.sessions and d not in self.holidays

    def is_open(self, when: datetime | None = None) -> bool:
        local = (when or self.now()).astimezone(self.tz)
        if not self.is_trading_day(local.date()):
            return False
        start, end = self.sessions[local.weekday()]
        return start <= local.time() <= end

    def last_session_end(self, when: datetime | None = None) -> datetime | None:
        """The most recent session close at or before `when` (looks back up to 3 weeks)."""
        local = (when or self.now()).astimezone(self.tz)
        for back in range(22):
            day = local.date() - timedelta(days=back)
            if self.is_trading_day(day):
                end = datetime.combine(day, self.sessions[day.weekday()][1], tzinfo=self.tz)
                if end <= local:
                    return end
        return None

    def previous_trading_day(self, d: date) -> date | None:
        """The trading day before `d` (looks back up to 3 weeks)."""
        for back in range(1, 22):
            day = d - timedelta(days=back)
            if self.is_trading_day(day):
                return day
        return None

    def has_closed(self, d: date, when: datetime | None = None) -> bool:
        """True once the session of trading day `d` is over."""
        local = (when or self.now()).astimezone(self.tz)
        if not self.is_trading_day(d):
            return False
        end = datetime.combine(d, self.sessions[d.weekday()][1], tzinfo=self.tz)
        return local >= end

    def latest_session_date(self, when: datetime | None = None) -> date | None:
        """The trading day whose prices the app is showing: today once the session has begun,
        otherwise the previous trading day (e.g. Saturday and Sunday show Friday)."""
        local = (when or self.now()).astimezone(self.tz)
        today = local.date()
        if self.is_trading_day(today) and local.time() >= self.sessions[today.weekday()][0]:
            return today
        return self.previous_trading_day(today)

    def after_close_slots(self) -> list[tuple[str, int, int]]:
        """(cron day-of-week list, hour, minute) for the after-close job, grouping days that share
        a time. E.g. [("mon,tue,wed,thu", 16, 0), ("fri", 17, 0)]."""
        grouped: dict[tuple[int, int], list[str]] = {}
        for weekday, (_, end) in sorted(self.sessions.items()):
            run = (datetime.combine(date(2000, 1, 3), end) + self.after_close_delay).time()
            grouped.setdefault((run.hour, run.minute), []).append(_DAYS[weekday])
        return [(",".join(days), h, m) for (h, m), days in grouped.items()]

    def quote_window(self) -> tuple[str, str, str]:
        """(cron day-of-week, first hour, last hour) covering every session, for the quote cron.
        The job itself re-checks `is_open`, so this only needs to be a safe superset."""
        days = ",".join(_DAYS[d] for d in sorted(self.sessions))
        first = min(s.hour for s, _ in self.sessions.values())
        last = max(e.hour for _, e in self.sessions.values())
        return days, str(first), str(last)
