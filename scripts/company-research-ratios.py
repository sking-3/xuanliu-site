"""Derive ratios from already-verified, same-period SEC amounts."""

import importlib.util
import json
from pathlib import Path
import sys


# Vibe Research calc/formulas.py at 76bd805f9b8387035b9dbc9110d1484d782d0e3a.
VIBE_SOURCE = Path(__file__).resolve().parent / "vendor" / "vibe-research" / "formulas.py"


def calculated_ratio(formulas, numerator, revenue, label):
    if type(numerator) not in (int, float) or type(revenue) not in (int, float):
        return None
    try:
        ratio = formulas.ratio(numerator, revenue, label=label, unit_in="美元")
    except OverflowError:
        return None
    return ratio["value"] if ratio["status"] == "ok" else None


def main():
    request = json.load(sys.stdin)
    if not isinstance(request, list):
        raise ValueError("expected an array of company amounts")

    spec = importlib.util.spec_from_file_location("vibe_research_formulas", VIBE_SOURCE)
    formulas = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(formulas)

    result = {}
    for company in request:
        symbol = company.get("symbol") if isinstance(company, dict) else None
        if not isinstance(symbol, str) or not symbol or len(symbol) > 32 or symbol in result:
            raise ValueError("expected a unique company symbol")
        revenue = company.get("revenue")
        result[symbol] = {
            "netMargin": calculated_ratio(formulas, company.get("netIncome"), revenue, "净利率"),
            "cashFlowMargin": calculated_ratio(formulas, company.get("cashFlow"), revenue, "经营现金流率"),
        }

    json.dump(result, sys.stdout, allow_nan=False, separators=(",", ":"))
    print()


if __name__ == "__main__":
    main()
