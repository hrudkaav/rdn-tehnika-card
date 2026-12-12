"""Shared fixtures assert conservative coverage, real instants and adapter differences."""
from datetime import date, datetime, timedelta
import json
from pathlib import Path
import pytest
from custom_components.rdn_tehnika.outage_model import (
    CalendarReadError, KYIV, bounds, normalize_day, stamp,
)

FIXTURES = json.loads((Path(__file__).parent / "fixtures/outages-v1.json").read_text())


@pytest.mark.parametrize("case", FIXTURES, ids=lambda case: case["name"])
def test_shared_cases(case):
    result = normalize_day(case["profile"], case["states"], date.fromisoformat(case["date"]),
                           datetime.fromisoformat(case["now"]), case.get("events"))
    for key, expected in case["expected"].items():
        assert result[key] == expected, (case["name"], key, result)


def profile(adapter, **roles):
    return {"adapter": adapter, "entities": roles}


def state(value="normal", **attributes):
    return {"state": value, "attributes": attributes}


def test_alerts_rollover_and_stale_date():
    p = profile("alerts_energy_outages", today="a", tomorrow="b")
    states = {"a": state(date="2026-12-11", queue="4.1", schedule_status="published", planned_periods=[]),
              "b": state(date="2026-12-12", queue="4.1", schedule_status="published", planned_periods=[])}
    now = datetime.fromisoformat("2026-12-12T00:02:00+02:00")
    assert normalize_day(p, states, now.date(), now)["status"] == "no_outages"
    assert normalize_day(p, states, now.date()+timedelta(days=1), now)["reason"] == "stale"
    states["b"]["attributes"]["queue"] = "4.2"
    assert normalize_day(p, states, now.date(), now)["reason"] == "queue_mismatch"


@pytest.mark.parametrize("day", [date(2026, 3, 29), date(2026, 10, 25)])
def test_fixed_48_grid_cannot_prove_dst_mapping(day):
    now = datetime.combine(day, datetime.min.time(), KYIV)
    result = normalize_day(profile("svitlo_live", electricity="s"),
                           {"s": state(updated=now.isoformat(), today_48half=["on"]*48)}, day, now)
    assert result["reason"] == "dst_unverified_grid"
    assert result["status"] == "no_data"
    low, high = bounds(day)
    assert stamp(result["unknown_intervals"][0]["end"])-stamp(result["unknown_intervals"][0]["start"]) == high-low


def test_alerts_ambiguous_fold_is_unknown_and_no_fictitious_spring_hour():
    for text, start, end in [("2026-10-25", "02:00", "05:00"), ("2026-03-29", "02:00", "05:00")]:
        day = date.fromisoformat(text)
        now = datetime.combine(day, datetime.min.time(), KYIV)
        s = state(date=text, schedule_status="published", planned_periods=[{"start":start,"end":end}])
        result = normalize_day(profile("alerts_energy_outages", today="s"), {"s":s}, day, now)
        if day.month == 10:
            assert result["quality"] == "partial"
            assert sum((stamp(x["end"])-stamp(x["start"])).total_seconds() for x in result["unknown_intervals"]) == 7200
        else:
            assert result["unknown_intervals"] == []
            assert sum((stamp(x["end"])-stamp(x["start"])).total_seconds() for x in result["intervals"]) == 7200


def test_calendar_error_is_independent_of_other_day_and_full_day_is_adapter_specific():
    day=date(2026,12,12);now=datetime.fromisoformat("2026-12-12T12:00:00+02:00")
    p=profile("dtek_monitor",planned_calendar="c",status_today="s")
    assert normalize_day(p,{"s":state("current")},day,now,{"c":CalendarReadError()})["reason"] == "calendar_read"
    event={"start":"2026-12-12","end":"2026-12-13"}
    result=normalize_day(p,{"s":state("current")},day,now,{"c":[event]})
    assert len(result["intervals"])==1
    p["adapter"]="yasno_outages"
    assert normalize_day(p,{"s":state("schedule_applies")},day,now,{"c":[event]})["status"]=="no_outages"


def test_emergency_saved_periods_are_reference_only_and_bad_offset_is_rejected():
    day=date(2026,12,12);now=datetime.fromisoformat("2026-12-12T12:00:00+02:00")
    p=profile("alerts_energy_outages",today="s",data_status="d")
    states={"s":state(date=day.isoformat(),schedule_status="published",planned_periods=[{"start":"14:00","end":"15:00"}]),
            "d":state(today_schedule_status="emergency")}
    result=normalize_day(p,states,day,now)
    assert result["status"]=="emergency" and result["intervals"]==[] and result["reference_intervals"]
    p=profile("dtek_monitor",planned_calendar="c",status_today="s")
    result=normalize_day(p,{"s":state("current")},day,now,{"c":[{"start":"2026-12-12T14:00:00","end":"2026-12-12T15:00:00"}]})
    assert result["status"]=="error" and result["reason"]=="naive_time"
