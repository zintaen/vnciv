"""Articulated Vietnamese historical-to-modern PDF vehicle package for Blender + Studio review."""

from .catalog import BRANDS, CATALOG, PACK_ORDER, PACKS, by_id, pack_of

_CORE_NAMES = {"BIKE", "BIKE0", "CAR", "KB", "SEAT_HIP", "ArticulatedVB", "build_pack"}


def __getattr__(name):
    if name in _CORE_NAMES:
        from . import core
        return getattr(core, name)
    raise AttributeError(name)


__all__ = [
    "BIKE",
    "BIKE0",
    "BRANDS",
    "CAR",
    "CATALOG",
    "KB",
    "PACKS",
    "PACK_ORDER",
    "SEAT_HIP",
    "ArticulatedVB",
    "build_pack",
    "by_id",
    "pack_of",
]
