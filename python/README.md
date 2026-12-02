# 本地识别引擎

PaddleOCR 跑在本机，负责把卷子照片变成**带坐标的文字稿**：
版面分析（文本 / 公式 / 表格）、印刷体 OCR、公式转 LaTeX。

切题、归类、判断答案对错这些语义活不在这里做 —— 那些交给大模型，
它拿到的是一份排好序的文字稿，不用再分心认字。

## 装一次

```bash
# 项目根目录
python3 -m venv python/.venv
python/.venv/bin/pip install paddlepaddle paddleocr -i https://pypi.tuna.tsinghua.edu.cn/simple
python/.venv/bin/pip install "paddlex[ocr]==3.7.2" -i https://pypi.tuna.tsinghua.edu.cn/simple
```

装完约 1GB。`PP-StructureV3` 少一套依赖会起不来，所以第二行不能省。

## 模型

第一次启动会从 Paddle 的模型库下载，只下一次，缓存在 `~/.paddlex/`。

用的是这套组合（针对 8GB 内存的 Mac 挑的，默认配置会吃满内存）：

| 模块 | 模型 | 说明 |
|---|---|---|
| 版面检测 | PP-DocLayout_plus-L | 必需 |
| 文本检测 / 识别 | PP-OCRv5_mobile_* | 卷子是印刷体，mobile 够用，比 server 版快一半 |
| 公式识别 | PP-FormulaNet_plus-S | 默认的 plus-L 权重 728MB，8G 内存扛不住 |

表格、图表、印章三个模型的开关都关掉了 —— 用不上，还白占 600MB。

首次启动要下 500MB 左右，网速一般的话十几分钟。设置页会显示「启动中」，
下完变「就绪」。之后再启动只要几秒（模型已在本地）。

## 换模型

精度不够时改 `ocr_service.py` 里的模型名，可选：

- 公式：`PP-FormulaNet_plus-S` / `-M` / `-L`，或 `PP-FormulaNet-S`
- 文本：`PP-OCRv5_mobile_det` / `PP-OCRv5_server_det`（识别同理）

换大的会更准，但更慢、更吃内存。

## 跑起来

Electron 主进程会自动 spawn，不需要手动开：

```bash
python/.venv/bin/python python/ocr_service.py
```

协议：stdin / stdout，一行一个 JSON。

```
启动     ← {"event":"ready","engine":"PP-StructureV3"}
请求     → {"id":"1","image":"<base64 jpg>"}
响应     ← {"id":"1","ok":true,"width":2000,"height":1500,"ms":3200,"blocks":[...]}
退出     → {"cmd":"exit"}
```

block 结构：

```json
{
  "type": "text | title | formula | table | image",
  "bbox": [x1, y1, x2, y2],
  "text": "...",
  "latex": "...",
  "score": 0.98
}
```

bbox 是原图像素坐标。

## 单独调试

```bash
python/.venv/bin/python python/ocr_service.py < 请求.jsonl
```

或者直接看某张图识别出来什么样：

```bash
python/.venv/bin/python -c "
from paddleocr import PPStructureV3
import json
p = PPStructureV3(use_doc_orientation_classify=False, use_doc_unwarping=False, use_textline_orientation=False)
out = p.predict('/path/to/卷子.jpg')
print(json.dumps(out[0].json, ensure_ascii=False, indent=2)[:3000])
"
```

## 本地引擎没起来会怎样

识别自动退回纯看图模式（原样把照片发给视觉大模型），功能不受影响，只是慢一点、
公式和生僻字容易出错。设置页能看到当前状态。
