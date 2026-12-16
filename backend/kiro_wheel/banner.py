"""Public home banner settings. Empty options retain the 1.9 layout."""

CHOICES = {
    "ratio": ("auto", "4/1", "3/1", "5/2", "2/1", "16/9", "4/3", "1/1", "fixed"),
    "fit": ("cover", "contain", "fill"),
    "align": ("left", "center", "right"),
    "layout": ("below", "overlay", "image", "native"),
    "format": ("webp", "png", "jpeg"),
}
LIMITS = {
    "width": (30, 100), "height": (48, 600), "radius": (0, 60),
    "padding": (0, 40), "x": (0, 100), "y": (0, 100), "border": (0, 8),
    "quality": (30, 100), "resolution": (320, 2560), "font": (11, 24),
}
COLORS = ("top", "bottom", "outline", "text", "button", "buttonText")
FLAGS = ("visible", "glow", "showText", "showButton")
LABELS = {"caption": 100, "action": 32}


def clean_banner(raw):
    if not isinstance(raw, dict):
        raise ValueError
    result = {}
    for key, value in raw.items():
        valid = False
        if key in CHOICES:
            valid = value in CHOICES[key]
        elif key in LIMITS:
            lo, hi = LIMITS[key]
            valid = type(value) is int and lo <= value <= hi
        elif key in COLORS:
            valid = (isinstance(value, str) and len(value) == 7 and value.startswith("#")
                     and all(c in "0123456789abcdefABCDEF" for c in value[1:]))
        elif key in FLAGS:
            valid = type(value) is bool
        elif key in LABELS:
            valid = isinstance(value, str) and len(value) <= LABELS[key]
        if not valid:
            raise ValueError
        result[key] = value
    return result
