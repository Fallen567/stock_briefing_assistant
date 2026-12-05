"""APScheduler wiring: which job runs when (PLAN.md section 2). Times are Asia/Karachi."""

from __future__ import annotations

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger

from .jobs import Jobs
from .market_hours import MarketCalendar


def build_scheduler(jobs: Jobs, calendar: MarketCalendar, market_cfg: dict) -> BackgroundScheduler:
    tz = calendar.tz
    every = market_cfg.get("jobs", {})
    sched = BackgroundScheduler(timezone=tz)
    # max_instances=1 + coalesce: if a slow PSX makes a run overrun, skip the pile-up instead of stacking.
    common = dict(max_instances=1, coalesce=True, misfire_grace_time=120, replace_existing=True)

    # 1. Quotes every N minutes during trading hours. The cron window is a superset of the real
    #    sessions; the job re-checks MarketCalendar.is_open (so holidays and Friday hours are exact).
    days, first, last = calendar.quote_window()
    minutes = int(every.get("refresh_quotes_every_minutes", 5))
    sched.add_job(
        jobs.refresh_quotes, CronTrigger(day_of_week=days, hour=f"{first}-{last}", minute=f"*/{minutes}", timezone=tz),
        id="refresh_quotes", name="Refresh quotes (market hours)", **common,
    )

    # 1b. Screener (all listings) every N minutes during trading hours.
    screener_min = int(every.get("refresh_screener_every_minutes", 15))
    sched.add_job(
        jobs.refresh_screener,
        CronTrigger(day_of_week=days, hour=f"{first}-{last}", minute=f"*/{screener_min}", timezone=tz),
        id="refresh_screener", name="Refresh screener (market hours)", **common,
    )

    # 2. After the close (session end + delay): closes, fundamentals, analytics, briefing.
    for i, (day_of_week, hour, minute) in enumerate(calendar.after_close_slots()):
        sched.add_job(
            jobs.after_close, CronTrigger(day_of_week=day_of_week, hour=hour, minute=minute, timezone=tz),
            id=f"after_close_{i}", name=f"After close ({day_of_week} {hour:02d}:{minute:02d})", **common,
        )

    # 3. Company pages for held stocks (weekly TTL per stock); idle once everything is fresh.
    sched.add_job(jobs.refresh_profiles, IntervalTrigger(minutes=15), id="refresh_profiles",
                  name="Refresh company profiles (batched)", **common)

    # 4. News (placeholder until Phase 7).
    sched.add_job(jobs.refresh_news, IntervalTrigger(minutes=int(every.get("refresh_news_every_minutes", 30))),
                  id="refresh_news", name="Refresh news", **common)

    # 4b. Price history from PSX's daily market summary files: fills missing days in batches, idle once complete.
    sched.add_job(jobs.fill_history, IntervalTrigger(minutes=30), id="fill_history",
                  name="Fill price history (PSX daily files)", **common)

    # 5. One-off at startup, so the app has data without waiting for the next cron slot.
    sched.add_job(jobs.startup, id="startup", name="Startup load", next_run_time=calendar.now(), **common)
    return sched
