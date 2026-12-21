from app.services.analytics import daily_impact


def test_impact_orders_by_money_and_nets_sectors():
    pf = {"positions": [dict(symbol=s, sector="Energy", day_change=d, shares=5, change_pct=m, weight_pct=25)
                        for s, d, m in [("B", -100, -1), ("A", 10, 8), ("C", None, None), ("D", 0, 0)]]}
    result = daily_impact(pf, 3)
    assert [r["label"] for r in result["stocks"]] == ["B", "A", "D"]
    assert result["partial"]
    assert result["sectors"] == [{"label": "Energy", "amount": -90}]


def test_advanced_summary_handles_ties_missing_data_and_flat_days():
    from app.services.analytics import advanced_summary
    pf = {"positions": [{"symbol": s, "change_pct": v} for s, v in [("B", 2), ("A", 2), ("C", -1)]],
          "totals": {"missing_quotes": 0, "pl": -15, "pl_pct": -3},
          "effective_holdings": 2.5, "stock_count": 3,
          "sectors": [{"sector": "Energy", "value": 80}, {"sector": "Other", "value": 20}],
          "largest_sector": {"value": 80, "weight_pct": 80}}
    result = advanced_summary(pf, {"sigma": 1.25, "n": 60}, 60)
    assert result["rise"] == {"symbols": ["A", "B"], "move": 2}
    assert result["fall"] == {"symbols": ["C"], "move": -1}
    assert result["swing"] == 1.25 and result["sectors"] == ["Energy"]
    pf["positions"][2]["change_pct"] = 0
    assert advanced_summary(pf, None, 60)["fall"] is None
    pf["positions"][2]["change_pct"] = None
    partial = advanced_summary(pf, None, 60)
    assert not partial["moves_complete"] and partial["rise"] is None and partial["swing"] is None
    pf["totals"]["missing_quotes"] = 1
    assert advanced_summary(pf, None, 60) is None
    assert advanced_summary({"positions": []}, None, 60) is None
