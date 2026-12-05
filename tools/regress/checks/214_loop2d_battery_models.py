"""tools/regress checks, loop 2D: the rules-2D battery (020_battery.py) in models mode (common.models_variants)."""
import importlib.util
from pathlib import Path

from regress.common import models_variants

_spec = importlib.util.spec_from_file_location("regress.checks._battery_for_models", Path(__file__).with_name("020_battery.py"))
_m = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_m)
CHECKS = models_variants(_m.CHECKS)
