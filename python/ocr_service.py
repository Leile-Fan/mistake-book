#!/usr/bin/env python3
"""
卷子识别服务。

Electron 主进程 spawn 这个脚本，通过 stdin / stdout 一行一个 JSON 通信 ——
不开端口、不走网络，进程生命周期由 Electron 管。

    启动      → {"event": "ready", "engine": "PP-StructureV3"}
    请求一行  → {"id": "1", "image": "<base64 jpg>"}
    回一行    → {"id": "1", "ok": true, "width": 2000, "height": 1500,
                 "ms": 3200, "blocks": [...]}

blocks 里每一项：
    {"type": "text"|"title"|"formula"|"table"|"image",
     "bbox": [x1, y1, x2, y2],   # 像素坐标，相对原图
     "text": "...",              # 文本类
     "latex": "...",             # 公式
     "score": 0.98}
"""
import base64
import io
import json
import sys
import time
import traceback

# PaddleOCR 和 paddlex 会往 stdout 打一堆日志和进度条。
# 协议只认一行一个 JSON，所以先把 stdout 让出去，只留 _protocol_out 发消息。
_protocol_out = sys.stdout
sys.stdout = sys.stderr

import numpy as np
from PIL import Image


def emit(obj) -> None:
    print(json.dumps(obj, ensure_ascii=False), file=_protocol_out, flush=True)

_pipeline = None


def log(msg: str) -> None:
    """日志走 stderr，stdout 只留协议数据"""
    print(msg, file=sys.stderr, flush=True)


def load_pipeline():
    """第一次调用时加载模型（约 10-30 秒），之后常驻内存"""
    global _pipeline
    if _pipeline is not None:
        return _pipeline

    from paddleocr import PPStructureV3

    log("[ocr] 正在加载 PP-StructureV3…")
    t0 = time.time()
    _pipeline = PPStructureV3(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        # 只要文字和公式：表格、图表、印章三个模型很占内存，不加载
        use_table_recognition=False,
        use_chart_recognition=False,
        use_seal_recognition=False,
        use_formula_recognition=True,
        # 默认的 plus-L 权重 728MB，8G 内存的机器扛不住；plus-M 精度够用、体积小一个量级
        formula_recognition_model_name="PP-FormulaNet_plus-S",
        # 文本识别也用 mobile 版：卷子是印刷体，mobile 足够，速度快一半
        text_detection_model_name="PP-OCRv5_mobile_det",
        text_recognition_model_name="PP-OCRv5_mobile_rec",
    )
    log(f"[ocr] 加载完成，用时 {time.time() - t0:.1f}s")
    return _pipeline


def decode_image(b64: str) -> Image.Image:
    raw = base64.b64decode(b64)
    return Image.open(io.BytesIO(raw)).convert("RGB")


def to_blocks(result) -> list:
    """把 PaddleOCR 的输出统一成我们的 block 结构。

    PP-StructureV3 的返回在不同小版本里字段名有出入，这里做兼容：
    优先读 parsing_res_list（版面块），没有就退回整体 OCR 结果。
    """
    blocks = []

    res = result
    # 3.x 的 OCRResult 是 dict-like，取其中一份 json 视图
    if hasattr(res, "json"):
        try:
            res = res.json
        except Exception:
            pass
    if isinstance(res, dict) and "res" in res and isinstance(res["res"], dict):
        res = res["res"]

    parsing = None
    if isinstance(res, dict):
        parsing = res.get("parsing_res_list")

    if parsing:
        for b in parsing:
            label = (b.get("block_label") or "text").lower()
            bbox = b.get("block_bbox") or b.get("bbox")
            content = b.get("block_content") or ""
            item = {
                "type": map_label(label),
                "bbox": [int(v) for v in bbox] if bbox else None,
            }
            if item["type"] == "formula":
                item["latex"] = content
            else:
                item["text"] = content
            if b.get("block_score") is not None:
                item["score"] = float(b["block_score"])
            blocks.append(item)
        return blocks

    # 兜底：只有逐行 OCR 结果
    if isinstance(res, dict):
        texts = res.get("rec_texts") or []
        polys = res.get("rec_polys") or res.get("dt_polys") or []
        scores = res.get("rec_scores") or []
        for i, text in enumerate(texts):
            poly = polys[i] if i < len(polys) else None
            bbox = None
            if poly is not None:
                xs = [float(p[0]) for p in poly]
                ys = [float(p[1]) for p in poly]
                bbox = [int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys))]
            blocks.append(
                {
                    "type": "text",
                    "bbox": bbox,
                    "text": text,
                    "score": float(scores[i]) if i < len(scores) else None,
                }
            )
    return blocks


def map_label(label: str) -> str:
    if "formula" in label:
        return "formula"
    if "table" in label:
        return "table"
    if "title" in label or "doc_title" in label:
        return "title"
    if "image" in label or "figure" in label or "chart" in label:
        return "image"
    return "text"


def analyze(b64: str) -> dict:
    img = decode_image(b64)
    width, height = img.size
    arr = np.array(img)

    pipe = load_pipeline()
    t0 = time.time()
    output = pipe.predict(arr)
    result = output[0] if isinstance(output, (list, tuple)) and output else output
    blocks = to_blocks(result)

    return {
        "ok": True,
        "width": width,
        "height": height,
        "ms": int((time.time() - t0) * 1000),
        "blocks": blocks,
    }


def main() -> None:
    # 启动就把模型装上，别让第一张图等初始化
    try:
        load_pipeline()
        emit({"event": "ready", "engine": "PP-StructureV3"})
    except Exception as e:
        emit({"event": "error", "message": f"{e}\n{traceback.format_exc()}"})
        return

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            continue

        req_id = req.get("id", "")
        if req.get("cmd") == "exit":
            break

        try:
            out = analyze(req["image"])
            out["id"] = req_id
        except Exception as e:
            out = {
                "id": req_id,
                "ok": False,
                "message": str(e),
                "trace": traceback.format_exc()[-2000:],
            }
        emit(out)


if __name__ == "__main__":
    main()
