from app.services.analytics import daily_impact


def test_impact_orders_by_money_and_nets_sectors():
    pf = {"positions": [dict(symbol=s, sector="Energy", day_change=d, shares=5, change_pct=m, weight_pct=25)
                        for s, d, m in [("B", -100, -1), ("A", 10, 8), ("C", None, None), ("D", 0, 0)]]}
    result = daily_impact(pf, 3)
    assert [r["label"] for r in result["stocks"]] == ["B", "A", "D"]
    assert result["partial"]
    assert result["sectors"] == [{"label": "Energy", "amount": -90}]
