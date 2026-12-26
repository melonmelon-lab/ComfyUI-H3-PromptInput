"""ComfyUI H3 Prompt Input — MiniMax H3 prompt editor node with static completion.

Besides the prompt text (``prompt`` -> ``prompt``), this node collects the two
skeleton generation parameters the stock H3 workflow otherwise spreads over
helper nodes, and returns the plain numbers downstream nodes need:

  - width / height            (same math as core Resolution Selector)
  - length                    (duration seconds -> 24fps frame count snapped to
                               17k+5, same formula the stock Math Expression uses)

All completion, reference-media cards, structure checklist and the inline
parameter strip live in the browser (``web/h3_editor.js`` + ``web/h3_prompt_input.js``).

Boundaries:
  - No network requests, no model calls, no disk writes.
  - Prompt text is passed through verbatim; nothing parses or rewrites it.
  - Only standard ComfyUI extension points are used (NODE_CLASS_MAPPINGS and
    WEB_DIRECTORY); no core file is modified.
"""

import math

WEB_DIRECTORY = "./web"

# Same labels / ratios as comfy_extras/nodes_resolution.py (Resolution Selector).
ASPECT_RATIOS = {
    "1:1 (Square)": (1, 1),
    "2:3 (Portrait Photo)": (2, 3),
    "3:2 (Photo)": (3, 2),
    "3:4 (Portrait Standard)": (3, 4),
    "4:3 (Standard)": (4, 3),
    "9:16 (Portrait Widescreen)": (9, 16),
    "16:9 (Widescreen)": (16, 9),
    "21:9 (Ultrawide)": (21, 9),
}

def resolution_from_mp(aspect_ratio, megapixels, multiple):
    """Aspect + megapixel target -> snapped (width, height); core ResolutionSelector math."""
    w_ratio, h_ratio = ASPECT_RATIOS.get(aspect_ratio, (1, 1))
    total_pixels = max(0.01, float(megapixels)) * 1024 * 1024
    scale = math.sqrt(total_pixels / (w_ratio * h_ratio))
    multiple = max(8, int(multiple))
    width = round(w_ratio * scale / multiple) * multiple
    height = round(h_ratio * scale / multiple) * multiple
    return max(multiple, int(width)), max(multiple, int(height))


def length_from_duration(duration):
    """Seconds -> H3 frame count on the model's 17k+5 grid at 24 fps.

    Identical to the stock workflow expression:
    max(5, round(a * 24)) + (5 - (max(5, round(a * 24)) % 17)) % 17
    """
    frames = max(5, round(float(duration) * 24))
    frames += (5 - (frames % 17)) % 17
    return int(frames)


class MiniMaxH3PromptInput:
    """Prompt text + generation parameters; the frontend replaces the widget rows with its editor UI."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "prompt": (
                    "STRING",
                    {
                        "default": "",
                        "multiline": True,
                        "dynamicPrompts": False,
                        "tooltip": "MiniMax H3 六段式 / 基础三字段提示词（原样输出到下游节点）",
                    },
                ),
                "aspect_ratio": (
                    list(ASPECT_RATIOS.keys()),
                    {
                        "default": "3:4 (Portrait Standard)",
                        "tooltip": "画幅比例（输出 width / height，算法与 ComfyUI Resolution Selector 相同）",
                    },
                ),
                "megapixels": (
                    "FLOAT",
                    {
                        "default": 0.4,
                        "min": 0.1,
                        "max": 16.0,
                        "step": 0.01,
                        "tooltip": "目标总百万像素（1.0 MP ≈ 1024×1024 方形）",
                    },
                ),
                "multiple": (
                    "INT",
                    {
                        "default": 32,
                        "min": 8,
                        "max": 128,
                        "step": 4,
                        "tooltip": "宽高对齐到该倍数（H3 画布常用 32）",
                    },
                ),
                "duration": (
                    "FLOAT",
                    {
                        "default": 8.0,
                        "min": 0.5,
                        "max": 140.0,
                        "step": 0.1,
                        "tooltip": "时长（秒）；输出 length 为 24fps 并吸附到 17k+5 帧网格",
                    },
                ),
            },
        }

    RETURN_TYPES = ("STRING", "INT", "INT", "INT")
    RETURN_NAMES = ("prompt", "width", "height", "length")
    FUNCTION = "emit"
    CATEGORY = "MiniMax H3"
    OUTPUT_NODE = False

    def emit(self, prompt, aspect_ratio, megapixels, multiple, duration):
        width, height = resolution_from_mp(aspect_ratio, megapixels, multiple)
        length = length_from_duration(duration)
        return (
            prompt if isinstance(prompt, str) else "",
            int(width),
            int(height),
            int(length),
        )


NODE_CLASS_MAPPINGS = {
    "MiniMaxH3PromptInput": MiniMaxH3PromptInput,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "MiniMaxH3PromptInput": "MiniMax H3 提示词输入（带补全）",
}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
