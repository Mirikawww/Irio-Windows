#!/usr/bin/env python3
"""Regenerate Windows model image and context resources from the repo root."""
import json
import urllib.request
from pathlib import Path

API = "https://models.dev/api.json"
OPENROUTER_MODELS_API = "https://openrouter.ai/api/v1/models"
RESOURCES = Path("desktop/src/main/resources")


def get_json(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Irio model catalog"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


data = get_json(API)
openrouter_data = get_json(OPENROUTER_MODELS_API)
image, context = {}, {}
for provider in data.values():
    if not isinstance(provider, dict):
        continue
    for mid, model in (provider.get("models") or {}).items():
        if not mid or not isinstance(model, dict):
            continue
        modalities = model.get("modalities")
        outputs = (modalities.get("output") or []) if isinstance(modalities, dict) else []
        if "image" in outputs:
            image.setdefault(mid, True)
            image.setdefault(mid.split("/")[-1], True)

# Use OpenRouter's model-level context length, not top_provider.context_length.
for model in openrouter_data.get("data", []):
    if not isinstance(model, dict):
        continue
    mid, window = model.get("id"), model.get("context_length")
    if isinstance(mid, str) and mid and isinstance(window, (int, float)) and not isinstance(window, bool) and window > 0:
        context[mid] = int(window)

tails = {}
for mid, window in context.items():
    tail = mid.split("/")[-1]
    if tail != mid and tail not in context:
        tails[tail] = max(tails.get(tail, 0), window)
context.update(tails)
image.setdefault("gpt-image-2.5", True)

for filename, payload in (("model-image.json", image), ("model-context.json", context)):
    with (RESOURCES / filename).open("w", encoding="utf-8") as output:
        json.dump(payload, output, separators=(",", ":"), ensure_ascii=False)
print(f"image={len(image)} context={len(context)}")
