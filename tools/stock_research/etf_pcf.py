"""Read the published SSE creation/redemption file for the 510050 pilot.

The namespace-aware XML reading follows a-share-etf-pcf-metrics (MIT),
https://github.com/Jimmy-asks-AI/a-share-etf-pcf-metrics/blob/main/scripts/pcf_lookthrough.py
Only the basket summary is emitted. Prices, weights and holdings are not inferred.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path
from urllib.request import Request, urlopen
from xml.etree import ElementTree


CODE = "510050"
SOURCE_URL = f"https://www.sse.com.cn/disclosure/fund/etflist/detail.shtml?fundid={CODE}"
DOWNLOAD_URL = f"https://query.sse.com.cn/etfDownload/downloadETF2Bulletin.do?fundCode={CODE}"
MAX_BYTES = 1_048_576
SHANGHAI = timezone(timedelta(hours=8))
SWITCHES = {"0": (False, False), "1": (True, True), "2": (True, False), "3": (False, True)}


def positive_int(value: str) -> int:
    if not value.isascii() or not value.isdigit() or len(value) > 12 or int(value) == 0:
        raise ValueError("PCF has an invalid positive integer")
    return int(value)


def cash_limit_percent(value: str) -> float | None:
    if not value:
        return None
    try:
        ratio = Decimal(value)
    except InvalidOperation:
        return None
    return float(ratio * 100) if ratio.is_finite() and 0 <= ratio <= 1 else None


def parse_pcf(source: bytes, read_at: datetime) -> dict:
    if len(source) > MAX_BYTES:
        raise ValueError("PCF exceeds the expected file size")
    root = ElementTree.fromstring(source)
    namespace, _, root_name = root.tag.rpartition("}")
    if root_name != "SSEPortfolioCompositionFile":
        raise ValueError("Unsupported SSE PCF format")

    def tag(name):
        return f"{namespace}}}{name}" if namespace else name

    def field(element, name):
        return (element.findtext(tag(name)) or "").strip()

    code = field(root, "FundInstrumentID")
    if code != CODE:
        raise ValueError("The SSE PCF does not match the requested ETF")
    raw_day = field(root, "TradingDay")
    if len(raw_day) != 8 or not raw_day.isascii() or not raw_day.isdigit():
        raise ValueError("Invalid PCF trading day")
    day = datetime.strptime(raw_day, "%Y%m%d").date()
    if day > read_at.astimezone(SHANGHAI).date():
        raise ValueError("PCF trading day is in the future")

    components = root.findall(f"{tag('ComponentList')}/{tag('Component')}")
    declared_count = positive_int(field(root, "RecordNumber"))
    identities = [
        (field(row, "UnderlyingSecurityID"), field(row, "InstrumentID")) for row in components
    ]
    if (
        len(identities) != declared_count
        or len(set(identities)) != declared_count
        or any(not symbol for _, symbol in identities)
    ):
        raise ValueError("PCF basket is incomplete or contains duplicate securities")

    create, redeem = SWITCHES.get(field(root, "CreationRedemptionSwitch"), (None, None))
    return {
        "code": code,
        "name": field(root, "FundName") or "华夏上证50ETF",
        "day": day.isoformat(),
        "sourceUrl": SOURCE_URL,
        "readAt": read_at.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "creationAllowed": create,
        "redemptionAllowed": redeem,
        "minimumShares": positive_int(field(root, "CreationRedemptionUnit")),
        "componentCount": declared_count,
        "cashSubstitutionLimitPercent": cash_limit_percent(field(root, "MaxCashRatio")),
        "status": "pcf_only",
    }


def download_pcf() -> bytes:
    request = Request(
        DOWNLOAD_URL, headers={"Accept": "application/xml,*/*", "Referer": SOURCE_URL}
    )
    with urlopen(request, timeout=10) as response:
        return response.read(MAX_BYTES + 1)


def main() -> None:
    parser = argparse.ArgumentParser(description="Read one SSE ETF PCF summary.")
    parser.add_argument("--input", type=Path, help="Read an already saved official XML file.")
    args = parser.parse_args()
    try:
        if args.input:
            with args.input.open("rb") as source_file:
                source = source_file.read(MAX_BYTES + 1)
        else:
            source = download_pcf()
        result = parse_pcf(source, datetime.now(timezone.utc))
    except (OSError, ValueError, ElementTree.ParseError) as error:
        parser.error(str(error))
    print(json.dumps(result, ensure_ascii=False, allow_nan=False))


if __name__ == "__main__":
    main()
