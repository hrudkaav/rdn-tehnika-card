"""Export synthetic full-day sensor attributes for the original JS reader."""
from datetime import date
import json

from test_api import api, payload

print(json.dumps({day: api.normalize_day(payload(date.fromisoformat(day)), date.fromisoformat(day))
                  for day in ("2026-03-29", "2026-10-25", "2026-12-06", "2026-12-07")}))
