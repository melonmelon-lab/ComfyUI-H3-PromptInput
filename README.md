# ComfyUI-H3-PromptInput

MiniMax H3 提示词编辑节点：文本原样输出，附带画幅 / 百万像素 / 倍数 / 时长参数计算、本地静态补全、六段 / 三字段骨架、官方示例、术语速查、结构检查和参考素材槽位同步。

- 节点菜单分类：`MiniMax H3`
- 节点名称：`MiniMax H3 提示词输入（带补全）`
- 节点类型：`MiniMaxH3PromptInput`

## 安装

1. 解压压缩包，将 `ComfyUI-H3-PromptInput` 整个文件夹放到 ComfyUI 的 `custom_nodes/` 目录下：
   `<ComfyUI>/custom_nodes/ComfyUI-H3-PromptInput/__init__.py`
   - 秋叶整合包：`ComfyUI-aki-v3/ComfyUI/custom_nodes/`
   - 官方便携版：`ComfyUI_windows_portable/ComfyUI/custom_nodes/`
2. 不需要 `pip install`，无第三方 Python / 前端依赖。
3. 重启 ComfyUI，浏览器按 `Ctrl+F5` 强制刷新。
4. 在画布搜索 `MiniMax H3` 添加节点。也可访问
   `http://127.0.0.1:8188/object_info/MiniMaxH3PromptInput` 确认是否加载成功（返回 JSON 即成功）。

更详细的步骤见压缩包内 `安装说明.txt`。

## 输入参数

| 参数 | 说明 | 默认值 |
|---|---|---|
| `prompt` | H3 提示词文本，原样输出，不做改写 | 空 |
| `aspect_ratio` | 画幅比例，8 种（与 ComfyUI Resolution Selector 一致） | `3:4 (Portrait Standard)` |
| `megapixels` | 目标总百万像素，0.1–16 | `0.4` |
| `multiple` | 宽高对齐倍数，8–128 | `32` |
| `duration` | 时长（秒），0.5–140 | `8.0` |

## 输出

| 名称 | 类型 | 说明 |
|---|---|---|
| `prompt` | STRING | 原样输出的提示词 |
| `width` | INT | 按选中画幅 / 百万像素 / 倍数对齐后的宽度 |
| `height` | INT | 对应高度 |
| `length` | INT | 24 fps 帧数，吸附到 `17k+5` 网格（如 8s→192 帧） |

`width/height` 与 ComfyUI 核心 Resolution Selector 使用相同算法；`length` 与官方工作流中的帧数公式一致。

## 界面功能

- **编辑区**：`@` 插入参考素材标签，静态补全建议；工具栏提供六段骨架、三字段骨架、示例、复制、清空。
- **示例**：5 条官方示例；文本为空时单击直接填入，已有文本需二次点击确认替换，`Ctrl+Z` 可撤销。
- **术语**：I2VA / FL2VA / L2VA 指令句、风格词、标签、双语运镜表等速查，可点击插入。
- **结构**：按六段 / 三字段规则检查当前提示词结构。
- **参数条**：常显在编辑器上方，状态徽标显示当前分辨率与帧数。
- **素材槽位同步**：自动读取下游官方 `MiniMaxH3ReferenceToVideo` 节点已接入的 `ref_image_*` / `ref_video_*` / `ref_video_audio_*` / `ref_audio_*` 连线，支持断开与重排；未找到该节点时显示未连接提示，其余功能不受影响。

## 依赖与边界

- **无第三方插件依赖**，无 `pip` 依赖（Python 侧仅用标准库 `math`），无网络请求、无 CDN、无本地存储、无遥测。
- 仅「参考素材槽位同步」会识别 ComfyUI 自带的官方 `MiniMaxH3ReferenceToVideo` 节点（`comfy_extras/nodes_minimax_h3.py`），需要 ComfyUI 版本自带该官方节点；没有它时其余功能正常，只少了素材同步。
- 不解析、不改写提示词内容；所有补全仅为字面规则建议，由用户点击确认后插入。
- 不修改 ComfyUI 核心文件。
- 旧工作流兼容：历史版本保存的多余参数值（如已删除的采样器 / 步数等）加载时自动忽略。

## 已知限制

- 仅在 ComfyUI `0.49.2`（前端 `1.61.21`）上测试通过，其他版本或浏览器未逐一验证，遇到问题请按日志自行调整。
- 界面与提示均为简体中文。
- 不含业务模型或工作流文件，需搭配自己的 MiniMax H3 工作流使用。

## 文件结构

```
ComfyUI-H3-PromptInput/
├── __init__.py          # 节点定义、输出与参数计算
├── pyproject.toml       # 包元数据（版本 1.0.0）
├── README.md
├── 安装说明.txt
└── web/
    ├── h3_prompt_input.js   # 前端节点接入与素材同步
    └── h3_editor.js         # 编辑器界面与补全逻辑
```
