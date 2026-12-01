"""Replay a frozen Books shortlist against privately saved minute trends.

The day-partition and first-match workflow follows Tick Stock Panel's MIT
workbench design (v0.4.3). This module uses Books' own price rules.
https://github.com/shy3130/tick-stock-panel/tree/v0.4.3/backend/app/backtest
The output contains derived observations only, with no source bars or fills.
"""

import argparse
import importlib.util
import json
import sys
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo
from .etf_pcf import MAX_BYTES, parse_pcf


BEIJING = ZoneInfo("Asia/Shanghai")


def number(value):
    result = Decimal(str(value))
    if not result.is_finite():
        raise ValueError("非有限数值")
    return result


def clocks(day):
    for start in (time(9, 31), time(13, 1)):
        first = datetime.combine(day, start, BEIJING)
        for offset in range(120):
            yield first + timedelta(minutes=offset)


def parse_trends(path, day):
    data = json.loads(path.read_text(encoding="utf-8"))["data"]
    code = data["code"] + {0: ".SZ", 1: ".SH"}[data["market"]]
    series = {}
    for line in data["trends"]:
        clock, _, close, high, low, volume, amount, *_ = line.split(",")
        if not clock.startswith(day.isoformat() + " "):
            continue
        at = datetime.strptime(clock, "%Y-%m-%d %H:%M").replace(tzinfo=BEIJING)
        values = tuple(map(number, (close, high, low, volume, amount)))
        price, top, bottom, shares, turnover = values
        if at in series or not (top >= price >= bottom > 0 and shares >= 0 and turnover >= 0):
            raise ValueError(f"{code} 的分钟数据重复或价格无效")
        series[at] = values
    opening = datetime.combine(day, time(9, 30), BEIJING)
    expected = list(clocks(day))
    if set(series) != {opening, *expected}:
        raise ValueError(f"{code} 缺少完整的交易时段分钟数据")
    return code, series[opening][0], [(at, *series[at]) for at in expected]


def replay_stock(condition, opening, minutes, hikyuu):
    code = condition["code"]
    known = datetime.fromisoformat(condition["knownAt"].replace("Z", "+00:00"))
    day = minutes[0][0].date()
    if known.tzinfo is None or known > datetime.combine(day, time(9, 30), BEIJING):
        raise ValueError(f"{code} 的观察条件在开盘前无有效发布时间")

    trigger, invalidation, prior5, prior20, sum19 = map(
        number, (condition[key] for key in ("B", "S", "prior5", "prior20", "sum19"))
    )
    if not (trigger > invalidation > 0 and min(prior5, prior20, sum19) > 0):
        raise ValueError(f"{code} 的前置条件无效")

    # End-of-day OHLC corroborates the archive. The actual replay below only
    # consumes the opening snapshot and each interval as it becomes observable.
    day_prices = [opening, max(opening, *(row[2] for row in minutes)),
                  min(opening, *(row[3] for row in minutes)), minutes[-1][1]]
    reference = [number(condition["daily"][key]) for key in ("open", "high", "low", "close")]
    if day_prices != reference:
        raise ValueError(f"{code} 的分钟行情与已归档日线不一致")

    closes = [float(row[1]) for row in minutes]
    comparison = hikyuu.PRICELIST(closes) > float(trigger)
    if len(comparison) != len(minutes):
        raise ValueError(f"{code} 的 Hikyuu 结果长度不一致")
    minute_values = []
    running_low = opening
    for index, (at, price, _, low, volume, amount) in enumerate(minutes):
        running_low = min(running_low, low)
        direct_hit = price > trigger
        if comparison[index] != int(direct_hit):
            raise ValueError(f"{code} 在 {at:%H:%M} 的 Hikyuu 严格越价结果不一致")
        if (direct_hit and running_low >= invalidation
                and max(opening, price) * 100 <= trigger * 102
                and price * 100 <= prior5 * 108 and price * 100 <= prior20 * 115
                and price * 2000 <= (sum19 + price) * 108 and min(volume, amount) > 0):
            minute_values.append(at)
    return {
        "code": code, "name": condition["name"], "bars": len(minutes),
        "firstObservedAt": minute_values[0].isoformat() if minute_values else None,
    }


def make_report(reference, minute_files, hikyuu):
    day = date.fromisoformat(reference["day"])
    previous = date.fromisoformat(reference["previousDay"])
    if previous >= day:
        raise ValueError("前置批次日期无效")
    conditions = {row["code"]: row for row in reference["rows"]}
    if len(conditions) != len(reference["rows"]) or not conditions:
        raise ValueError("名单为空或未按股票去重")
    results = {}
    for path in minute_files:
        code, opening, minutes = parse_trends(path, day)
        if code not in conditions or code in results:
            raise ValueError(f"{code} 不属于冻结名单或重复输入")
        results[code] = replay_stock(conditions[code], opening, minutes, hikyuu)

    rows = list(results.values())
    return {
        "day": day.isoformat(), "previousDay": previous.isoformat(),
        "source": "东方财富分钟趋势 · 历史归档",
        "sourceUrl": "https://quote.eastmoney.com/",
        "dataAsOf": datetime.combine(day, time(15), BEIJING).isoformat(),
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "intervalMinutes": 1, "universe": "前一交易日已知的关键 K 条件",
        "targetCount": len(conditions), "stockCount": len(rows),
        "hitCount": sum(row["firstObservedAt"] is not None for row in rows),
        "crossCheck": {
            "engine": "Hikyuu", "version": "3.0.2", "comparisons": sum(row["bars"] for row in rows),
            "scope": "逐分钟核对行情收盘价是否严格高于突破观察价",
        },
        "rows": rows,
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--reference", type=Path, required=True)
    cli.add_argument("--minute-files", type=Path, nargs="+", required=True)
    cli.add_argument("--pcf", type=Path, required=True, help="Use the original SSE PCF attachment.")
    cli.add_argument("--hikyuu-core", type=Path, required=True,
                     help="Path to the official Hikyuu 3.0.2 core. Run this offline.")
    cli.add_argument("--output", type=Path, required=True, help="Write the derived JSON report to this file.")
    args = cli.parse_args()
    core_name = f"core{sys.version_info.major}{sys.version_info.minor}"
    spec = importlib.util.spec_from_file_location(core_name, args.hikyuu_core)
    if spec is None or spec.loader is None:
        cli.error("无法加载 Hikyuu 原生模块")
    hikyuu = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(hikyuu)
    if hikyuu.get_version().split("+")[0] != "3.0.2":
        cli.error("请用已核对的 Hikyuu 3.0.2")
    reference = json.loads(args.reference.read_text(encoding="utf-8"))
    with args.pcf.open("rb") as source:
        etf = parse_pcf(source.read(MAX_BYTES + 1), datetime.now(timezone.utc))
    result = {
        "schema": "books.a-share.free-research.v1",
        "replay": make_report(reference, args.minute_files, hikyuu),
        "etf": etf,
    }
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
